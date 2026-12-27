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
