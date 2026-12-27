import { vaultFs, type VaultFsEntry } from "@sefer/plugin-sdk";

export type AlmacenEntryKind = VaultFsEntry["kind"];

export interface AlmacenEntry extends VaultFsEntry {
  kind: AlmacenEntryKind;
}

export interface AlmacenListing {
  entries: AlmacenEntry[];
}

/**
 * Adaptador sobre la API interna `vault_fs_*` del núcleo de Sefer.
 * El plugin no necesita ningún crate Rust ni comandos `plugin:…` propios.
 */
export const almacenIpc = {
  list(vaultPath: string): Promise<AlmacenListing> {
    return vaultFs.list(vaultPath);
  },
  readMarkdown(vaultPath: string, relativePath: string): Promise<string> {
    return vaultFs.readMarkdown(vaultPath, relativePath);
  },
  saveMarkdown(
    vaultPath: string,
    relativePath: string,
    content: string,
  ): Promise<void> {
    return vaultFs.saveMarkdown(vaultPath, relativePath, content);
  },
  readCanvas(vaultPath: string, relativePath: string): Promise<CanvasDocument> {
    return vaultFs.readCanvas(vaultPath, relativePath) as Promise<CanvasDocument>;
  },
  saveCanvas(
    vaultPath: string,
    relativePath: string,
    canvas: CanvasDocument,
  ): Promise<void> {
    return vaultFs.saveCanvas(vaultPath, relativePath, canvas);
  },
  createFolder(vaultPath: string, relativePath: string): Promise<void> {
    return vaultFs.createFolder(vaultPath, relativePath);
  },
  renameEntry(
    vaultPath: string,
    fromRelative: string,
    toRelative: string,
  ): Promise<void> {
    return vaultFs.renameEntry(vaultPath, fromRelative, toRelative);
  },
  deleteEntry(vaultPath: string, relativePath: string): Promise<void> {
    return vaultFs.deleteEntry(vaultPath, relativePath);
  },
};

// ── Tipos compatibles con Obsidian Canvas ────────────────────────────────

export interface CanvasTextNode {
  id: string;
  type: "text";
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
}

export interface CanvasGenericNode {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  [key: string]: unknown;
}

export type CanvasNode = CanvasTextNode | CanvasGenericNode;

export interface CanvasEdge {
  id: string;
  fromNode: string;
  fromSide?: "top" | "right" | "bottom" | "left";
  toNode: string;
  toSide?: "top" | "right" | "bottom" | "left";
  fromEnd?: "none" | "arrow";
  toEnd?: "none" | "arrow";
  color?: string;
  label?: string;
}

export interface CanvasDocument {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  [key: string]: unknown;
}

export const EMPTY_CANVAS: CanvasDocument = { nodes: [], edges: [] };
