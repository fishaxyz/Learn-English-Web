"""Tests for the local AI switcher (ADR 0043), with a stand-in llama-server on spare ports.

Run: services/python-engine/.venv/bin/pytest infrastructure/local-ai
"""

from __future__ import annotations

import importlib.util
import json
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.request
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

HERE = Path(__file__).parent
TOKEN = "k" * 40

# A stand-in llama-server: answers /health with 503 while "loading" (half a second), then 200.
FAKE = """#!/usr/bin/env python3
import sys, time
from http.server import BaseHTTPRequestHandler, HTTPServer
port = int(sys.argv[sys.argv.index("--port") + 1])
started = time.time()
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        ok = time.time() - started > 0.5
        self.send_response(200 if ok else 503); self.end_headers(); self.wfile.write(b"{{}}")
HTTPServer(("127.0.0.1", port), H).serve_forever()
"""


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


@pytest.fixture
def switch(tmp_path: Path) -> Iterator[Any]:
    spec = importlib.util.spec_from_file_location("switch_under_test", HERE / "switch.py")
    assert spec and spec.loader
    mod: Any = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    fake = tmp_path / "bin" / "llama-server"
    fake.parent.mkdir()
    fake.write_text(FAKE.format())
    fake.chmod(0o755)
    models = tmp_path / "models"
    models.mkdir()
    for mid in ("qwen3-14b", "qwen3-4b-2507"):
        (models / mod.MODELS[mid]["file"]).write_bytes(b"gguf")
    mod.LLAMA_SERVER = fake
    mod.MODELS_DIR = models
    mod.STATE_DIR = tmp_path / "state"
    mod.STATE_FILE = mod.STATE_DIR / "state.json"
    mod.LOG_DIR = mod.STATE_DIR / "logs"
    mod.SLOTS = {"main": {"port": free_port(), "default": "qwen3-14b"}, "small": {"port": free_port(), "default": None}}
    yield mod


@pytest.fixture
def server(switch: Any) -> Iterator[tuple[str, Any]]:
    switcher = switch.Switcher()
    httpd = switch.ThreadingHTTPServer(("127.0.0.1", 0), switch.make_handler(switcher, TOKEN))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{httpd.server_address[1]}", switcher
    httpd.shutdown()
    for slot in switcher.slots.values():
        slot.stop()


def call(base: str, path: str, body: dict[str, Any] | None = None, key: str = TOKEN) -> tuple[int, Any]:
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(base + path, data=data, headers={"authorization": f"Bearer {key}"})  # noqa: S310
    try:
        with urllib.request.urlopen(req, timeout=10) as res:  # noqa: S310 - a local test server
            return res.status, json.loads(res.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def wait_for(base: str, slot: str, state: str, seconds: float = 15) -> dict[str, Any]:
    deadline = time.time() + seconds
    while time.time() < deadline:
        found = next(s for s in call(base, "/status")[1]["slots"] if s["id"] == slot)
        if found["state"] == state:
            return dict(found)
        time.sleep(0.2)
    raise AssertionError(f"{slot} never became {state}: {found}")


def test_starts_switches_and_stops_a_model(server: tuple[str, Any], switch: Any) -> None:
    base, switcher = server
    assert call(base, "/switch", {"slot": "main", "model": "qwen3-14b"})[0] == 200
    assert wait_for(base, "main", "ready")["model"] == "qwen3-14b"
    first = switcher.slots["main"].proc.pid

    call(base, "/switch", {"slot": "main", "model": "qwen3-4b-2507"})
    assert wait_for(base, "main", "ready")["model"] == "qwen3-4b-2507"
    assert switcher.slots["main"].proc.pid != first

    call(base, "/switch", {"slot": "main", "model": None})
    wait_for(base, "main", "off")
    assert switcher.slots["main"].proc is None
    # The choice is kept for next time.
    assert json.loads(switch.STATE_FILE.read_text())["main"] is None


def test_a_missing_model_file_fails_with_a_reason(server: tuple[str, Any]) -> None:
    base, _ = server
    call(base, "/switch", {"slot": "small", "model": "qwen3-4b"})
    failed = wait_for(base, "small", "failed")
    assert "isn't downloaded" in failed["error"]
    models = {m["id"]: m for m in call(base, "/status")[1]["models"]}
    assert models["qwen3-4b"]["downloaded"] is False
    assert models["qwen3-14b"]["downloaded"] is True


def test_refuses_without_the_token_or_with_unknown_names(server: tuple[str, Any]) -> None:
    base, _ = server
    assert call(base, "/status", key="wrong")[0] == 401
    assert call(base, "/switch", {"slot": "main", "model": "x"}, key="wrong")[0] == 401
    assert call(base, "/switch", {"slot": "main", "model": "../../bin/sh"}) == (400, {"error": "Unknown model."})
    assert call(base, "/switch", {"slot": "gpu", "model": None}) == (400, {"error": "Unknown slot."})
    assert call(base, "/download", {"model": "https://example.com/x.gguf"})[0] == 400


def test_notices_a_model_started_by_hand(server: tuple[str, Any], switch: Any) -> None:
    base, _ = server
    port = switch.SLOTS["small"]["port"]
    proc = subprocess.Popen(switch.command("qwen3-4b-2507", port))  # noqa: S603
    try:
        found = wait_for(base, "small", "ready")
        assert found["external"] is True
        assert found["model"] == "qwen3-4b-2507"
        call(base, "/switch", {"slot": "small", "model": None})
        wait_for(base, "small", "off")
        assert proc.wait(timeout=10) is not None
    finally:
        proc.kill()
