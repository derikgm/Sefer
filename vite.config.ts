import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";

const VIRTUAL_ID = "virtual:sefer-plugins";
const RESOLVED_ID = "\0" + VIRTUAL_ID;

interface DiscoveredPlugin {
  id: string;
  specifier: string;
}

/**
 * Descubre plugins sin que el núcleo los conozca en tiempo de compilación:
 *
 * 1. Archivos/carpetas dentro de `<raíz>/plugins/`:
 *    - `plugins/<id>/index.{ts,tsx,js,jsx,mjs}`
 *    - `plugins/<archivo>.{ts,tsx,js,jsx,mjs}`
 * 2. Paquetes NPM instalados en `node_modules` cuyo `package.json` tenga el
 *    campo `seferPlugin` (true u objeto `{ entry?: string }`).
 *
 * Genera un módulo virtual con la lista de `import()` dinámicos.
 */
function discoverPlugins(root: string): DiscoveredPlugin[] {
  const found: DiscoveredPlugin[] = [];
  const seen = new Set<string>();

  const add = (id: string, specifier: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    found.push({ id, specifier });
  };

  const pluginsDir = path.join(root, "plugins");
  if (fs.existsSync(pluginsDir) && fs.statSync(pluginsDir).isDirectory()) {
    const entries = fs
      .readdirSync(pluginsDir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));

    const indexFiles = [
      "index.ts",
      "index.tsx",
      "index.js",
      "index.jsx",
      "index.mjs",
    ];

    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      if (entry.isDirectory()) {
        const dir = path.join(pluginsDir, entry.name);
        // Las carpetas con plugin.json son plugins externos: se compilan con
        // su propio Vite y se instalan en runtime, no se empaquetan en el host.
        if (fs.existsSync(path.join(dir, "plugin.json"))) continue;
        const index = indexFiles
          .map((file) => path.join(dir, file))
          .find((file) => fs.existsSync(file));
        if (index) {
          const rel = "/" + path.relative(root, index).split(path.sep).join("/");
          add(`local:${entry.name}`, rel);
        }
      } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
        const rel =
          "/" +
          path
            .relative(root, path.join(pluginsDir, entry.name))
            .split(path.sep)
            .join("/");
        add(`local:${entry.name.replace(/\.[^.]+$/, "")}`, rel);
      }
    }
  }

  const packageJsonPath = path.join(root, "package.json");
  if (fs.existsSync(packageJsonPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(packageJsonPath, "utf8")) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const deps = {
        ...(pkg.dependencies ?? {}),
        ...(pkg.devDependencies ?? {}),
      };
      for (const dep of Object.keys(deps).sort()) {
        const depPkgPath = path.join(root, "node_modules", dep, "package.json");
        if (!fs.existsSync(depPkgPath)) continue;
        try {
          const depPkg = JSON.parse(fs.readFileSync(depPkgPath, "utf8")) as {
            name?: string;
            seferPlugin?: boolean | { entry?: string } | string;
          };
          const marker = depPkg.seferPlugin;
          if (!marker) continue;
          let specifier = dep;
          let subpath: string | undefined;
          if (typeof marker === "string") subpath = marker;
          else if (typeof marker === "object" && marker.entry) {
            subpath = marker.entry;
          }
          if (subpath) {
            const clean = subpath.replace(/^\.\//, "").replace(/^\/+/, "");
            specifier = `${dep}/${clean}`;
          }
          add(`npm:${depPkg.name ?? dep}`, specifier);
        } catch (err) {
          console.warn(`[sefer-plugins] package.json inválido en ${dep}:`, err);
        }
      }
    } catch (err) {
      console.warn("[sefer-plugins] No se pudo leer package.json:", err);
    }
  }

  return found;
}

function seferPlugins(): Plugin {
  let root = process.cwd();
  return {
    name: "sefer-plugins",
    configResolved(config) {
      root = config.root;
    },
    resolveId(id) {
      if (id === VIRTUAL_ID) return RESOLVED_ID;
      return null;
    },
    load(id) {
      if (id !== RESOLVED_ID) return null;
      const discovered = discoverPlugins(root);
      const lines = discovered.map(
        (p) =>
          `  { id: ${JSON.stringify(p.id)}, load: () => import(${JSON.stringify(
            p.specifier,
          )}) }`,
      );
      return `const loaders = [\n${lines.join(",\n")}\n];\nexport default loaders;\n`;
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(async () => ({
  plugins: [react(), seferPlugins()],

  // Mismo SDK para plugins integrados y externos (en estos últimos se
  // externaliza a `SeferPluginRuntime` al compilar el bundle instalable).
  resolve: {
    alias: {
      "@sefer/plugin-sdk": path.resolve(__dirname, "src/plugins/sdk.ts"),
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: "0.0.0.0",
  },
  // 3. to make use of `TAURI_DEBUG` and other env variables
  // https://tauri.app/v1/api/config#buildconfig.beforedevcommand
  envPrefix: ["VITE_", "TAURI_"],
}));
