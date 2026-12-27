import path from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));

/** Configuración Tailwind del plugin: usa los tokens de tema del host Sefer. */
export default {
  darkMode: "class",
  content: [path.join(here, "**/*.{js,ts,jsx,tsx}")],
  theme: {
    extend: {
      colors: {
        base: "rgb(var(--c-base) / <alpha-value>)",
        surface: "rgb(var(--c-surface) / <alpha-value>)",
        elevated: "rgb(var(--c-elevated) / <alpha-value>)",
        line: "rgb(var(--c-line) / <alpha-value>)",
        ink: "rgb(var(--c-ink) / <alpha-value>)",
        dim: "rgb(var(--c-dim) / <alpha-value>)",
        mute: "rgb(var(--c-mute) / <alpha-value>)",
        hover: "rgb(var(--c-hover) / <alpha-value>)",
      },
    },
  },
  plugins: [],
};
