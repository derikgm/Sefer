import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  addEdge,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
  type OnConnect,
} from "@xyflow/react";
import { useI18n } from "@sefer/plugin-sdk";
import "@xyflow/react/dist/style.css";
import type {
  CanvasDocument,
  CanvasEdge,
  CanvasNode,
} from "./ipc";

type AlmacenSide = "top" | "right" | "bottom" | "left";
type AlmacenNodeData = {
  text: string;
  raw?: CanvasGenericLike;
};
type CanvasGenericLike = Record<string, unknown> & {
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

type AlmacenNode = Node<AlmacenNodeData, "text">;
type AlmacenEdgeData = {
  raw?: CanvasEdge;
};

const SIDES: AlmacenSide[] = ["top", "right", "bottom", "left"];
const POSITION: Record<AlmacenSide, Position> = {
  top: Position.Top,
  right: Position.Right,
  bottom: Position.Bottom,
  left: Position.Left,
};

function handleId(side: AlmacenSide, role: "source" | "target"): string {
  return role === "source" ? `s-${side}` : `t-${side}`;
}

function splitHandleId(
  id: string | null | undefined,
  fallback: AlmacenSide,
): AlmacenSide {
  if (!id) return fallback;
  const raw = id.replace(/^[st]-/, "");
  return (SIDES as string[]).includes(raw) ? (raw as AlmacenSide) : fallback;
}

function AlmacenTextNode({ id, data, selected }: NodeProps<AlmacenNode>) {
  const { t } = useI18n();
  const { updateNodeData } = useReactFlow();
  return (
    <div
      className={`w-full h-full rounded-xl border-2 bg-surface shadow-sm transition-colors ${
        selected
          ? "border-accent-500 dark:border-accent-400 shadow-md"
          : "border-line"
      }`}
    >
      {SIDES.map((side) => (
        <Handle
          key={`t-${side}`}
          id={handleId(side, "target")}
          type="target"
          position={POSITION[side]}
          className="!w-2.5 !h-2.5 !bg-accent-500 !border-0"
        />
      ))}
      {SIDES.map((side) => (
        <Handle
          key={`s-${side}`}
          id={handleId(side, "source")}
          type="source"
          position={POSITION[side]}
          className="!w-2.5 !h-2.5 !bg-accent-500 !border-0"
        />
      ))}
      {data.raw ? (
        <div className="w-full h-full p-3 text-xs text-dim whitespace-pre-wrap overflow-hidden">
          {data.text}
        </div>
      ) : (
        <textarea
          value={data.text}
          onChange={(e) => updateNodeData(id, { text: e.target.value })}
          placeholder={t("almacen.editorPlaceholder")}
          aria-label={t("almacen.canvasNodeTextAria")}
          className="nodrag nowheel w-full h-full resize-none bg-transparent rounded-xl p-3 text-sm leading-relaxed text-ink placeholder:text-mute focus:outline-none"
        />
      )}
    </div>
  );
}

const nodeTypes = { text: AlmacenTextNode };

function toFlow(doc: CanvasDocument): {
  nodes: AlmacenNode[];
  edges: Edge<AlmacenEdgeData>[];
} {
  const nodes: AlmacenNode[] = (doc.nodes ?? []).map((node) => {
    const width = typeof node.width === "number" ? node.width : 260;
    const height = typeof node.height === "number" ? node.height : 130;
    if (node.type === "text") {
      const textNode = node as Extract<CanvasNode, { type: "text" }>;
      return {
        id: node.id,
        type: "text",
        position: { x: node.x ?? 0, y: node.y ?? 0 },
        width,
        height,
        style: { width, height },
        data: { text: textNode.text ?? "" },
      };
    }
    const raw = node as CanvasGenericLike;
    const label =
      typeof raw.label === "string"
        ? raw.label
        : raw.type === "file" && typeof raw.file === "string"
          ? `📄 ${raw.file}`
          : `[${raw.type}]`;
    return {
      id: node.id,
      type: "text",
      position: { x: node.x ?? 0, y: node.y ?? 0 },
      width,
      height,
      style: { width, height },
      data: { text: label, raw },
      deletable: false,
    };
  });

  const edges: Edge<AlmacenEdgeData>[] = (doc.edges ?? []).map((edge) => ({
    id: edge.id,
    source: edge.fromNode,
    target: edge.toNode,
    sourceHandle: handleId(edge.fromSide ?? "right", "source"),
    targetHandle: handleId(edge.toSide ?? "left", "target"),
    label: edge.label,
    markerEnd: MarkerType.ArrowClosed,
    data: { raw: edge },
  }));

  return { nodes, edges };
}

function nodeSize(node: AlmacenNode): { width: number; height: number } {
  const styleWidth =
    typeof node.style?.width === "number" ? node.style.width : undefined;
  const styleHeight =
    typeof node.style?.height === "number" ? node.style.height : undefined;
  return {
    width: node.measured?.width ?? node.width ?? styleWidth ?? 260,
    height: node.measured?.height ?? node.height ?? styleHeight ?? 130,
  };
}

function fromFlow(nodes: AlmacenNode[], edges: Edge<AlmacenEdgeData>[]): CanvasDocument {
  const docNodes: CanvasNode[] = nodes.map((node) => {
    const { width, height } = nodeSize(node);
    const base = {
      x: Math.round(node.position.x),
      y: Math.round(node.position.y),
      width: Math.round(width),
      height: Math.round(height),
    };
    if (node.data.raw) {
      return {
        ...node.data.raw,
        ...base,
        id: node.id,
      } as CanvasNode;
    }
    return {
      id: node.id,
      type: "text",
      text: node.data.text ?? "",
      ...base,
    };
  });

  const docEdges: CanvasEdge[] = edges.map((edge) => {
    const raw = edge.data?.raw;
    const label =
      typeof edge.label === "string" && edge.label.length > 0
        ? edge.label
        : undefined;
    return {
      ...(raw ?? {}),
      id: edge.id,
      fromNode: edge.source,
      toNode: edge.target,
      fromSide: splitHandleId(edge.sourceHandle, raw?.fromSide ?? "right"),
      toSide: splitHandleId(edge.targetHandle, raw?.toSide ?? "left"),
      fromEnd: raw?.fromEnd ?? "none",
      toEnd: raw?.toEnd ?? "arrow",
      ...(label ? { label } : {}),
    };
  });

  return { nodes: docNodes, edges: docEdges };
}

interface CanvasInnerProps {
  document: CanvasDocument;
  onChange: (doc: CanvasDocument) => void;
  showMinimap: boolean;
}

function CanvasInner({ document, onChange, showMinimap }: CanvasInnerProps) {
  const initial = useMemo(() => toFlow(document), [document]);
  const [nodes, setNodes, onNodesChange] = useNodesState<AlmacenNode>(
    initial.nodes,
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge<AlmacenEdgeData>>(
    initial.edges,
  );
  const wrapperRef = useRef<HTMLDivElement>(null);
  const skipFirst = useRef(true);
  const { fitView, screenToFlowPosition } = useReactFlow();

  useEffect(() => {
    if (skipFirst.current) {
      skipFirst.current = false;
      return;
    }
    onChange(fromFlow(nodes, edges));
    // Solo debe dispararse cuando cambian nodos o aristas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, edges]);

  const onConnect: OnConnect = useCallback(
    (connection: Connection) => {
      setEdges((eds) =>
        addEdge(
          {
            ...connection,
            id: `edge-${crypto.randomUUID()}`,
            markerEnd: MarkerType.ArrowClosed,
          },
          eds,
        ),
      );
    },
    [setEdges],
  );

  const addTextNode = () => {
    const rect = wrapperRef.current?.getBoundingClientRect();
    const center = rect
      ? screenToFlowPosition({
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        })
      : { x: 0, y: 0 };
    const jitter = () => Math.round((Math.random() - 0.5) * 80);
    const width = 260;
    const height = 130;
    const newNode: AlmacenNode = {
      id: `node-${crypto.randomUUID()}`,
      type: "text",
      position: {
        x: Math.round(center.x - width / 2 + jitter()),
        y: Math.round(center.y - height / 2 + jitter()),
      },
      width,
      height,
      style: { width, height },
      data: { text: "" },
      selected: true,
    };
    setNodes((nds) => [
      ...nds.map((n) => ({ ...n, selected: false })),
      newNode,
    ]);
  };

  return (
    <div ref={wrapperRef} className="relative flex-1 min-h-0">
      <div className="absolute top-3 left-3 z-10 flex items-center gap-2">
        <button
          type="button"
          onClick={addTextNode}
          className="px-3 py-1.5 rounded-lg text-xs font-medium bg-accent-500/15 text-accent-600 dark:text-accent-400 hover:bg-accent-500/25 border border-accent-500/30 transition-colors"
        >
          + Nota
        </button>
        <button
          type="button"
          onClick={() => void fitView({ padding: 0.2, duration: 250 })}
          className="px-3 py-1.5 rounded-lg text-xs font-medium bg-surface text-dim hover:text-ink hover:bg-hover border border-line transition-colors"
        >
          Ajustar vista
        </button>
        <span className="hidden sm:inline text-[11px] text-mute px-2 py-1 rounded-lg bg-surface/80 border border-line">
          Arrastra entre los puntos para conectar · Supr borra lo seleccionado
        </span>
      </div>

      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        defaultEdgeOptions={{ markerEnd: MarkerType.ArrowClosed }}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        minZoom={0.2}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
        className="bg-base"
      >
        <Background gap={20} size={1} color="currentColor" className="text-line" />
        <Controls showInteractive={false} />
        {showMinimap && (
          <MiniMap
            pannable
            zoomable
            nodeColor={() => "#f59e0b"}
            maskColor="rgba(0,0,0,0.08)"
            className="!bg-surface !border !border-line !rounded-lg"
          />
        )}
      </ReactFlow>
    </div>
  );
}

interface CanvasBoardProps {
  document: CanvasDocument;
  onChange: (doc: CanvasDocument) => void;
  showMinimap?: boolean;
}

/** Lienzo infinito basado en React Flow, con E/S en formato Obsidian Canvas. */
export default function CanvasBoard({
  document,
  onChange,
  showMinimap = true,
}: CanvasBoardProps) {
  return (
    <ReactFlowProvider>
      <CanvasInner
        document={document}
        onChange={onChange}
        showMinimap={showMinimap}
      />
    </ReactFlowProvider>
  );
}
