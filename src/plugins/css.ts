/**
 * Aislamiento de hojas de estilo de plugins instalados.
 *
 * El CSS de un plugin se limita a su subárbol (`[data-sefer-plugin="<id>"]`),
 * de modo que reglas globales o utilidades de Tailwind no afecten al núcleo ni
 * a otros plugins. `@keyframes` se prefija para evitar colisiones de nombres.
 *
 * Limitación conocida: los nodos renderizados con portales fuera del contenedor
 * del plugin (p. ej. `document.body`) no reciben el ámbito; usa el contenedor
 * del propio plugin para esos elementos.
 */

interface Block {
  prelude: string;
  body: string | null;
}

/** Divide CSS en sentencias y bloques respetando comentarios y cadenas. */
function splitBlocks(css: string): Block[] {
  const out: Block[] = [];
  let start = 0;
  let i = 0;
  const n = css.length;

  while (i < n) {
    const ch = css[i];
    if (ch === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      i = end === -1 ? n : end + 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      while (i < n) {
        if (css[i] === "\\") {
          i += 2;
          continue;
        }
        if (css[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === ";") {
      out.push({ prelude: css.slice(start, i).trim(), body: null });
      i++;
      start = i;
      continue;
    }
    if (ch === "{") {
      const prelude = css.slice(start, i).trim();
      let depth = 1;
      i++;
      const bodyStart = i;
      while (i < n && depth > 0) {
        const c = css[i];
        if (c === "/" && css[i + 1] === "*") {
          const end = css.indexOf("*/", i + 2);
          i = end === -1 ? n : end + 2;
          continue;
        }
        if (c === '"' || c === "'") {
          const quote = c;
          i++;
          while (i < n) {
            if (css[i] === "\\") {
              i += 2;
              continue;
            }
            if (css[i] === quote) {
              i++;
              break;
            }
            i++;
          }
          continue;
        }
        if (c === "{") depth++;
        else if (c === "}") depth--;
        if (depth > 0) i++;
      }
      const body = css.slice(bodyStart, i);
      i++; // '}'
      out.push({ prelude, body });
      start = i;
      continue;
    }
    i++;
  }

  const tail = css.slice(start).trim();
  if (tail) out.push({ prelude: tail, body: null });
  return out;
}

/** Divide una lista de selectores por comas de primer nivel. */
function splitSelectors(selectors: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  let i = 0;
  while (i < selectors.length) {
    const ch = selectors[i];
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
    else if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      while (i < selectors.length) {
        if (selectors[i] === "\\") {
          i += 2;
          continue;
        }
        if (selectors[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    } else if (ch === "," && depth === 0) {
      parts.push(selectors.slice(start, i).trim());
      start = i + 1;
    }
    i++;
  }
  const tail = selectors.slice(start).trim();
  if (tail) parts.push(tail);
  return parts.filter(Boolean);
}

const PASS_THROUGH_AT_RULES = /^@(?:font-face|property|counter-style|page|viewport|charset|import)\b/i;
const NESTED_AT_RULES = /^@(?:media|supports|container|layer|scope)\b/i;
const KEYFRAMES_RULE = /^@(?:-webkit-)?keyframes\s+([^\s{]+)/i;

function scopeSelector(selector: string, scope: string): string {
  const s = selector.trim();
  if (!s) return "";
  if (s.startsWith(scope)) return s;
  // `darkMode: "class"` de Tailwind genera `.dark .foo`; la clase `.dark` está
  // en <html>, así que debe preceder al contenedor del plugin.
  const darkMatch = s.match(/^(?:\.dark|html\.dark)(?=[\s.#:\[>~+]|$)/i);
  if (darkMatch) {
    const rest = s.slice(darkMatch[0].length).trim();
    return rest ? `html.dark ${scope} ${rest}` : `html.dark ${scope}`;
  }
  // `:root`, `html` y `body` referencian al documento: se reescriben al
  // contenedor del plugin para no tocar el tema ni el layout del host.
  const rootMatch = s.match(/^(:root|html|body)(?=[\s.#:\[>~+]|$)/i);
  if (rootMatch) {
    const rest = s.slice(rootMatch[0].length).trim();
    return rest ? `${scope} ${rest}` : scope;
  }
  return `${scope} ${s}`;
}

function rewriteAnimations(body: string, keyframes: Map<string, string>): string {
  if (keyframes.size === 0) return body;
  return body.replace(
    /(animation(?:-name)?\s*:\s*)([^;{}]+)/gi,
    (_, prefix: string, value: string) => {
      let replaced = value;
      for (const [original, scoped] of keyframes) {
        const escaped = original.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        replaced = replaced.replace(new RegExp(`\\b${escaped}\\b`, "g"), scoped);
      }
      return prefix + replaced;
    },
  );
}

/**
 * Devuelve el CSS del plugin con todos los selectores acotados a su contenedor.
 */
export function scopePluginCss(css: string, pluginId: string): string {
  if (!css.trim()) return "";
  const safeId = pluginId.replace(/["\\]/g, "");
  const scope = `[data-sefer-plugin="${safeId}"]`;
  const prefix = `sefer-${safeId}-`;

  const blocks = splitBlocks(css);
  const keyframes = new Map<string, string>();
  for (const block of blocks) {
    if (block.body === null) continue;
    const match = block.prelude.match(KEYFRAMES_RULE);
    if (match) keyframes.set(match[1], `${prefix}${match[1]}`);
  }

  const transform = (items: Block[]): string =>
    items
      .map(({ prelude, body }) => {
        if (body === null) return prelude;
        const keyframesMatch = prelude.match(KEYFRAMES_RULE);
        if (keyframesMatch) {
          const renamed = keyframes.get(keyframesMatch[1]) ?? keyframesMatch[1];
          return `${prelude.replace(keyframesMatch[1], renamed)} {${body}}`;
        }
        if (PASS_THROUGH_AT_RULES.test(prelude)) return `${prelude} {${body}}`;
        if (NESTED_AT_RULES.test(prelude)) {
          return `${prelude} {${transform(splitBlocks(body))}}`;
        }
        const scopedSelectors = splitSelectors(prelude)
          .map((s) => scopeSelector(s, scope))
          .join(", ");
        return `${scopedSelectors} {${rewriteAnimations(body, keyframes)}}`;
      })
      .filter(Boolean)
      .join("\n");

  return transform(blocks);
}
