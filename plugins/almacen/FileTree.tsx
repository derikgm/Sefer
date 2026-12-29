import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { useI18n } from "@sefer/plugin-sdk";
import type { AlmacenEntry } from "./ipc";
import {
  buildTree,
  displayName,
  isSameOrDescendant,
  parentPath,
  type TreeNode,
} from "./fileTree";

export type InlineRequest =
  | { mode: "rename"; target: AlmacenEntry }
  | { mode: "create"; parent: string; type: "markdown" | "canvas" | "folder" };

interface FileTreeProps {
  entries: AlmacenEntry[];
  activePath: string | null;
  expanded: Set<string>;
  inline: InlineRequest | null;
  onSubmitInline: (request: InlineRequest, value: string) => Promise<boolean>;
  onCancelInline: () => void;
  onToggleFolder: (path: string) => void;
  onOpen: (entry: AlmacenEntry) => void;
  onEntryContextMenu: (event: MouseEvent, entry: AlmacenEntry) => void;
  onRootContextMenu: (event: MouseEvent) => void;
  onMove: (fromPath: string, targetFolder: string) => void | Promise<void>;
}

/** Valor inicial al renombrar: oculta .md/.canvas como hace Obsidian. */
export function renameInitial(entry: AlmacenEntry): string {
  return displayName(entry);
}

export function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? "rotate-90" : ""}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 6l6 6-6 6" />
    </svg>
  );
}

export function FolderIcon({ open }: { open?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4 shrink-0 text-accent-500/80"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      aria-hidden="true"
    >
      {open ? (
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v1H3V7zm0 3h18l-2 8a2 2 0 01-2 1.5H5A2 2 0 013 17.5V10z"
        />
      ) : (
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"
        />
      )}
    </svg>
  );
}

export function NoteIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4 shrink-0 text-dim"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M7 3h7l4 4v14H7V3zm7 0v5h4M9.5 12h5M9.5 15.5h5M9.5 8.5h2"
      />
    </svg>
  );
}

export function CanvasIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4 shrink-0 text-accent-500/80"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      aria-hidden="true"
    >
      <rect x="3" y="4" width="7" height="6" rx="1.2" />
      <rect x="14" y="14" width="7" height="6" rx="1.2" />
      <path strokeLinecap="round" d="M10 7h2.5a1.5 1.5 0 011.5 1.5V14" />
    </svg>
  );
}

export function OtherFileIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4 shrink-0 text-mute"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M7 3h7l4 4v14H7V3zm7 0v5h4"
      />
    </svg>
  );
}

function KindIcon({ node }: { node: TreeNode }) {
  if (node.kind === "markdown") return <NoteIcon />;
  if (node.kind === "canvas") return <CanvasIcon />;
  return <OtherFileIcon />;
}

function InlineInput({
  initial,
  placeholder,
  depth,
  icon,
  onSubmit,
  onCancel,
}: {
  initial: string;
  placeholder: string;
  depth: number;
  icon: ReactNode;
  onSubmit: (value: string) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const doneRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const finish = async (commit: boolean) => {
    if (doneRef.current) return;
    doneRef.current = true;
    const trimmed = value.trim();
    if (!commit || !trimmed) {
      onCancel();
      return;
    }
    const ok = await onSubmit(trimmed);
    if (!ok) {
      doneRef.current = false;
      inputRef.current?.focus();
    }
  };

  return (
    <div
      className="flex items-center gap-1.5 py-0.5 pr-1"
      style={{ paddingLeft: `${8 + depth * 12}px` }}
    >
      <span className="w-3.5 shrink-0" />
      {icon}
      <input
        ref={inputRef}
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => void finish(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void finish(true);
          } else if (e.key === "Escape") {
            e.preventDefault();
            void finish(false);
          }
        }}
        onContextMenu={(e) => e.stopPropagation()}
        className="min-w-0 flex-1 rounded-md border border-accent-500/50 bg-elevated px-1.5 py-0.5 text-xs text-ink outline-none focus:border-accent-500"
      />
    </div>
  );
}

function iconForInline(request: InlineRequest): ReactNode {
  if (request.mode === "rename") {
    if (request.target.kind === "folder") return <FolderIcon />;
    if (request.target.kind === "canvas") return <CanvasIcon />;
    if (request.target.kind === "markdown") return <NoteIcon />;
    return <OtherFileIcon />;
  }
  if (request.type === "folder") return <FolderIcon />;
  if (request.type === "canvas") return <CanvasIcon />;
  return <NoteIcon />;
}

export default function FileTree({
  entries,
  activePath,
  expanded,
  inline,
  onSubmitInline,
  onCancelInline,
  onToggleFolder,
  onOpen,
  onEntryContextMenu,
  onRootContextMenu,
  onMove,
}: FileTreeProps) {
  const { t } = useI18n();
  const roots = useMemo(() => buildTree(entries), [entries]);
  const [draggingPath, setDraggingPath] = useState<string | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);

  const endDrag = () => {
    setDraggingPath(null);
    setDragOverFolder(null);
  };

  const canDropInto = (targetFolder: string): boolean => {
    if (!draggingPath) return false;
    if (targetFolder && isSameOrDescendant(targetFolder, draggingPath)) {
      return false;
    }
    if (parentPath(draggingPath) === targetFolder) return false;
    return true;
  };

  const dragOverTarget = (event: DragEvent, targetFolder: string) => {
    if (!canDropInto(targetFolder)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    if (dragOverFolder !== targetFolder) setDragOverFolder(targetFolder);
  };

  const dropOnTarget = (event: DragEvent, targetFolder: string) => {
    event.preventDefault();
    event.stopPropagation();
    const from = draggingPath ?? event.dataTransfer.getData("text/almacen");
    endDrag();
    if (!from || parentPath(from) === targetFolder) return;
    if (targetFolder && isSameOrDescendant(targetFolder, from)) return;
    void onMove(from, targetFolder);
  };

  const renderInline = (request: InlineRequest, depth: number) => {
    if (request.mode === "rename") {
      return (
        <InlineInput
          key={`rename:${request.target.relativePath}`}
          initial={renameInitial(request.target)}
          placeholder={request.target.name}
          depth={depth}
          icon={iconForInline(request)}
          onSubmit={(value) => onSubmitInline(request, value)}
          onCancel={onCancelInline}
        />
      );
    }
    const placeholder =
      request.type === "folder"
        ? t("almacen.folderNamePrompt")
        : request.type === "canvas"
          ? t("almacen.canvasNamePrompt")
          : t("almacen.noteNamePrompt");
    return (
      <InlineInput
        key={`create:${request.type}:${request.parent}`}
        initial=""
        placeholder={placeholder}
        depth={depth}
        icon={iconForInline(request)}
        onSubmit={(value) => onSubmitInline(request, value)}
        onCancel={onCancelInline}
      />
    );
  };

  const renderNodes = (nodes: TreeNode[], depth: number): ReactNode =>
    nodes.map((node) => {
      const isFolder = node.kind === "folder";
      const isExpanded = isFolder && expanded.has(node.relativePath);
      const isActive = activePath === node.relativePath;
      const renaming =
        inline?.mode === "rename" &&
        inline.target.relativePath === node.relativePath;
      const creatingInside =
        isFolder &&
        inline?.mode === "create" &&
        inline.parent === node.relativePath;
      const isDragOver = dragOverFolder === node.relativePath;
      const dropFolder = isFolder ? node.relativePath : parentPath(node.relativePath);
      const canHighlight = draggingPath !== null && canDropInto(dropFolder);
      const entry: AlmacenEntry = {
        name: node.name,
        relativePath: node.relativePath,
        kind: node.kind,
      };

      if (renaming && inline?.mode === "rename") {
        return (
          <div key={node.relativePath}>
            {renderInline(inline, depth)}
            {isFolder && isExpanded && renderNodes(node.children, depth + 1)}
          </div>
        );
      }

      return (
        <div key={node.relativePath}>
          <button
            type="button"
            draggable
            onClick={() => {
              if (isFolder) {
                onToggleFolder(node.relativePath);
              } else {
                onOpen(entry);
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onEntryContextMenu(e, entry);
            }}
            onDragStart={(e) => {
              e.stopPropagation();
              e.dataTransfer.setData("text/almacen", node.relativePath);
              e.dataTransfer.effectAllowed = "move";
              setDraggingPath(node.relativePath);
            }}
            onDragEnd={endDrag}
            onDragOver={(e) => dragOverTarget(e, dropFolder)}
            onDragLeave={(e) => {
              if (isDragOver) {
                e.stopPropagation();
                setDragOverFolder((prev) =>
                  prev === node.relativePath ? null : prev,
                );
              }
            }}
            onDrop={(e) => dropOnTarget(e, dropFolder)}
            className={`flex w-full items-center gap-1.5 rounded-md py-1 pr-1.5 text-left text-[13px] transition-colors ${
              isActive
                ? "bg-accent-500/15 font-medium text-accent-700 dark:text-accent-300"
                : "text-dim hover:bg-hover hover:text-ink"
            } ${isDragOver || (canHighlight && isDragOver) ? "ring-1 ring-inset ring-accent-500/60 bg-accent-500/10" : ""}`}
            style={{ paddingLeft: `${8 + depth * 12}px` }}
            title={node.relativePath}
          >
            {isFolder ? (
              <ChevronIcon open={isExpanded} />
            ) : (
              <span className="w-3.5 shrink-0" />
            )}
            {isFolder ? <FolderIcon open={isExpanded} /> : <KindIcon node={node} />}
            <span className="min-w-0 flex-1 truncate">
              {displayName(node)}
            </span>
          </button>
          {isFolder && isExpanded && (
            <>
              {creatingInside && renderInline(inline, depth + 1)}
              {renderNodes(node.children, depth + 1)}
            </>
          )}
        </div>
      );
    });

  const rootCreating = inline?.mode === "create" && inline.parent === "";
  const rootDragOver = dragOverFolder === "" && draggingPath !== null;

  return (
    <div
      className="min-h-full px-1.5 pb-3"
      onContextMenu={(e) => {
        e.preventDefault();
        onRootContextMenu(e);
      }}
      onDragOver={(e) => {
        if (e.target !== e.currentTarget) return;
        dragOverTarget(e, "");
      }}
      onDrop={(e) => {
        if (e.target !== e.currentTarget) return;
        dropOnTarget(e, "");
      }}
    >
      {rootCreating && inline.mode === "create" && renderInline(inline, 0)}
      {roots.length === 0 && !rootCreating ? (
        <p className="px-2 py-3 text-xs leading-relaxed text-mute">
          {t("almacen.emptyVaultHint")}
        </p>
      ) : (
        <div
          className={`min-h-[60px] rounded-md ${
            rootDragOver ? "bg-accent-500/5 ring-1 ring-inset ring-accent-500/30" : ""
          }`}
        >
          {renderNodes(roots, 0)}
        </div>
      )}
    </div>
  );
}
