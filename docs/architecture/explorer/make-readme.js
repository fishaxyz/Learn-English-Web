/* global require, process, global, window, console -- a Node script (CommonJS) for the docs only */
/* eslint-disable @typescript-eslint/no-require-imports */
// Run from the repo root: node docs/architecture/explorer/make-readme.js .
// Generates docs/architecture/README.md from docs/architecture/explorer/data.js (one source of facts).
const fs = require("fs");
const path = require("path");
const root = path.resolve(process.argv[2] || ".");
global.window = {};
require(path.join(root, "docs/architecture/explorer/data.js"));
const A = window.ARCHITECTURE;
const m = A.meta;
const out = [];
const p = (s = "") => out.push(s);
p("# Learn-English-Web architecture");
p();
p(`> Generated from \`explorer/data.js\` on ${m.analysedOn}, from branch \`${m.branch}\` at \`${m.commit}\` (${m.commitDate}).`);
p("> Open the interactive version: [`explorer/index.html`](explorer/index.html) (zoom, pan, fullscreen, SVG export, current vs proposed).");
p("> Edit `explorer/data.js`, then regenerate this file, so the two never disagree.");
p();
p(`**Delivery status:** \`main\` holds only \`${m.mainCommit}\`. The code described here is ${m.commitsAheadOfMain} commits ahead, on a stack of feature branches (${m.localBranches} local branches).`);
p();
p("## Contents");
p();
for (const d of A.diagrams) p(`- [${d.view === "future" ? "Proposed: " : ""}${d.title}](#${(d.view === "future" ? "proposed-" : "") + d.title.toLowerCase().replace(/[^a-z0-9 -]/g, "").replace(/ /g, "-")})`);
p("- [Technology stack](#technology-stack)");
p("- [Module responsibilities](#module-responsibilities)");
p("- [Database tables](#database-tables)");
p("- [Feature status](#feature-status)");
p("- [Technical debt and risks](#technical-debt-and-risks)");
p("- [Recommendations](#recommendations)");
p();
for (const view of ["current", "future"]) {
  p(view === "current" ? "## Current architecture" : "## Proposed architecture (not implemented)");
  p();
  for (const d of A.diagrams.filter((x) => x.view === view)) {
    p(`### ${view === "future" ? "Proposed: " : ""}${d.title}`);
    p();
    p(d.summary);
    p();
    p("```mermaid");
    p(d.code);
    p("```");
    p();
    p(`Sources: ${d.sources.map((s) => `\`${s}\``).join(", ")}`);
    p();
  }
}
p("## Technology stack");
p();
for (const s of A.stack) {
  p(`### ${s.layer}`);
  p();
  p("| Technology | Version | Where |");
  p("|---|---|---|");
  for (const [n, v, w] of s.items) p(`| ${n} | ${v} | \`${w}\` |`);
  p();
}
p("## Module responsibilities");
p();
p("| Module | Area | Responsibility | Source |");
p("|---|---|---|---|");
for (const x of A.modules) p(`| ${x.name} | ${x.area} | ${x.role} | ${x.paths.map((q) => `\`${q}\``).join("<br>")} |`);
p();
p("## Database tables");
p();
p(`${A.tables.reduce((n, [, t]) => n + t.length, 0)} tables, defined in \`packages/database/src/schema/\`:`);
p();
for (const [file, list] of A.tables) p(`- \`${file}\`: ${list.map((t) => `\`${t}\``).join(", ")}`);
p();
p("## Feature status");
p();
p("| Feature | Status | ADR | Source |");
p("|---|---|---|---|");
for (const f of A.features) p(`| ${f.name} | ${f.status} | ${f.adr} | ${f.paths.map((q) => `\`${q}\``).join("<br>")} |`);
p();
p("## Technical debt and risks");
p();
p("| ID | Severity | Kind | Risk | Fix | Evidence |");
p("|---|---|---|---|---|---|");
for (const r of A.risks) p(`| ${r.id} | ${r.severity} | ${r.kind} | **${r.title}**: ${r.detail} | ${r.fix} | \`${r.evidence}\` |`);
p();
p("## Recommendations");
p();
p("| # | Recommendation | Why | Effort |");
p("|---|---|---|---|");
for (const r of A.recommendations) p(`| ${r.priority} | ${r.title} | ${r.why} | ${r.effort} |`);
p();
fs.writeFileSync(path.join(root, "docs/architecture/README.md"), out.join("\n"));
console.log("README.md written,", out.length, "lines");
