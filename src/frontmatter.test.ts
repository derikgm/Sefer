import { describe, expect, it } from "vitest";
import { composeNote, normalizeTags, parseNote, sanitizeTag } from "./frontmatter";

describe("frontmatter", () => {
  it("sanitiza y normaliza tags", () => {
    expect(sanitizeTag("  ##Mi Tag  ")).toBe("mi-tag");
    expect(normalizeTags(["A", "a", "b, c", "b"])).toEqual(["a", "b", "c"]);
  });

  it("parsea frontmatter con tags inline", () => {
    const raw = "---\ntitle: Hola\ntags: [uno, dos]\n---\n\nContenido";
    const p = parseNote(raw);
    expect(p.tags).toEqual(["uno", "dos"]);
    expect(p.body).toBe("Contenido");
    expect(p.frontmatter[0]).toBe("title: Hola");
  });

  it("parsea tags en lista YAML", () => {
    const raw = "---\ntags:\n  - Uno\n  - dos\n  - uno\n---\nCuerpo";
    const p = parseNote(raw);
    expect(p.tags).toEqual(["uno", "dos"]);
    expect(p.body).toBe("Cuerpo");
  });

  it("conserva frontmatter y reescribe tags", () => {
    const raw = "---\ntitle: Hola\ntags: [vieja]\nowner: yo\n---\n\nCuerpo";
    const p = parseNote(raw);
    const out = composeNote(p, ["nueva", "otra"], "Cuerpo");
    expect(out).toContain("title: Hola");
    expect(out).toContain("owner: yo");
    expect(out).toContain("tags: [nueva, otra]");
    expect(out).not.toContain("vieja");
  });

  it("quita tags vacíos y deja body intacto", () => {
    const p = parseNote("sin frontmatter");
    expect(composeNote(p, [], "sin frontmatter")).toBe("sin frontmatter");
  });
});
