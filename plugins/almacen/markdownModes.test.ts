import { describe, expect, it } from "vitest";
import {
  composeMarkdown,
  highlightMarkdownLines,
  lineIndexAtOffset,
  mapOffsetBetweenLengths,
  normalizeMarkdownMode,
  splitFrontmatter,
} from "./markdownModes";

describe("normalizeMarkdownMode", () => {
  it("acepta modos válidos y migra split antiguo a live", () => {
    expect(normalizeMarkdownMode("wysiwyg")).toBe("wysiwyg");
    expect(normalizeMarkdownMode("live")).toBe("live");
    expect(normalizeMarkdownMode("source")).toBe("source");
    expect(normalizeMarkdownMode("split")).toBe("live");
    expect(normalizeMarkdownMode("otro")).toBe("wysiwyg");
    expect(normalizeMarkdownMode(undefined)).toBe("wysiwyg");
  });
});

describe("splitFrontmatter / composeMarkdown", () => {
  it("roundtrip exacto con y sin frontmatter", () => {
    const samples = [
      "",
      "# Sin frontmatter\n\nTexto",
      "---\ntags: [a, b]\n---\n# Cuerpo",
      "---\ntags: [a]\n---",
      "---\r\na: 1\r\n---\r\nCuerpo CRLF\r\n",
      "---\na: 1\n---\n",
    ];
    for (const raw of samples) {
      const { frontmatter, body } = splitFrontmatter(raw);
      expect(composeMarkdown(frontmatter, body)).toBe(raw);
    }
  });

  it("no toma un --- posterior como frontmatter", () => {
    const raw = "# Título\n\n---\n\nTexto";
    expect(splitFrontmatter(raw)).toEqual({ frontmatter: "", body: raw });
  });

  it("separa cuerpo vacío tras frontmatter y mantiene cierre válido al escribir", () => {
    const { body } = splitFrontmatter("---\na: 1\n---\nTexto");
    expect(body).toBe("Texto");
    // Aunque el frontmatter no acabara en salto de línea, al escribir cuerpo se añade separador.
    expect(composeMarkdown("---\na: 1\n---", "abc")).toBe("---\na: 1\n---\nabc");
  });

  it("soporta frontmatter vacío y cierre ...", () => {
    const emptyFm = "---\n---\n# Hola";
    expect(splitFrontmatter(emptyFm)).toEqual({
      frontmatter: "---\n---\n",
      body: "# Hola",
    });
    const dotsFm = "---\na: 1\n...\nbody";
    expect(composeMarkdown(splitFrontmatter(dotsFm).frontmatter, splitFrontmatter(dotsFm).body)).toBe(dotsFm);
  });

  it("invariante: compose(split(x)) === x para textos arbitrarios", () => {
    const samples = [
      "---\n---",
      "---\n---\n",
      "---\n---a\nb",
      "---\r\na: 1\r\n---\r\n\r\ncuerpo\r\n",
      "---\na: 1\n---",
      "---\na: 1\n---\n\ntras línea en blanco",
      "texto sin frontmatter\n---\nno es cabecera",
    ];
    for (const raw of samples) {
      const { frontmatter, body } = splitFrontmatter(raw);
      expect(composeMarkdown(frontmatter, body)).toBe(raw);
    }
  });
});

describe("offsets y mapeo de cursor", () => {
  it("lineIndexAtOffset cuenta líneas desde 0", () => {
    const text = "a\nb\nc";
    expect(lineIndexAtOffset(text, 0)).toBe(0);
    expect(lineIndexAtOffset(text, 1)).toBe(0);
    expect(lineIndexAtOffset(text, 2)).toBe(1);
    expect(lineIndexAtOffset(text, 99)).toBe(2);
    expect(lineIndexAtOffset(text, -5)).toBe(0);
  });

  it("mapOffsetBetweenLengths interpola y limita rangos", () => {
    expect(mapOffsetBetweenLengths(5, 10, 20)).toBe(10);
    expect(mapOffsetBetweenLengths(20, 10, 20)).toBe(20);
    expect(mapOffsetBetweenLengths(-1, 10, 20)).toBe(0);
    expect(mapOffsetBetweenLengths(0, 0, 20)).toBe(0);
  });
});

describe("highlightMarkdownLines", () => {
  const cases = [
    "---\ntitulo: Nota\n---\n# Hola **mundo**\nTexto con *cursiva* y `codigo` y [web](https://example.com/a_(b)).\n- [ ] Tarea **importante**\n> cita\n```js\nconst x = '**no es bold**';\n```\n**sin cerrar y *cursiva sin cerrar\n[[roto](http://x\nsnake_case_name y _palabra_",
    "",
    "\n\n",
    "~~tachado~~ y **negrita**",
  ];

  it("conserva exactamente el texto original al concatenar tokens", () => {
    for (const src of cases) {
      const lines = highlightMarkdownLines(src);
      const joined = lines
        .map((tokens) => tokens.map((t) => t.text).join(""))
        .join("\n");
      expect(joined).toBe(src);
    }
  });

  it("marca encabezados, bold, code, enlaces y respeta bloques de código", () => {
    const src = "# Título\n`x` y **ne** [l](https://a.b)\n```\n**raw**\n```";
    const lines = highlightMarkdownLines(src);
    expect(lines[0]![0]).toEqual({ text: "#", kind: "mark" });
    expect(lines[0]![2]).toMatchObject({ text: "Título", kind: "heading" });
    expect(lines[1]!.some((t) => t.kind === "code" && t.text === "x")).toBe(true);
    expect(lines[1]!.some((t) => t.kind === "bold" && t.text === "ne")).toBe(true);
    expect(lines[1]!.some((t) => t.kind === "link" && t.text === "l")).toBe(true);
    expect(lines[3]).toEqual([{ text: "**raw**", kind: "code" }]);
  });

  it("distingue frontmatter de cuerpo", () => {
    const lines = highlightMarkdownLines("---\ntags: [a]\n---\nbody");
    expect(lines[1]!.some((t) => t.kind === "yamlKey" && t.text === "tags")).toBe(true);
    expect(lines[3]).toEqual([{ text: "body", kind: "plain" }]);
  });
});
