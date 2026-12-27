import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const dist = path.join(here, "dist");

/**
 * Compila «Almacén» como plugin instalable en tiempo de ejecución.
 *
 * El resultado en `plugins/almacen/dist/` contiene `plugin.json`, `index.js`
 * (IIFE) y `style.css`, listo para instalar desde la sección Plugins de Sefer
 * sin recompilar la aplicación. React y el SDK se resuelven al host.
 */
export default defineConfig({
  root: here,
  // El bundle corre en el WebView de Tauri, donde no existe `process`.
  // Las dependencias (React, Tiptap, xyflow…) leen `process.env.NODE_ENV`:
  // se sustituye en compilación para eliminar ramas de desarrollo y evitar
  // `Can't find variable: process` al instalar el plugin.
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  plugins: [
    react(),
    {
      name: "sefer-plugin-copy-manifest",
      closeBundle() {
        fs.copyFileSync(
          path.join(here, "plugin.json"),
          path.join(dist, "plugin.json"),
        );
      },
    },
  ],
  build: {
    outDir: dist,
    emptyOutDir: true,
    lib: {
      entry: path.join(here, "index.tsx"),
      formats: ["iife"],
      name: "SeferPluginBundle",
      fileName: () => "index.js",
    },
    rollupOptions: {
      external: [
        "react",
        "react/jsx-runtime",
        "react-dom",
        "react-dom/client",
        "@sefer/plugin-sdk",
        "@tauri-apps/api/core",
        "@tauri-apps/api/event",
      ],
      output: {
        globals: {
          "react": "SeferPluginRuntime.React",
          "react/jsx-runtime": "SeferPluginRuntime.jsxRuntime",
          "react-dom": "SeferPluginRuntime.ReactDOM",
          "react-dom/client": "SeferPluginRuntime.ReactDOM",
          "@sefer/plugin-sdk": "SeferPluginRuntime",
          "@tauri-apps/api/core": "SeferPluginRuntime",
          "@tauri-apps/api/event": "SeferPluginRuntime",
        },
        assetFileNames: (info) =>
          info.name?.endsWith(".css") ? "style.css" : "assets/[name][extname]",
      },
    },
  },
  css: {
    postcss: {
      plugins: [
        tailwindcss({ config: path.join(here, "tailwind.plugin.config.js") }),
        autoprefixer(),
      ],
    },
  },
});
