"use client";

import {
  applyNodeChanges,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getSmoothStepPath,
  useInternalNode,
  useNodesInitialized,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeChange,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import ELK, { type ElkExtendedEdge, type ElkNode } from "elkjs/lib/elk.bundled.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Details, GEdge, GNode, Graph } from "../../lib/architecture/graphs";

/**
 * One Control Center diagram (ADR 0025): ELK places the boxes (groups inside groups, arrows around them), React Flow
 * draws them with zoom, pan, a minimap and full screen. A group's − folds it into one box; a click shows details.
 * Boxes and groups can be dragged (a group carries what's inside it); "Tidy up" puts everything back; "Undo" (⌘Z or
 * Ctrl+Z) takes back the last move, fold or tidy-up.
 */

const elk = new ELK();

/** Box colours by what a thing does (the legend explains them). */
export const KIND_STYLE: Record<string, { box: string; name: string }> = {
  store: { box: "bg-pastel-sky text-pastel-sky-ink border-pastel-sky-ink/30", name: "Stores data" },
  job: { box: "bg-pastel-mint text-pastel-mint-ink border-pastel-mint-ink/30", name: "Runs jobs" },
  api: { box: "bg-surface text-ink border-accent/50", name: "Serves an API" },
  entry: { box: "bg-pastel-lilac text-pastel-lilac-ink border-pastel-lilac-ink/30", name: "Entry point / UI" },
  external: {
    box: "bg-pastel-butter text-pastel-butter-ink border-pastel-butter-ink/40 border-dashed",
    name: "Outside / host",
  },
  platform: { box: "bg-pastel-pink text-pastel-pink-ink border-pastel-pink-ink/30", name: "Runs the platform" },
  folder: { box: "bg-paper text-ink border-line", name: "Folder" },
  group: { box: "bg-paper text-ink border-line", name: "Group" },
};

const STATUS_DOT = { up: "bg-good", down: "bg-bad", unknown: "bg-muted/60" } as const;

type BoxData = { node: GNode; inside: number; folded: boolean; onFold: (id: string) => void };
type FrameData = BoxData;
type EdgeData = {
  points: { x: number; y: number }[];
  /** Where ELK left room for the label (its centre), so it never sits on a box. */
  at: { x: number; y: number } | null;
  label?: string;
  badge?: string;
  color: string;
  dashed?: boolean;
  /** Where ELK placed the two ends' boxes (top-left corners). */
  from: { x: number; y: number };
  to: { x: number; y: number };
};
const LABEL_H = 20;
const labelWidth = (e: { label?: string; badge?: string }) =>
  Math.min(230, textWidth(e.label ?? "", 10) + (e.badge ? 30 : 14));

const textWidth = (s: string, px: number) => s.length * px * 0.56;

function Box({ data }: NodeProps<Node<BoxData>>) {
  const { node, inside, folded, onFold } = data;
  const style = KIND_STYLE[node.kind] ?? KIND_STYLE["platform"];
  return (
    <div
      className={`relative flex h-full w-full cursor-pointer flex-col justify-center gap-0.5 rounded-xl border px-3 py-1.5 shadow-sm transition hover:shadow-md ${style?.box} ${node.dashed ? "border-dashed" : ""}`}
    >
      <Handle type="target" position={Position.Top} className="!opacity-0" isConnectable={false} />
      <div className="flex items-center gap-1.5">
        {node.tag ? (
          <span className="rounded border border-current/25 px-1 font-mono text-[9px] leading-tight opacity-70">
            {node.tag}
          </span>
        ) : null}
        {node.status ? (
          <span
            title={`Live: ${node.status}`}
            className={`ml-auto size-2.5 rounded-full ${STATUS_DOT[node.status]} ${node.status === "up" ? "animate-pulse" : ""}`}
          />
        ) : null}
      </div>
      <div className="truncate text-[13px] leading-tight font-bold">{node.label}</div>
      {node.sub || folded ? (
        <div className="truncate text-[11px] leading-tight opacity-75">
          {folded ? `${inside} inside · ` : ""}
          {node.sub}
        </div>
      ) : null}
      {folded ? (
        <button
          type="button"
          aria-label={`Open ${node.label}`}
          onClick={(e) => {
            e.stopPropagation();
            onFold(node.id);
          }}
          className="absolute -top-2 -right-2 grid size-5 place-items-center rounded-full bg-accent text-[10px] text-on-accent shadow"
        >
          ＋
        </button>
      ) : null}
      <Handle type="source" position={Position.Bottom} className="!opacity-0" isConnectable={false} />
    </div>
  );
}

function Frame({ data }: NodeProps<Node<FrameData>>) {
  const { node, onFold } = data;
  return (
    <div
      className={`h-full w-full rounded-2xl border-2 ${node.dashed ? "border-dashed border-line bg-paper/40" : "border-line/80 bg-surface/70"}`}
    >
      <Handle type="target" position={Position.Top} className="!opacity-0" isConnectable={false} />
      <div className="flex items-center gap-2 px-3 pt-2">
        {node.tag ? (
          <span className="rounded border border-line px-1 font-mono text-[9px] text-muted uppercase">{node.tag}</span>
        ) : null}
        <span className="truncate text-xs font-extrabold tracking-wide text-ink uppercase">{node.label}</span>
        <button
          type="button"
          aria-label={`Fold ${node.label}`}
          title="Fold into one box"
          onClick={(e) => {
            e.stopPropagation();
            onFold(node.id);
          }}
          className="ml-auto grid size-5 place-items-center rounded-full border border-line bg-surface text-[10px] text-muted hover:text-accent"
        >
          −
        </button>
      </div>
      <Handle type="source" position={Position.Bottom} className="!opacity-0" isConnectable={false} />
    </div>
  );
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.5;

function ElkEdge({
  id,
  source,
  target,
  data,
  markerEnd,
  sourceX,
  sourceY,
  targetX,
  targetY,
}: EdgeProps<Edge<EdgeData>>) {
  // A drag moves the ends away from where ELK placed them; the route moves (or is redrawn) with them.
  const src = useInternalNode(source)?.internals.positionAbsolute;
  const tgt = useInternalNode(target)?.internals.positionAbsolute;
  if (!data || data.points.length < 2) return null;
  const ds = src ? { x: src.x - data.from.x, y: src.y - data.from.y } : { x: 0, y: 0 };
  const dt = tgt ? { x: tgt.x - data.to.x, y: tgt.y - data.to.y } : { x: 0, y: 0 };
  let path: string;
  let mid: { x: number; y: number };
  if (near(ds.x, dt.x) && near(ds.y, dt.y)) {
    // Both ends moved the same way (or not at all): keep ELK's route, shifted.
    const points = data.points.map((p) => ({ x: p.x + ds.x, y: p.y + ds.y }));
    path = points.map((p, i) => `${i ? "L" : "M"} ${p.x} ${p.y}`).join(" ");
    mid = data.at ? { x: data.at.x + ds.x, y: data.at.y + ds.y } : longestMiddle(points);
  } else {
    // The ends moved apart: a fresh stepped line, top to bottom.
    const [d, lx, ly] = getSmoothStepPath({
      sourceX,
      sourceY,
      targetX,
      targetY,
      sourcePosition: Position.Bottom,
      targetPosition: Position.Top,
      borderRadius: 8,
    });
    path = d;
    mid = { x: lx, y: ly };
  }
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        style={{ stroke: data.color, strokeWidth: 1.6, strokeDasharray: data.dashed ? "5 4" : undefined }}
      />
      {data.label || data.badge ? (
        <EdgeLabelRenderer>
          <div
            style={{ transform: `translate(-50%, -50%) translate(${mid.x}px, ${mid.y}px)`, borderColor: data.color }}
            className="nodrag nopan pointer-events-auto absolute flex max-w-[230px] items-center gap-1 rounded-full border bg-surface/95 px-1.5 py-0.5 text-[10px] leading-tight text-ink shadow-sm"
          >
            {data.badge ? (
              <span
                style={{ backgroundColor: data.color }}
                className="grid min-w-5 place-items-center rounded-full px-1 text-[9px] font-bold text-white"
              >
                {data.badge}
              </span>
            ) : null}
            {data.label ? <span className="truncate">{data.label}</span> : null}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}

/** The middle of the longest straight piece, where a label reads best. */
function longestMiddle(points: { x: number; y: number }[]) {
  let best = 0;
  let mid = points[0] ?? { x: 0, y: 0 };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (!a || !b) continue;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > best) {
      best = len;
      mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
  }
  return mid;
}

const nodeTypes = { box: Box, frame: Frame };
const edgeTypes = { elk: ElkEdge };

type Laid = { nodes: Node[]; edges: Edge[] };
/** How the diagram looked before one action, for Undo. */
type Step = { folded: Set<string>; nodes: Node[] };
const UNDO_STEPS = 50;

/** Folds groups, places everything with ELK, and returns React Flow's nodes and edges. */
async function layout(graph: Graph, folded: Set<string>, onFold: (id: string) => void, accent: string): Promise<Laid> {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const hidden = (n: GNode): boolean => {
    for (let p = n.parent; p; p = byId.get(p)?.parent) if (folded.has(p)) return true;
    return false;
  };
  const visible = graph.nodes.filter((n) => !hidden(n) && (!n.parent || byId.has(n.parent)));
  const visibleIds = new Set(visible.map((n) => n.id));
  const children = new Map<string, GNode[]>();
  for (const n of graph.nodes) if (n.parent) children.set(n.parent, [...(children.get(n.parent) ?? []), n]);
  const countInside = (id: string): number =>
    (children.get(id) ?? []).reduce((sum, c) => sum + 1 + countInside(c.id), 0);
  const isFrame = (n: GNode) => !folded.has(n.id) && (children.get(n.id) ?? []).some((c) => visibleIds.has(c.id));
  const shown = (id: string): string | null => {
    for (let n = byId.get(id); n; n = n.parent ? byId.get(n.parent) : undefined) if (visibleIds.has(n.id)) return n.id;
    return null;
  };

  // Edges between what's showing: an end inside a folded group moves to the group.
  const edges: (GEdge & { s: string; t: string })[] = [];
  const seen = new Set<string>();
  for (const e of graph.edges) {
    const s = shown(e.source);
    const t = shown(e.target);
    if (!s || !t || s === t) continue;
    const key = `${s}>${t}>${e.label ?? ""}>${e.badge ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push({ ...e, s, t });
  }

  const ancestors = (id: string) => {
    const out: string[] = [];
    for (let p = byId.get(id)?.parent; p; p = byId.get(p)?.parent) out.push(p);
    return out;
  };
  // An edge belongs to the deepest group holding both its ends.
  const containerOf = (a: string, b: string) => {
    const up = new Set(ancestors(a));
    return ancestors(b).find((p) => up.has(p) && p !== a && p !== b) ?? "root";
  };

  const elkNodes = new Map<string, ElkNode>();
  const root: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      // Top to bottom: easier to follow, reading down the page.
      "elk.direction": graph.direction ?? "DOWN",
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.layered.spacing.nodeNodeBetweenLayers": "70",
      "elk.spacing.nodeNode": "26",
      "elk.spacing.edgeNode": "18",
      "elk.spacing.edgeEdge": "10",
      "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.edgeLabels.placement": "CENTER",
      "elk.spacing.edgeLabel": "4",
      // Unlinked groups are packed side by side (about the frame's shape) instead of in one tall column.
      "elk.aspectRatio": "1.9",
      "elk.separateConnectedComponents": "true",
      "elk.layered.edgeLabels.sideSelection": "ALWAYS_UP",
    },
    children: [],
    edges: [],
  };
  elkNodes.set("root", root);
  for (const n of visible) {
    const frame = isFrame(n);
    const label = n.label;
    const sub = folded.has(n.id) ? `${countInside(n.id)} inside · ${n.sub ?? ""}` : (n.sub ?? "");
    const width = Math.min(300, Math.max(150, textWidth(label, 13) + 40, textWidth(sub, 11) + 30));
    const el: ElkNode = frame
      ? {
          id: n.id,
          children: [],
          edges: [],
          layoutOptions: { "elk.padding": "[top=44,left=18,bottom=18,right=18]" },
          width: Math.max(160, textWidth(label, 12) + 90),
        }
      : { id: n.id, width, height: sub ? 66 : 52 };
    elkNodes.set(n.id, el);
  }
  for (const n of visible) {
    const parent = elkNodes.get(n.parent && visibleIds.has(n.parent) ? n.parent : "root");
    parent?.children?.push(elkNodes.get(n.id) as ElkNode);
  }
  for (const e of edges) {
    const holder = elkNodes.get(containerOf(e.s, e.t)) ?? root;
    const labels =
      e.label || e.badge ? [{ id: `${e.id}-label`, text: e.label ?? "", width: labelWidth(e), height: LABEL_H }] : [];
    (holder.edges ??= []).push({ id: e.id, sources: [e.s], targets: [e.t], labels } as ElkExtendedEdge);
  }

  const done = await elk.layout(root);

  // Absolute positions (ELK's are relative to the parent; edges to the group that holds them).
  const abs = new Map<string, { x: number; y: number }>();
  const walk = (n: ElkNode, ox: number, oy: number) => {
    abs.set(n.id, { x: ox + (n.x ?? 0), y: oy + (n.y ?? 0) });
    for (const c of n.children ?? []) walk(c, ox + (n.x ?? 0), oy + (n.y ?? 0));
  };
  walk(done, 0, 0);

  const rfNodes: Node[] = [];
  const order = (n: ElkNode) => {
    for (const c of n.children ?? []) {
      const g = byId.get(c.id);
      if (!g) continue;
      const frame = isFrame(g);
      const parentId = g.parent && visibleIds.has(g.parent) ? g.parent : undefined;
      rfNodes.push({
        id: c.id,
        type: frame ? "frame" : "box",
        position: { x: c.x ?? 0, y: c.y ?? 0 },
        ...(parentId ? { parentId } : {}),
        data: { node: g, inside: countInside(g.id), folded: folded.has(g.id), onFold } satisfies BoxData,
        // Known sizes up front: React Flow fits the view and draws the minimap without waiting to measure.
        width: c.width,
        height: c.height,
        draggable: true,
        selectable: true,
        // A group carries its boxes; a box dragged towards the edge makes its group grow to keep holding it.
        ...(parentId ? { expandParent: true } : {}),
        zIndex: frame ? 0 : 2,
      });
      order(c);
    }
  };
  order(done);

  const rfEdges: Edge[] = [];
  const collect = (n: ElkNode) => {
    const origin = abs.get(n.id) ?? { x: 0, y: 0 };
    for (const e of (n.edges ?? []) as ElkExtendedEdge[]) {
      const g = edges.find((x) => x.id === e.id);
      const sec = e.sections?.[0];
      const lab = e.labels?.[0];
      if (!g || !sec) continue;
      const points = [sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint].map((p) => ({
        x: p.x + origin.x,
        y: p.y + origin.y,
      }));
      const color = g.color ?? accent;
      rfEdges.push({
        id: g.id,
        source: g.s,
        target: g.t,
        type: "elk",
        zIndex: 1,
        markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
        data: {
          points,
          at:
            lab?.x !== undefined && lab.y !== undefined
              ? { x: origin.x + lab.x + (lab.width ?? 0) / 2, y: origin.y + lab.y + (lab.height ?? 0) / 2 }
              : null,
          label: g.label,
          badge: g.badge,
          color,
          dashed: g.dashed,
          from: abs.get(g.s) ?? { x: 0, y: 0 },
          to: abs.get(g.t) ?? { x: 0, y: 0 },
        } satisfies EdgeData,
      });
    }
    for (const c of n.children ?? []) collect(c);
  };
  collect(done);
  return { nodes: rfNodes, edges: rfEdges };
}

function Canvas({ graph, onSelect }: { graph: Graph; onSelect: (d: Details) => void }) {
  const [folded, setFolded] = useState<Set<string>>(
    () => new Set(graph.nodes.filter((n) => n.folded).map((n) => n.id))
  );
  const [laid, setLaid] = useState<Laid | null>(null);
  const [nodes, setNodes] = useState<Node[]>([]);
  const onNodesChange = useCallback((changes: NodeChange[]) => setNodes((now) => applyNodeChanges(changes, now)), []);

  // Undo: each action saves how the diagram looked just before it (which groups were folded, where every box was).
  const [history, setHistory] = useState<Step[]>([]);
  const now = useRef<Step>({ folded, nodes });
  useEffect(() => {
    now.current = { folded, nodes };
  }, [folded, nodes]);
  /** Boxes to put back once the layout for an undone fold is ready. */
  const restore = useRef<Node[] | null>(null);
  const remember = useCallback(() => setHistory((h) => [...h.slice(1 - UNDO_STEPS), now.current]), []);
  const undo = useCallback(() => {
    const last = history.at(-1);
    if (!last) return;
    setHistory(history.slice(0, -1));
    if (last.folded === now.current.folded) setNodes(last.nodes);
    else {
      restore.current = last.nodes; // the boxes come back once the unfolded (or folded) layout is ready
      setFolded(last.folded);
    }
  }, [history]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable='true']")) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo]);
  const [error, setError] = useState<string | null>(null);
  const flow = useReactFlow();
  const byId = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);

  useEffect(() => {
    let live = true;
    const toggle = (id: string) => {
      remember();
      setFolded((now) => {
        const next = new Set(now);
        if (!next.delete(id)) next.add(id);
        return next;
      });
    };
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--color-muted").trim() || "#6c6889";
    layout(graph, folded, toggle, accent)
      .then((r) => {
        if (!live) return;
        setLaid(r);
        setNodes(restore.current ?? r.nodes);
        restore.current = null;
        setError(null);
      })
      .catch((e: unknown) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [graph, folded, flow, remember]);

  // Fit once React Flow has measured the boxes (fitting earlier leaves the drawing small and off centre).
  const measured = useNodesInitialized();
  useEffect(() => {
    if (measured && laid) void flow.fitView({ padding: 0.06, duration: 250 });
  }, [measured, laid, flow]);

  if (error) return <p className="p-6 text-sm text-bad">The diagram couldn’t be laid out: {error}</p>;
  if (!laid) return <p className="p-6 text-sm text-muted">Placing the boxes…</p>;
  return (
    <ReactFlow
      nodes={nodes}
      onNodesChange={onNodesChange}
      edges={laid.edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      fitView
      minZoom={0.1}
      maxZoom={2.5}
      nodesConnectable={false}
      nodesDraggable
      onNodeDragStart={remember}
      proOptions={{ hideAttribution: true }}
      onNodeClick={(_, n) => {
        const g = byId.get(n.id);
        if (g) onSelect(g.details);
      }}
      onEdgeClick={(_, e) => {
        const g = graph.edges.find((x) => x.id === e.id);
        if (!g) return;
        onSelect({
          title: g.badge ? `${g.badge} · ${g.label ?? ""}` : (g.label ?? "Connection"),
          kind: "Connection",
          sources: ["written"],
          description: `${byId.get(g.source)?.label ?? g.source} → ${byId.get(g.target)?.label ?? g.target}`,
          facts: [],
          paths: [],
        });
      }}
    >
      <Controls showInteractive={false} position="bottom-left" />
      <div className="absolute top-3 left-3 z-10 flex gap-2">
        <button
          type="button"
          title="Take back the last move, fold or tidy-up (⌘Z or Ctrl+Z)"
          disabled={!history.length}
          onClick={undo}
          className="rounded-full border border-line bg-surface px-3 py-1 text-xs font-semibold shadow-sm hover:text-accent disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-current"
        >
          ↶ Undo
        </button>
        <button
          type="button"
          title="Put every box back where the layout placed it"
          onClick={() => {
            remember();
            setNodes(laid.nodes);
            void flow.fitView({ padding: 0.06, duration: 250 });
          }}
          className="rounded-full border border-line bg-surface px-3 py-1 text-xs font-semibold shadow-sm hover:text-accent"
        >
          ↺ Tidy up
        </button>
      </div>
      <MiniMap
        pannable
        zoomable
        position="bottom-right"
        nodeColor={(n) => (n.type === "frame" ? "transparent" : "#a493ff")}
        nodeStrokeColor="#7357f6"
        className="!rounded-xl !border !border-line"
      />
    </ReactFlow>
  );
}

export function Diagram({ graph, onSelect }: { graph: Graph; onSelect: (d: Details) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  return (
    <div
      ref={box}
      className={`relative overflow-hidden rounded-3xl border border-line/70 bg-surface shadow-soft ${full ? "h-dvh" : "h-[calc(100dvh-7rem)] min-h-[560px]"}`}
    >
      <button
        type="button"
        onClick={() => (full ? void document.exitFullscreen() : void box.current?.requestFullscreen())}
        className="absolute top-3 right-3 z-10 rounded-full border border-line bg-surface px-3 py-1 text-xs font-semibold shadow-sm hover:text-accent"
      >
        {full ? "Exit full screen" : "⛶ Full screen"}
      </button>
      <ReactFlowProvider>
        <Canvas key={graph.nodes.map((n) => n.id).join("|")} graph={graph} onSelect={onSelect} />
      </ReactFlowProvider>
    </div>
  );
}
