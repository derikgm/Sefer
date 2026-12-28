/**
 * Lectura y escritura de propiedades de nota (frontmatter YAML) para el editor.
 *
 * Mantiene las claves existentes tal cual y solo reescribe la entrada `tags`,
 * de modo que las etiquetas se puedan gestionar como propiedades sin tocar
 * manualmente el bloque `---`.
 */

export interface ParsedNote {
  sep: "\n" | "\r\n";
  /** Líneas YAML entre los delimitadores, sin los delimitadores. */
  frontmatter: string[];
  tags: string[];
  body: string;
}

/** Normaliza una etiqueta al mismo criterio que el índice SQLite del backend. */
export function sanitizeTag(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^#+/, "")
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}_/-]/gu, "")
    .replace(/^-+|-+$/g, "");
}

/** Acepta etiquetas separadas por comas y elimina duplicados. */
export function normalizeTags(values: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    for (const part of value.split(/[,\r\n]+/)) {
      const tag = sanitizeTag(part);
      if (tag && !seen.has(tag)) {
        seen.add(tag);
        out.push(tag);
      }
    }
  }
  return out;
}

function extractTags(lines: string[]): string[] {
  const idx = lines.findIndex((line) => /^tags\s*:/i.test(line));
  if (idx < 0) return [];

  const rawValue = lines[idx].replace(/^tags\s*:/i, "").trim();
  const found: string[] = [];

  if (rawValue.startsWith("[") && rawValue.endsWith("]")) {
    for (const part of rawValue.slice(1, -1).split(",")) {
      found.push(part.trim().replace(/^["']|["']$/g, ""));
    }
  } else if (rawValue) {
    found.push(rawValue.replace(/^["']|["']$/g, ""));
  }

  // Soportar también la forma de lista YAML:
  // tags:
  //   - una
  //   - dos
  for (let i = idx + 1; i < lines.length; i++) {
    const m = /^\s+-\s+(.*)$/.exec(lines[i]);
    if (!m) break;
    found.push(m[1].trim().replace(/^["']|["']$/g, ""));
  }

  return normalizeTags(found);
}

export function parseNote(raw: string): ParsedNote {
  const sep: "\n" | "\r\n" = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw.split(/\r?\n/);
  let start = 0;
  while (start < lines.length && lines[start].trim() === "") start++;

  if (lines[start]?.trim() !== "---") {
    return { sep, frontmatter: [], tags: [], body: raw };
  }

  let end = -1;
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].trim() === "---" || lines[i].trim() === "...") {
      end = i;
      break;
    }
  }
  if (end < 0) {
    return { sep, frontmatter: [], tags: [], body: raw };
  }

  const frontmatter = lines.slice(start + 1, end);
  let bodyStart = end + 1;
  // Una línea en blanco tras el cierre actúa como separador, no como contenido.
  if (bodyStart < lines.length && lines[bodyStart].trim() === "") bodyStart++;
  const body = lines.slice(bodyStart).join(sep);

  return { sep, frontmatter, tags: extractTags(frontmatter), body };
}

/** Reconstruye el archivo conservando el resto del frontmatter y el cuerpo. */
export function composeNote(parsed: ParsedNote, tags: string[], body: string): string {
  const cleanTags = normalizeTags(tags);
  const remaining: string[] = [];
  for (let i = 0; i < parsed.frontmatter.length; i++) {
    const line = parsed.frontmatter[i];
    if (/^tags\s*:/i.test(line)) {
      // Consumir los elementos de una lista YAML asociada a `tags`.
      while (i + 1 < parsed.frontmatter.length && /^\s+-\s/.test(parsed.frontmatter[i + 1])) {
        i++;
      }
      continue;
    }
    remaining.push(line);
  }

  if (cleanTags.length > 0) {
    remaining.unshift(`tags: [${cleanTags.join(", ")}]`);
  }
  if (remaining.length === 0) return body;

  const header = `---${parsed.sep}${remaining.join(parsed.sep)}${parsed.sep}---`;
  return body ? `${header}${parsed.sep}${parsed.sep}${body}` : `${header}${parsed.sep}`;
}
