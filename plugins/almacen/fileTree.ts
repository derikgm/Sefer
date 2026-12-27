import type { AlmacenEntry, AlmacenEntryKind } from "./ipc";

export interface TreeNode {
  name: string;
  relativePath: string;
  kind: AlmacenEntryKind;
  children: TreeNode[];
}

export function parentPath(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

export function baseName(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? path : path.slice(i + 1);
}

export function joinRelative(parent: string, name: string): string {
  return parent ? `${parent}/${name}` : name;
}

export function replacePrefix(path: string, from: string, to: string): string {
  if (path === from) return to;
  if (path.startsWith(`${from}/`)) {
    const rest = path.slice(from.length);
    return to ? `${to}${rest}` : rest.replace(/^\//, "");
  }
  return path;
}

export function isSameOrDescendant(path: string, ancestor: string): boolean {
  return path === ancestor || path.startsWith(`${ancestor}/`);
}

/** Nombres mostrados en el explorador (como Obsidian: sin .md ni .canvas). */
export function displayName(entry: Pick<AlmacenEntry, "name" | "kind">): string {
  if (entry.kind === "markdown" && /\.md$/i.test(entry.name)) {
    return entry.name.replace(/\.md$/i, "");
  }
  if (entry.kind === "canvas" && /\.canvas$/i.test(entry.name)) {
    return entry.name.replace(/\.canvas$/i, "");
  }
  return entry.name;
}

const collator = new Intl.Collator("es", { sensitivity: "base", numeric: true });

function sortNodes(nodes: TreeNode[]): void {
  nodes.sort((a, b) => {
    const aFolder = a.kind === "folder";
    const bFolder = b.kind === "folder";
    if (aFolder !== bFolder) return aFolder ? -1 : 1;
    return collator.compare(a.name, b.name);
  });
  for (const node of nodes) {
    if (node.children.length > 0) sortNodes(node.children);
  }
}

/** Construye el árbol de carpetas/archivos a partir del listado plano. */
export function buildTree(entries: AlmacenEntry[]): TreeNode[] {
  const roots: TreeNode[] = [];
  const folders = new Map<string, TreeNode>();

  const childrenOf = (parent: string): TreeNode[] =>
    parent ? ensureFolder(parent).children : roots;

  function ensureFolder(path: string): TreeNode {
    const existing = folders.get(path);
    if (existing) return existing;
    const node: TreeNode = {
      name: baseName(path),
      relativePath: path,
      kind: "folder",
      children: [],
    };
    folders.set(path, node);
    childrenOf(parentPath(path)).push(node);
    return node;
  }

  for (const entry of entries) {
    if (entry.kind === "folder") {
      ensureFolder(entry.relativePath);
    } else {
      const siblings = childrenOf(parentPath(entry.relativePath));
      if (!siblings.some((s) => s.relativePath === entry.relativePath)) {
        siblings.push({ ...entry, children: [] });
      }
    }
  }
  sortNodes(roots);
  return roots;
}
