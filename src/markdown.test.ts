import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./markdown";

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
