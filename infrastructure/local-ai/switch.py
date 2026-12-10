#!/usr/bin/env python3
"""The local AI switcher (ADR 0043): starts and stops the llama-servers on this Mac for the dashboard.

Run it on the Mac itself, not in Docker (`pnpm ai`). It listens on 127.0.0.1:8399; the API reaches it from Docker at
http://host.docker.internal:8399 with the token in .env (LOCAL_AI_SWITCH_TOKEN), and the dashboard asks the API.

There are two places a model can run, each on a fixed port, because the apps look for them there:
- main  (port 8400, LLM_BASE_URL): Speaking, Writing, vocabulary, the dictionary;
- small (port 8401, CHUNK_LLM_BASE_URL and CORRECT_LLM_BASE_URL): chunk translations, Writing corrections,
  Speaking "Build your answer".
Any model from the list below can be put in either place, or the place can be turned off. Only these models and these
llama-server settings can ever be started: the request only names a model id from the list.

The last choice is saved in ~/.english-ai/state.json and started again next time. Stopping the switcher (Ctrl + C)
stops the models it started. Models started by hand on 8400/8401 are shown too, and can be switched off from here.

Standard library only, Python 3.9 or newer.
"""

from __future__ import annotations

import contextlib
import hmac
import json
import os
import shutil
import signal
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

HOME = Path.home()
ROOT = Path(__file__).resolve().parents[2]
MODELS_DIR = Path(os.environ.get("LOCAL_AI_MODELS_DIR", HOME / "models")).expanduser()
LLAMA_SERVER = Path(os.environ.get("LLAMA_SERVER", HOME / "llama.cpp/build/bin/llama-server")).expanduser()
STATE_DIR = HOME / ".english-ai"
STATE_FILE = STATE_DIR / "state.json"
LOG_DIR = STATE_DIR / "logs"
HOST = "127.0.0.1"
PORT = int(os.environ.get("LOCAL_AI_SWITCH_PORT", "8399"))
GB = 1024**3

# The models the switcher can start. `memory` is about what llama-server uses with the settings below (GB).
MODELS: dict[str, dict[str, Any]] = {
    "qwen3-14b": {
        "name": "Qwen3-14B",
        "file": "Qwen3-14B-Q4_K_M.gguf",
        "size": 9.0,
        "memory": 9.5,
        "note": "The biggest and best at writing; slowest (about 20 s a Speaking question).",
        "url": "https://huggingface.co/Qwen/Qwen3-14B-GGUF/resolve/main/Qwen3-14B-Q4_K_M.gguf",
    },
    "qwen3-4b-2507": {
        "name": "Qwen3-4B-Instruct-2507",
        "file": "Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
        "size": 2.5,
        "memory": 3.0,
        "note": "Small and fast, answers directly (no thinking mode). About 3 times faster than the 14B.",
        "url": "https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/main/"
        "Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
    },
    "qwen3-4b": {
        "name": "Qwen3-4B",
        "file": "Qwen3-4B-Q4_K_M.gguf",
        "size": 2.5,
        "memory": 3.0,
        "note": "The original small Qwen3 (April 2025). The apps turn its thinking mode off.",
        "url": "https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf",
    },
}

SLOTS: dict[str, dict[str, Any]] = {
    "main": {"port": 8400, "default": "qwen3-14b"},
    "small": {"port": 8401, "default": "qwen3-4b-2507"},
}


def read_token() -> str:
    """LOCAL_AI_SWITCH_TOKEN from the environment, or from the project's .env (never printed)."""
    token = os.environ.get("LOCAL_AI_SWITCH_TOKEN", "")
    env = ROOT / ".env"
    if not token and env.exists():
        for line in env.read_text().splitlines():
            if line.startswith("LOCAL_AI_SWITCH_TOKEN="):
                token = line.split("=", 1)[1].strip().strip("\"'")
    return token


def command(model_id: str, port: int) -> list[str]:
    """The llama-server command line: the same settings the project has always used (ADR 0007, 0038)."""
    model = MODELS[model_id]
    return [
        str(LLAMA_SERVER),
        "-m", str(MODELS_DIR / model["file"]),
        "--alias", model_id,
        "--host", "127.0.0.1",
        "--port", str(port),
        "-ngl", "0",
        "--device", "none",
        "-c", "8192",
        "--jinja",
        "-t", "4",
    ]  # fmt: skip


def listener_pid(port: int) -> int | None:
    """The process listening on a port, if it's a llama-server."""
    try:
        # Fixed system tools (lsof, ps) with numbers only: nothing from a request reaches them.
        out = subprocess.run(  # noqa: S603
            ["lsof", "-nP", f"-iTCP:{port}", "-sTCP:LISTEN", "-t"],  # noqa: S607
            capture_output=True,
            text=True,
            timeout=5,
        ).stdout.split()
    except (OSError, subprocess.TimeoutExpired):
        return None
    for pid in out:
        cmd = process_command(int(pid))
        if "llama-server" in cmd:
            return int(pid)
    return None


def process_command(pid: int) -> str:
    try:
        return subprocess.run(  # noqa: S603
            ["ps", "-o", "command=", "-p", str(pid)],  # noqa: S607
            capture_output=True,
            text=True,
        ).stdout
    except OSError:
        return ""


def model_of_command(cmd: str) -> str | None:
    """Which listed model a running llama-server has loaded, from its -m path."""
    for model_id, model in MODELS.items():
        if model["file"] in cmd:
            return model_id
    return None


def healthy(port: int) -> bool | None:
    """True: ready. False: loading. None: nothing answers."""
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=2) as res:
            return bool(res.status == 200)
    except urllib.error.HTTPError as e:
        return False if e.code == 503 else None
    except (OSError, ValueError):
        return None


def stop_pid(pid: int, wait: float = 15.0) -> None:
    try:
        os.kill(pid, signal.SIGTERM)
    except ProcessLookupError:
        return
    deadline = time.time() + wait
    while time.time() < deadline:
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return
        # Reap it when it's our own child, or it lingers as a zombie.
        with contextlib.suppress(ChildProcessError):
            os.waitpid(pid, os.WNOHANG)
        time.sleep(0.2)
    with contextlib.suppress(ProcessLookupError):
        os.kill(pid, signal.SIGKILL)


def last_lines(path: Path, n: int = 6) -> str:
    try:
        lines = [line for line in path.read_text(errors="replace").splitlines() if line.strip()]
    except OSError:
        return ""
    return "\n".join(lines[-n:])


class Slot:
    def __init__(self, slot_id: str, port: int) -> None:
        self.id = slot_id
        self.port = port
        self.model: str | None = None
        self.state = "off"  # off | stopping | starting | ready | failed
        self.since = time.time()
        self.error: str | None = None
        self.proc: subprocess.Popen[bytes] | None = None
        self.external_pid: int | None = None
        self.lock = threading.Lock()
        # One switch at a time: a newer choice waits (at most a second) for the older one to notice and give up.
        self.run_lock = threading.Lock()
        self.generation = 0

    def view(self) -> dict[str, Any]:
        self.refresh()
        return {
            "id": self.id,
            "port": self.port,
            "model": self.model,
            "state": self.state,
            "since": self.since,
            "error": self.error,
            "external": self.external_pid is not None,
        }

    def set(self, state: str, error: str | None = None) -> None:
        self.state = state
        self.error = error
        self.since = time.time()

    def refresh(self) -> None:
        """Notices a model that stopped by itself, or one that someone started by hand (and when it's loaded)."""
        if self.run_lock.locked():
            return  # a switch is under way: it keeps the state itself
        if self.proc is not None:
            if self.proc.poll() is not None:
                self.proc = None
                self.set("failed", "The model stopped by itself.\n" + last_lines(LOG_DIR / f"{self.id}.log"))
            return
        pid = listener_pid(self.port)
        if pid:
            if pid != self.external_pid:
                self.external_pid = pid
                self.model = model_of_command(process_command(pid))
            state = "ready" if healthy(self.port) else "starting"
            if state != self.state:
                self.set(state)
        elif self.external_pid:
            self.external_pid = None
            self.model = None
            self.set("off")

    def stop(self) -> None:
        if self.proc is not None:
            stop_pid(self.proc.pid)
            self.proc = None
        pid = self.external_pid or listener_pid(self.port)
        if pid:
            stop_pid(pid)
        self.external_pid = None

    def switch(self, model_id: str | None) -> None:
        """Stops what runs here and starts the chosen model (in the background); None just stops."""
        with self.lock:
            self.generation += 1
            generation = self.generation
            self.set("stopping")
            self.model = model_id
        threading.Thread(target=self._switch, args=(model_id, generation), daemon=True).start()

    def _switch(self, model_id: str | None, generation: int) -> None:
        with self.run_lock:
            if generation == self.generation:
                self._run(model_id, generation)

    def _run(self, model_id: str | None, generation: int) -> None:
        self.stop()
        if generation != self.generation:
            return
        if model_id is None:
            self.set("off")
            return
        path = MODELS_DIR / MODELS[model_id]["file"]
        if not path.exists():
            self.set("failed", f"{path.name} isn't downloaded yet.")
            return
        if not LLAMA_SERVER.exists():
            self.set("failed", f"llama-server isn't at {LLAMA_SERVER}.")
            return
        LOG_DIR.mkdir(parents=True, exist_ok=True)
        log_path = LOG_DIR / f"{self.id}.log"
        with open(log_path, "wb") as log:
            # Only a listed model with fixed settings: the request names nothing but a model id from MODELS.
            self.proc = subprocess.Popen(command(model_id, self.port), stdout=log, stderr=subprocess.STDOUT)  # noqa: S603
        self.set("starting")
        print(f"[{self.id}] starting {MODELS[model_id]['name']} on port {self.port}", flush=True)
        while generation == self.generation:
            if self.proc is None or self.proc.poll() is not None:
                self.proc = None
                self.set("failed", "llama-server stopped while loading.\n" + last_lines(log_path))
                print(f"[{self.id}] failed: see {log_path}", flush=True)
                return
            if healthy(self.port):
                self.set("ready")
                print(f"[{self.id}] ready: {MODELS[model_id]['name']}", flush=True)
                return
            time.sleep(1)


class Downloads:
    def __init__(self) -> None:
        self.progress: dict[str, float] = {}
        self.errors: dict[str, str] = {}

    def start(self, model_id: str) -> str | None:
        model = MODELS[model_id]
        target = MODELS_DIR / model["file"]
        if target.exists():
            return None
        if model_id in self.progress:
            return None
        MODELS_DIR.mkdir(parents=True, exist_ok=True)
        free = shutil.disk_usage(MODELS_DIR).free / GB
        if free < model["size"] + 3:
            return (
                f"Not enough disk space: {model['name']} needs about {model['size']:.1f} GB plus 3 GB to spare, "
                f"and {free:.1f} GB is free."
            )
        self.progress[model_id] = 0.0
        self.errors.pop(model_id, None)
        threading.Thread(target=self._download, args=(model_id,), daemon=True).start()
        return None

    def _download(self, model_id: str) -> None:
        model = MODELS[model_id]
        target = MODELS_DIR / model["file"]
        part = target.with_name(target.name + ".part")
        print(f"[download] {model['name']} → {target}", flush=True)
        try:
            req = urllib.request.Request(model["url"], headers={"User-Agent": "local-ai-switch"})  # noqa: S310 - listed https URL
            with urllib.request.urlopen(req, timeout=60) as res, open(part, "wb") as out:  # noqa: S310
                total = int(res.headers.get("Content-Length") or 0) or int(model["size"] * GB)
                done = 0
                while True:
                    chunk = res.read(1024 * 1024)
                    if not chunk:
                        break
                    out.write(chunk)
                    done += len(chunk)
                    self.progress[model_id] = min(done / total, 0.999)
            part.rename(target)
            print(f"[download] {model['name']} done", flush=True)
        except Exception as e:
            self.errors[model_id] = f"The download failed: {e}"
            part.unlink(missing_ok=True)
        finally:
            self.progress.pop(model_id, None)


class Switcher:
    def __init__(self) -> None:
        self.slots = {sid: Slot(sid, s["port"]) for sid, s in SLOTS.items()}
        self.downloads = Downloads()

    def status(self) -> dict[str, Any]:
        disk = shutil.disk_usage(MODELS_DIR if MODELS_DIR.exists() else HOME)
        return {
            "slots": [slot.view() for slot in self.slots.values()],
            "models": [
                {
                    "id": mid,
                    "name": m["name"],
                    "file": m["file"],
                    "sizeGb": m["size"],
                    "memoryGb": m["memory"],
                    "note": m["note"],
                    "downloaded": (MODELS_DIR / m["file"]).exists(),
                    "downloading": self.downloads.progress.get(mid),
                    "downloadError": self.downloads.errors.get(mid),
                }
                for mid, m in MODELS.items()
            ],
            "memoryGb": round(os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / GB, 1),
            "freeDiskGb": round(disk.free / GB, 1),
        }

    def save(self) -> None:
        STATE_DIR.mkdir(parents=True, exist_ok=True)
        STATE_FILE.write_text(json.dumps({sid: slot.model for sid, slot in self.slots.items()}))

    def restore(self) -> None:
        """At start: keeps models already running, and starts the ones chosen last time (or the defaults)."""
        try:
            chosen = json.loads(STATE_FILE.read_text())
        except (OSError, ValueError):
            chosen = {sid: s["default"] for sid, s in SLOTS.items()}
        for sid, slot in self.slots.items():
            slot.refresh()
            if slot.external_pid:
                name = MODELS.get(slot.model or "", {}).get("name", "an unknown model")
                print(f"[{sid}] already running: {name} on port {slot.port}", flush=True)
                continue
            model_id = chosen.get(sid)
            if model_id in MODELS:
                slot.switch(model_id)

    def shutdown(self) -> None:
        for slot in self.slots.values():
            if slot.proc is not None:
                print(f"[{slot.id}] stopping", flush=True)
                stop_pid(slot.proc.pid)


def make_handler(switcher: Switcher, token: str) -> type:
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:
            pass

        def send(self, status: int, body: dict[str, Any]) -> None:
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def allowed(self) -> bool:
            given = self.headers.get("authorization", "").removeprefix("Bearer ")
            if hmac.compare_digest(given.encode(), token.encode()):
                return True
            self.send(401, {"error": "Wrong or missing token."})
            return False

        def do_GET(self) -> None:
            if self.path == "/health":
                self.send(200, {"status": "ok"})
            elif self.path == "/status":
                if self.allowed():
                    self.send(200, switcher.status())
            else:
                self.send(404, {"error": "Not found."})

        def do_POST(self) -> None:
            if not self.allowed():
                return
            try:
                length = min(int(self.headers.get("content-length") or 0), 10_000)
                body = json.loads(self.rfile.read(length) or b"{}")
            except ValueError:
                self.send(400, {"error": "Not JSON."})
                return
            model_id = body.get("model")
            if model_id is not None and model_id not in MODELS:
                self.send(400, {"error": "Unknown model."})
                return
            if self.path == "/switch":
                slot = switcher.slots.get(body.get("slot"))
                if slot is None:
                    self.send(400, {"error": "Unknown slot."})
                    return
                slot.switch(model_id)
                switcher.save()
                self.send(200, switcher.status())
            elif self.path == "/download" and model_id:
                problem = switcher.downloads.start(model_id)
                if problem:
                    self.send(409, {"error": problem})
                else:
                    self.send(200, switcher.status())
            else:
                self.send(404, {"error": "Not found."})

    return Handler


def main() -> None:
    token = read_token()
    if len(token) < 32:
        print(
            "LOCAL_AI_SWITCH_TOKEN (32+ characters) is missing from .env.\n"
            'Add one with:  echo "LOCAL_AI_SWITCH_TOKEN=$(openssl rand -hex 32)" >> .env\n'
            "then run `pnpm docker:up` so the API gets it too.",
            file=sys.stderr,
        )
        sys.exit(1)
    switcher = Switcher()
    try:
        server = ThreadingHTTPServer((HOST, PORT), make_handler(switcher, token))
    except OSError:
        print(f"Port {PORT} is busy: is the switcher already running in another tab?", file=sys.stderr)
        sys.exit(1)
    print(f"Local AI switcher on http://{HOST}:{PORT}  (Ctrl + C stops it and the models it started)", flush=True)
    print(f"Models folder: {MODELS_DIR}   Logs: {LOG_DIR}", flush=True)
    switcher.restore()

    def stop(*_: Any) -> None:
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGINT, stop)
    signal.signal(signal.SIGTERM, stop)
    server.serve_forever()
    switcher.shutdown()
    print("Stopped.", flush=True)


if __name__ == "__main__":
    main()
