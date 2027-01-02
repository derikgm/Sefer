import { describe, expect, it } from "vitest";
import { renderMarkdown, renderMarkdownPreview, toggleTaskInMarkdown } from "./markdown";

describe("renderMarkdown", () => {
  it("renderiza markdown básico", () => {
    const html = renderMarkdown("# Hola\n\nTexto **negrita**.");
    expect(html).toContain("<h1>Hola</h1>");
    expect(html).toContain("<strong>negrita</strong>");
  });

  it("renderiza task lists como checkboxes", () => {
    const html = renderMarkdown("- [x] Hecho\n- [ ] Pendiente");
    expect(html).toContain('type="checkbox"');
    expect(html).toContain("checked");
  });

  it("no permite HTML crudo", () => {
    const html = renderMarkdown('hola <script>alert("x")</script>');
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});

describe("renderMarkdownPreview", () => {
  it("genera checkboxes con etiqueta para la vista previa interactiva", () => {
    const html = renderMarkdownPreview("- [x] Hecho\n- [ ] Pendiente");
    expect(html).toContain('class="task-list-item enabled"');
    expect(html).toContain("<label>");
    expect(html).toContain('type="checkbox"');
    expect(html).toContain("checked");
  });

  it("escapa HTML crudo también en preview", () => {
    expect(renderMarkdownPreview("<img src=x onerror=alert(1)>")).not.toContain("<img");
  });
});

describe("toggleTaskInMarkdown", () => {
  it("alterna por índice de aparición y conserva el resto", () => {
    const src = "# Lista\n- [ ] uno\n- [x] dos\ntexto [x] suelto\n";
    expect(toggleTaskInMarkdown(src, 0)).toBe(
      "# Lista\n- [x] uno\n- [x] dos\ntexto [x] suelto\n",
    );
    expect(toggleTaskInMarkdown(src, 1)).toBe(
      "# Lista\n- [ ] uno\n- [ ] dos\ntexto [x] suelto\n",
    );
  });

  it("soporta listas numeradas, blockquotes y CRLF", () => {
    const src = "1. [ ] a\r\n> - [x] b\r\n";
    expect(toggleTaskInMarkdown(src, 0)).toBe("1. [x] a\r\n> - [x] b\r\n");
    expect(toggleTaskInMarkdown(src, 1)).toBe("1. [ ] a\r\n> - [ ] b\r\n");
  });

  it("ignora índices fuera de rango o negativos", () => {
    const src = "- [ ] a";
    expect(toggleTaskInMarkdown(src, 5)).toBe(src);
    expect(toggleTaskInMarkdown(src, -1)).toBe(src);
  });
});

describe("toggleTaskInMarkdown con bloques de código", () => {
  it("no cuenta checklists dentro de fences de código", () => {
    const src = "```\n- [ ] no es tarea\n```\n- [ ] real\n";
    expect(toggleTaskInMarkdown(src, 0)).toBe(
      "```\n- [ ] no es tarea\n```\n- [x] real\n",
    );
  });
});
