import { describe, expect, it } from "vitest";
import {
  EditorHistory,
  findMatches,
  replaceAllMatches,
  replaceMatchAt,
  wrapMatchIndex,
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

describe("búsqueda y reemplazo", () => {
  it("findMatches encuentra sin distinguir mayúsculas y sin solaparse", () => {
    expect(findMatches("Hola hola HOLA", "hola")).toEqual([0, 5, 10]);
    expect(findMatches("aaaa", "aa")).toEqual([0, 2]);
    expect(findMatches("abc", "")).toEqual([]);
    expect(findMatches("abc", "x")).toEqual([]);
  });

  it("findMatches trata caracteres especiales como literales", () => {
    expect(findMatches("a.b a*b a.b", ".")).toEqual([1, 9]);
    expect(findMatches("a*b a*b", "*")).toEqual([1, 5]);
  });

  it("wrapMatchIndex envuelve en ambos sentidos", () => {
    expect(wrapMatchIndex(3, 3)).toBe(0);
    expect(wrapMatchIndex(-1, 3)).toBe(2);
    expect(wrapMatchIndex(0, 0)).toBe(0);
  });

  it("replaceMatchAt reemplaza la coincidencia indicada y apunta a la siguiente", () => {
    const r = replaceMatchAt("foo foo foo", "foo", "bar", 1);
    expect(r).toEqual({ text: "foo bar foo", nextIndex: 1 });
    const last = replaceMatchAt("foo foo", "foo", "x", 1);
    expect(last).toEqual({ text: "foo x", nextIndex: 0 });
    expect(replaceMatchAt("abc", "z", "y", 0)).toBeNull();
  });

  it("replaceMatchAt no entra en bucle al reemplazar por texto que también coincide", () => {
    const r = replaceMatchAt("a a", "a", "aa", 0);
    expect(r).toEqual({ text: "aa a", nextIndex: 2 });
  });

  it("replaceAllMatches reemplaza todas y cuenta reemplazos", () => {
    expect(replaceAllMatches("Uno UNO uno", "uno", "dos")).toEqual({
      text: "dos dos dos",
      count: 3,
    });
    expect(replaceAllMatches("abc", "z", "y")).toEqual({ text: "abc", count: 0 });
    expect(replaceAllMatches("abc", "", "y")).toEqual({ text: "abc", count: 0 });
    expect(replaceAllMatches("a.b.c", ".", "-")).toEqual({ text: "a-b-c", count: 2 });
  });
});
