import { describe, expect, it } from "vitest";
import {
  EditorHistory,
  transformCodeBlock,
  transformDivider,
  transformLines,
  transformLink,
  wrapSelection,
} from "./editorFormat";

describe("editorFormat transforms", () => {
  it("envuelve selección con negrita", () => {
    const r = wrapSelection("**", "**", "negrita")("hola mundo", 5, 10);
    expect(r.value).toBe("hola **mundo**");
    expect(r.value.slice(r.start, r.end)).toBe("mundo");
  });

  it("inserta placeholder cuando no hay selección", () => {
    const r = wrapSelection("*", "*", "cursiva")("hola", 4, 4);
    expect(r.value).toBe("hola*cursiva*");
    expect(r.value.slice(r.start, r.end)).toBe("cursiva");
  });

  it("crea bloque de código", () => {
    const r = transformCodeBlock()("antes\ndespues", 6, 13);
    expect(r.value).toContain("```\ndespues\n```");
  });

  it("crea enlace con url seleccionable", () => {
    const r = transformLink("texto")("ver esto", 4, 8);
    expect(r.value).toBe("ver [esto](https://)");
    expect(r.value.slice(r.start, r.end)).toBe("https://");
  });

  it("inserta divisor en línea nueva", () => {
    const r = transformDivider()("titulo", 6, 6);
    expect(r.value).toBe("titulo\n\n---\n\n");
  });

  it("convierte línea a encabezado y puede quitarlo", () => {
    const a = transformLines("heading", 2)("Titulo", 0, 0);
    expect(a.value).toBe("## Titulo");
    const b = transformLines("heading", 2)(a.value, 0, 0);
    expect(b.value).toBe("Titulo");
  });

  it("convierte selección multilinea en lista de tareas", () => {
    const src = "uno\ndos\n\n";
    const r = transformLines("task")(src, 0, 7);
    expect(r.value).toBe("- [ ] uno\n- [ ] dos\n\n");
  });
});

describe("EditorHistory", () => {
  it("agrupa cambios cercanos del mismo tipo", () => {
    const h = new EditorHistory({ mergeWindowMs: 700 });
    const a = { body: "a", title: "n.md", tags: [] };
    const b = { body: "ab", title: "n.md", tags: [] };
    const c = { body: "abc", title: "n.md", tags: [] };
    expect(h.push(a, "body", 100)).toBe(true);
    expect(h.push(b, "body", 200)).toBe(false);
    expect(h.push(c, "body", 2000)).toBe(true);
    expect(h.past).toHaveLength(2);
  });

  it("deshace y rehace snapshots", () => {
    const h = new EditorHistory();
    const s1 = { body: "uno", title: "a.md", tags: ["x"] };
    const s2 = { body: "dos", title: "a.md", tags: ["x", "y"] };
    h.push(s1, "body", 1);
    const undone = h.undo(s2);
    expect(undone).toEqual(s1);
    expect(h.canRedo()).toBe(true);
    const redone = h.redo(s1);
    expect(redone?.body).toBe("dos");
    expect(redone?.tags).toEqual(["x", "y"]);
  });

  it("clona tags para evitar aliasing", () => {
    const h = new EditorHistory();
    const s1 = { body: "", title: "a.md", tags: ["x"] };
    h.push(s1, "tags", 1);
    s1.tags.push("mutado");
    const undone = h.undo({ body: "", title: "a.md", tags: [] });
    expect(undone?.tags).toEqual(["x"]);
  });
});
