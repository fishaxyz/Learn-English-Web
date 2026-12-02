/* global window, document, localStorage, getComputedStyle, location, setTimeout, Blob, XMLSerializer, URL, navigator, requestAnimationFrame -- a plain browser script, no bundler */
/* Architecture Explorer: renders window.ARCHITECTURE (data.js). Plain JavaScript, no build step. Routes live in the
   URL hash (#overview, #d-context, #stack…), so every view can be bookmarked. */
(function () {
  "use strict";
  const A = window.ARCHITECTURE;
  const $ = (sel, root = document) => root.querySelector(sel);
  const main = $("#main");
  const store = {
    get(key, fallback) {
      try {
        return localStorage.getItem(`arch-explorer:${key}`) ?? fallback;
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(`arch-explorer:${key}`, value);
      } catch {
        /* storage blocked: the setting lasts for this visit only */
      }
    },
  };
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const paths = (list) => `<ul class="paths">${list.map((p) => `<li><code>${esc(p)}</code></li>`).join("")}</ul>`;

  let view = store.get("view", "current") === "future" ? "future" : "current";

  /* ------------------------------------------------------------ theme */
  const isDark = () => {
    const t = document.documentElement.dataset.theme;
    if (t) return t === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  };
  const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  function initMermaid() {
    if (!window.mermaid) return;
    window.mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: "base",
      fontFamily: token("--font-sans"),
      flowchart: { htmlLabels: true, curve: "basis", padding: 12 },
      sequence: { mirrorActors: false },
      er: { useMaxWidth: false },
      themeVariables: {
        darkMode: isDark(),
        background: token("--panel"),
        primaryColor: token("--panel-2"),
        primaryBorderColor: token("--accent"),
        primaryTextColor: token("--ink"),
        secondaryColor: token("--accent-soft"),
        tertiaryColor: token("--panel"),
        lineColor: token("--muted"),
        textColor: token("--ink"),
        clusterBkg: token("--bg"),
        clusterBorder: token("--line"),
        noteBkgColor: token("--warn-soft"),
        noteTextColor: token("--ink"),
        noteBorderColor: token("--warn"),
        actorBkg: token("--panel-2"),
        actorBorder: token("--accent"),
        actorTextColor: token("--ink"),
        signalColor: token("--ink"),
        signalTextColor: token("--ink"),
        labelBoxBkgColor: token("--panel-2"),
        labelBoxBorderColor: token("--line"),
        labelTextColor: token("--ink"),
        loopTextColor: token("--ink"),
        edgeLabelBackground: token("--panel"),
        attributeBackgroundColorOdd: token("--panel"),
        attributeBackgroundColorEven: token("--panel-2"),
        fontSize: "14px",
      },
    });
  }
  $("#theme-btn").addEventListener("click", () => {
    const next = isDark() ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    store.set("theme", next);
    initMermaid();
    route();
  });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (!document.documentElement.dataset.theme) {
      initMermaid();
      route();
    }
  });

  /* ------------------------------------------------------------ navigation */
  const REFERENCE = [
    { id: "overview", title: "Overview", kind: "◎" },
    { id: "stack", title: "Technology stack", kind: "≡" },
    { id: "modules", title: "Module responsibilities", kind: "▦" },
    { id: "database", title: "Database", kind: "⛁" },
    { id: "features", title: "Feature status", kind: "✓" },
    { id: "risks", title: "Technical debt & risks", kind: "!" },
    { id: "recommendations", title: "Recommendations", kind: "→" },
  ];
  const diagramsInView = () => A.diagrams.filter((d) => d.view === view);

  function renderNav() {
    const filter = $("#nav-filter").value.trim().toLowerCase();
    const match = (t) => !filter || t.toLowerCase().includes(filter);
    const groups = {};
    for (const d of diagramsInView()) (groups[d.group] ??= []).push(d);
    const current = location.hash.slice(1) || "overview";
    const link = (id, title, kind) =>
      `<li><a href="#${id}" ${current === id ? 'aria-current="page"' : ""}><span class="kind">${kind}</span>${esc(title)}</a></li>`;
    let html = "";
    const refs = REFERENCE.filter((r) => match(r.title));
    if (refs.length) {
      html += `<div class="nav-group"><p>Reference</p><ul>${refs.map((r) => link(r.id, r.title, r.kind)).join("")}</ul></div>`;
    }
    for (const [group, list] of Object.entries(groups)) {
      const items = list.filter((d) => match(d.title));
      if (!items.length) continue;
      html += `<div class="nav-group"><p>${esc(group)}</p><ul>${items.map((d) => link(`d-${d.id}`, d.title, "◇")).join("")}</ul></div>`;
    }
    $("#nav").innerHTML = html || `<p class="sidebar-foot">Nothing matches “${esc(filter)}”.</p>`;
  }
  $("#nav-filter").addEventListener("input", renderNav);

  function setView(next) {
    view = next;
    store.set("view", next);
    for (const b of document.querySelectorAll(".segmented button")) {
      b.setAttribute("aria-pressed", String(b.dataset.view === next));
    }
    const chip = $("#view-chip");
    chip.textContent = next === "future" ? "Proposed architecture" : "Current architecture";
    chip.classList.toggle("future", next === "future");
    const hash = location.hash.slice(1);
    const d = A.diagrams.find((x) => `d-${x.id}` === hash);
    if (d && d.view !== next) {
      const first = diagramsInView()[0];
      location.hash = first ? `d-${first.id}` : "overview";
    } else {
      route();
    }
  }
  for (const b of document.querySelectorAll(".segmented button")) {
    b.addEventListener("click", () => setView(b.dataset.view));
  }

  const sidebar = $("#sidebar");
  $("#menu-btn").addEventListener("click", () => {
    const open = !sidebar.classList.contains("open");
    sidebar.classList.toggle("open", open);
    $("#menu-btn").setAttribute("aria-expanded", String(open));
  });
  $("#nav").addEventListener("click", (e) => {
    if (e.target.closest("a")) {
      sidebar.classList.remove("open");
      $("#menu-btn").setAttribute("aria-expanded", "false");
    }
  });

  /* ------------------------------------------------------------ diagram viewer */
  let renderCount = 0;
  function diagramPage(d) {
    const future = d.view === "future";
    main.innerHTML = `
      <section class="page-head">
        <p class="eyebrow ${future ? "future" : ""}">${future ? "Proposed · not implemented" : `Current · ${esc(d.group)}`}</p>
        <h1>${esc(d.title)}</h1>
        <p>${esc(d.summary)}</p>
      </section>
      ${future ? '<p class="notice">This is a proposal for the future architecture. Nothing in this diagram exists in the code yet.</p>' : ""}
      <section class="panel viewer" aria-label="Diagram">
        <div class="toolbar" role="toolbar" aria-label="Diagram tools">
          <button type="button" class="icon-btn" data-act="out" aria-label="Zoom out" title="Zoom out">−</button>
          <span class="zoom-level" aria-live="polite">100%</span>
          <button type="button" class="icon-btn" data-act="in" aria-label="Zoom in" title="Zoom in">+</button>
          <button type="button" class="icon-btn" data-act="fit" title="Fit to view">Fit</button>
          <button type="button" class="icon-btn" data-act="reset" title="Actual size">1:1</button>
          <span class="spacer"></span>
          <span class="hint">Drag to pan · scroll to zoom</span>
          <button type="button" class="icon-btn" data-act="full" title="Fullscreen">⛶ Fullscreen</button>
          <button type="button" class="icon-btn" data-act="svg" title="Download as SVG">⤓ SVG</button>
          <button type="button" class="icon-btn" data-act="copy" title="Copy the Mermaid source">Copy source</button>
        </div>
        <div class="canvas" tabindex="0" aria-label="${esc(d.title)} diagram. Use + and − to zoom, arrow keys to pan.">
          <div class="stage"></div>
        </div>
      </section>
      <section class="facts">
        <div class="panel"><h2>Source files</h2>${paths(d.sources)}</div>
        <div class="panel"><h2>Mermaid source</h2>
          <details class="source"><summary>Show the diagram's source</summary><pre>${esc(d.code)}</pre></details>
        </div>
      </section>`;
    const canvas = $(".canvas", main);
    const stage = $(".stage", canvas);
    const level = $(".zoom-level", main);
    const state = { x: 0, y: 0, s: 1 };
    const apply = () => {
      stage.style.transform = `translate(${state.x}px, ${state.y}px) scale(${state.s})`;
      level.textContent = `${Math.round(state.s * 100)}%`;
    };
    const svgSize = () => {
      const svg = stage.querySelector("svg");
      if (!svg) return { w: 1, h: 1 };
      const vb = svg.viewBox && svg.viewBox.baseVal;
      return vb && vb.width ? { w: vb.width, h: vb.height } : { w: svg.clientWidth, h: svg.clientHeight };
    };
    const fit = () => {
      const { w, h } = svgSize();
      const box = canvas.getBoundingClientRect();
      const s = Math.min((box.width - 40) / w, (box.height - 40) / h, 1.6);
      state.s = Math.max(0.1, s);
      state.x = (box.width - w * state.s) / 2;
      state.y = (box.height - h * state.s) / 2;
      apply();
    };
    const zoomAt = (factor, cx, cy) => {
      const next = Math.min(6, Math.max(0.1, state.s * factor));
      const k = next / state.s;
      state.x = cx - (cx - state.x) * k;
      state.y = cy - (cy - state.y) * k;
      state.s = next;
      apply();
    };
    const center = () => {
      const r = canvas.getBoundingClientRect();
      return [r.width / 2, r.height / 2];
    };

    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const r = canvas.getBoundingClientRect();
        zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - r.left, e.clientY - r.top);
      },
      { passive: false }
    );
    let drag = null;
    canvas.addEventListener("pointerdown", (e) => {
      drag = { x: e.clientX - state.x, y: e.clientY - state.y };
      canvas.setPointerCapture(e.pointerId);
      canvas.classList.add("dragging");
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!drag) return;
      state.x = e.clientX - drag.x;
      state.y = e.clientY - drag.y;
      apply();
    });
    const endDrag = () => {
      drag = null;
      canvas.classList.remove("dragging");
    };
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);
    canvas.addEventListener("keydown", (e) => {
      const step = 60;
      const keys = {
        ArrowLeft: () => (state.x += step),
        ArrowRight: () => (state.x -= step),
        ArrowUp: () => (state.y += step),
        ArrowDown: () => (state.y -= step),
        "+": () => zoomAt(1.2, ...center()),
        "=": () => zoomAt(1.2, ...center()),
        "-": () => zoomAt(1 / 1.2, ...center()),
        0: fit,
      };
      if (keys[e.key]) {
        e.preventDefault();
        keys[e.key]();
        apply();
      }
    });

    const fullscreen = () => {
      if (document.fullscreenElement) return void document.exitFullscreen();
      if (canvas.requestFullscreen) {
        canvas.requestFullscreen().then(() => setTimeout(fit, 120), () => pseudoFull());
      } else pseudoFull();
    };
    const pseudoFull = () => {
      canvas.classList.toggle("pseudo-full");
      setTimeout(fit, 60);
    };
    document.addEventListener("fullscreenchange", () => setTimeout(fit, 120), { once: true });

    const exportSvg = () => {
      const svg = stage.querySelector("svg");
      if (!svg) return;
      const copy = svg.cloneNode(true);
      copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      copy.setAttribute("style", `background:${token("--panel")}`);
      const blob = new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${d.id}${d.view === "future" ? "-proposed" : ""}.svg`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    };
    const copySource = (btn) => {
      const done = (text) => {
        btn.textContent = text;
        setTimeout(() => (btn.textContent = "Copy source"), 1600);
      };
      if (navigator.clipboard) {
        navigator.clipboard.writeText(d.code).then(
          () => done("Copied"),
          () => done("Copy blocked")
        );
      } else done("Copy blocked");
    };

    $(".toolbar", main).addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === "in") zoomAt(1.2, ...center());
      if (act === "out") zoomAt(1 / 1.2, ...center());
      if (act === "fit") fit();
      if (act === "reset") {
        state.s = 1;
        state.x = 20;
        state.y = 20;
        apply();
      }
      if (act === "full") fullscreen();
      if (act === "svg") exportSvg();
      if (act === "copy") copySource(btn);
    });

    if (!window.mermaid) {
      stage.innerHTML =
        '<p class="diagram-error">Mermaid could not load (it comes from cdn.jsdelivr.net). Connect to the internet and reload, or read the Mermaid source below.</p>';
      return;
    }
    const id = `m${++renderCount}`;
    window.mermaid
      .render(id, d.code)
      .then(({ svg }) => {
        stage.innerHTML = svg;
        // Mermaid sizes the drawing to its container; give it its own size so zoom and fit work from real pixels.
        const el = stage.querySelector("svg");
        const vb = el && el.viewBox && el.viewBox.baseVal;
        if (el && vb && vb.width) {
          el.setAttribute("width", String(vb.width));
          el.setAttribute("height", String(vb.height));
          el.style.maxWidth = "none";
          el.style.width = `${vb.width}px`;
          el.style.height = `${vb.height}px`;
        }
        requestAnimationFrame(fit);
        // Web fonts can arrive after the first fit and change the drawing's size: fit again once they're in.
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => requestAnimationFrame(fit));
      })
      .catch((err) => {
        stage.innerHTML = `<p class="diagram-error">This diagram failed to render:\n${esc(err.message || err)}</p>`;
        document.getElementById(`d${id}`)?.remove();
      });
  }

  /* ------------------------------------------------------------ reference pages */
  const statusLabel = { built: "Built", off: "Switched off", removed: "Removed", planned: "Planned" };

  function overview() {
    const m = A.meta;
    const counts = A.features.reduce((acc, f) => ((acc[f.status] = (acc[f.status] || 0) + 1), acc), {});
    const tableCount = A.tables.reduce((n, [, t]) => n + t.length, 0);
    const high = A.risks.filter((r) => r.severity === "high").length;
    main.innerHTML = `
      <section class="page-head">
        <p class="eyebrow">${esc(m.project)} · analysed ${esc(m.analysedOn)} · branch <code>${esc(m.branch)}</code> @ <code>${esc(m.commit)}</code></p>
        <h1>${esc(m.product)} architecture</h1>
        <p>A Next.js website and dashboard on one GraphQL API (Yoga + Drizzle + PostgreSQL), with a Python worker for
        speech, language and AI jobs, all run with Docker Compose. Diagrams and tables below are read from the code;
        switch to <strong>Proposed</strong> in the sidebar for the suggested future architecture.</p>
      </section>
      <section class="stats">
        <div class="panel stat"><div class="n">6</div><div class="l">Compose services (5 long-running)</div></div>
        <div class="panel stat"><div class="n">${tableCount}</div><div class="l">Database tables</div></div>
        <div class="panel stat"><div class="n">${counts.built || 0}</div><div class="l">Features built · ${counts.planned || 0} planned</div></div>
        <div class="panel stat"><div class="n">${high}</div><div class="l">High risks · ${A.risks.length} in total</div></div>
      </section>
      <p class="notice" style="background:var(--bad-soft);color:var(--bad)">
        Delivery status: <strong>main</strong> holds only <code>${esc(m.mainCommit)}</code>. The current code is
        ${m.commitsAheadOfMain} commits ahead, on a stack of feature branches (${m.localBranches} local branches). See risk R1.
      </p>
      <section class="cards" aria-label="Diagrams">
        ${diagramsInView()
          .map(
            (d) => `<a class="panel card" href="#d-${d.id}"><span class="chip ${d.view === "future" ? "future" : ""}">${esc(d.group)}</span>
            <h3>${esc(d.title)}</h3><p>${esc(d.summary.slice(0, 150))}${d.summary.length > 150 ? "…" : ""}</p></a>`
          )
          .join("")}
      </section>`;
  }

  function stack() {
    main.innerHTML = `
      <section class="page-head"><h1>Technology stack</h1>
        <p>Versions from the package manifests, <code>pyproject.toml</code> and Dockerfiles (pinned exactly in the repo).</p></section>
      <section class="stack-grid">
        ${A.stack
          .map(
            (s) => `<div class="panel"><h2>${esc(s.layer)}</h2><div class="table-wrap"><table>
              <thead><tr><th>Technology</th><th>Version</th><th>Where</th></tr></thead>
              <tbody>${s.items.map(([n, v, w]) => `<tr><td>${esc(n)}</td><td class="tight mono">${esc(v)}</td><td><code>${esc(w)}</code></td></tr>`).join("")}</tbody>
            </table></div></div>`
          )
          .join("")}
      </section>`;
  }

  function modules() {
    const areas = ["all", ...new Set(A.modules.map((m) => m.area))];
    let area = "all";
    const draw = () => {
      $("#mod-body").innerHTML = A.modules
        .filter((m) => area === "all" || m.area === area)
        .map(
          (m) => `<tr><td class="tight"><strong>${esc(m.name)}</strong><br><span class="badge s-off">${esc(m.area)}</span></td>
          <td>${esc(m.role)}</td><td>${paths(m.paths)}</td></tr>`
        )
        .join("");
      for (const b of document.querySelectorAll("#mod-filters button")) b.setAttribute("aria-pressed", String(b.dataset.area === area));
    };
    main.innerHTML = `
      <section class="page-head"><h1>Module responsibilities</h1>
        <p>What each part of the code is responsible for, and where it lives.</p></section>
      <div class="filters" id="mod-filters" role="group" aria-label="Filter by area">
        ${areas.map((a) => `<button type="button" data-area="${a}">${a === "all" ? "All" : esc(a)}</button>`).join("")}
      </div>
      <section class="panel table-wrap"><table>
        <thead><tr><th>Module</th><th>Responsibility</th><th>Source</th></tr></thead><tbody id="mod-body"></tbody>
      </table></section>`;
    $("#mod-filters").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (b) {
        area = b.dataset.area;
        draw();
      }
    });
    draw();
  }

  function database() {
    const er = A.diagrams.filter((d) => d.group === "Database");
    main.innerHTML = `
      <section class="page-head"><h1>Database</h1>
        <p>PostgreSQL 17, schema owned by Drizzle in <code>packages/database/src/schema/</code>; migrations in
        <code>packages/database/migrations/</code>. Tenant data is site-scoped with composite <code>(id, site_id)</code> foreign keys.
        Relationship diagrams: ${er.map((d) => `<a href="#d-${d.id}">${esc(d.title)}</a>`).join(" · ")}.</p></section>
      <section class="tables-grid">
        ${A.tables
          .map(
            ([file, list]) => `<div class="panel"><h3>schema/${esc(file)}</h3><ul>${list.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div>`
          )
          .join("")}
      </section>`;
  }

  function features() {
    let filter = "all";
    const draw = () => {
      $("#feat-body").innerHTML = A.features
        .filter((f) => filter === "all" || f.status === filter)
        .map(
          (f) => `<tr><td>${esc(f.name)}</td><td class="tight"><span class="badge s-${f.status}">${statusLabel[f.status]}</span></td>
          <td class="tight mono">${esc(f.adr)}</td><td>${paths(f.paths)}</td></tr>`
        )
        .join("");
      for (const b of document.querySelectorAll("#feat-filters button")) b.setAttribute("aria-pressed", String(b.dataset.s === filter));
    };
    main.innerHTML = `
      <section class="page-head"><h1>Feature status</h1>
        <p>“Built” means implemented and tested on the current branch stack (not yet merged into main). ADR numbers refer to <code>docs/adr/</code>.</p></section>
      <div class="filters" id="feat-filters" role="group" aria-label="Filter by status">
        ${["all", "built", "off", "removed", "planned"].map((s) => `<button type="button" data-s="${s}">${s === "all" ? "All" : statusLabel[s]}</button>`).join("")}
      </div>
      <section class="panel table-wrap"><table>
        <thead><tr><th>Feature</th><th>Status</th><th>ADR</th><th>Source</th></tr></thead><tbody id="feat-body"></tbody>
      </table></section>`;
    $("#feat-filters").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (b) {
        filter = b.dataset.s;
        draw();
      }
    });
    draw();
  }

  function risks() {
    const order = { high: 0, medium: 1, low: 2 };
    main.innerHTML = `
      <section class="page-head"><h1>Technical debt & risks</h1>
        <p>Found in the code, configuration and git history. Each item names where it shows and what would fix it.</p></section>
      <section class="risk-list">
        ${[...A.risks]
          .sort((a, b) => order[a.severity] - order[b.severity])
          .map(
            (r) => `<article class="panel risk ${r.severity}">
            <span class="id">${esc(r.id)}</span>
            <div>
              <div class="meta"><h3>${esc(r.title)}</h3><span class="badge sev-${r.severity}">${r.severity}</span><span class="badge s-off">${esc(r.kind)}</span></div>
              <p>${esc(r.detail)}</p>
              <p class="fix"><strong>Fix:</strong> ${esc(r.fix)}</p>
              <p>Evidence: <code>${esc(r.evidence)}</code></p>
            </div></article>`
          )
          .join("")}
      </section>`;
  }

  function recommendations() {
    main.innerHTML = `
      <section class="page-head"><h1>Recommendations</h1>
        <p>In order of priority. Effort: S = days, M = one to two weeks. The proposed architecture diagrams show where these lead.</p></section>
      <section class="panel table-wrap"><table>
        <thead><tr><th>#</th><th>Recommendation</th><th>Why</th><th>Effort</th></tr></thead>
        <tbody>${A.recommendations
          .map((r) => `<tr><td class="tight mono">${r.priority}</td><td><strong>${esc(r.title)}</strong></td><td>${esc(r.why)}</td><td class="tight mono">${esc(r.effort)}</td></tr>`)
          .join("")}</tbody>
      </table></section>`;
  }

  /* ------------------------------------------------------------ router */
  const pages = { overview, stack, modules, database, features, risks, recommendations };
  function route() {
    const hash = location.hash.slice(1) || "overview";
    const d = A.diagrams.find((x) => `d-${x.id}` === hash);
    if (d && d.view !== view) view = d.view;
    for (const b of document.querySelectorAll(".segmented button")) b.setAttribute("aria-pressed", String(b.dataset.view === view));
    const ref = REFERENCE.find((r) => r.id === hash);
    $("#crumbs").innerHTML = `Architecture / <strong>${esc(d ? d.title : ref ? ref.title : "Overview")}</strong>`;
    const chip = $("#view-chip");
    chip.textContent = view === "future" ? "Proposed architecture" : "Current architecture";
    chip.classList.toggle("future", view === "future");
    renderNav();
    if (d) diagramPage(d);
    else (pages[hash] || overview)();
    document.title = `${d ? d.title : ref ? ref.title : "Overview"} · Architecture Explorer`;
  }

  $("#brand-sub").textContent = `${A.meta.project} · ${A.meta.commit}`;
  $("#sidebar-foot").innerHTML = `Data: <code>data.js</code> · analysed ${esc(A.meta.analysedOn)}`;
  initMermaid();
  window.addEventListener("hashchange", () => {
    route();
    main.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  });
  route();
})();
