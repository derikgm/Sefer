/// <reference types="vite/client" />

declare module "virtual:sefer-plugins" {
  import type { SeferPluginModule } from "./plugins/types";

  export interface SeferPluginLoader {
    id: string;
    load: () => Promise<SeferPluginModule>;
  }

  const loaders: SeferPluginLoader[];
  export default loaders;
}

declare module "markdown-it-task-lists" {
  import type MarkdownIt from "markdown-it";
  const plugin: MarkdownIt.PluginWithOptions<{
    enabled?: boolean;
    label?: boolean;
    labelAfter?: boolean;
  }>;
  export default plugin;
}
