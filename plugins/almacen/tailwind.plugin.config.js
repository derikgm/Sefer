import path from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));

/** Configuración Tailwind del plugin: usa los tokens de tema del host Sefer. */
export default {
  darkMode: "class",
  // Solo fuentes: excluir dist/ evita que Tailwind relea clases del bundle anterior.
  content: [path.join(here, "*.{ts,tsx}")],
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
        accent: {
          300: "rgb(var(--c-accent-300) / <alpha-value>)",
          400: "rgb(var(--c-accent-400) / <alpha-value>)",
          500: "rgb(var(--c-accent-500) / <alpha-value>)",
          600: "rgb(var(--c-accent-600) / <alpha-value>)",
          700: "rgb(var(--c-accent-700) / <alpha-value>)",
          DEFAULT: "rgb(var(--c-accent-500) / <alpha-value>)",
          ink: "rgb(var(--c-accent-ink) / <alpha-value>)",
        },
      },
    },
  },
  plugins: [],
};
