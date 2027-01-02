import type { PluginApi, SeferPluginMeta } from "@sefer/plugin-sdk";
import { getCurrentLanguage, translate } from "@sefer/plugin-sdk";
import AlmacenView from "./AlmacenView";
import MarkdownEditor from "./MarkdownEditor";
import CanvasBoard from "./CanvasBoard";
import "./plugin.css";

function ArchiveIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.8}
        d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
      />
    </svg>
  );
}

const tr = (key: string) => translate(getCurrentLanguage(), key);

/** Metadatos visibles del plugin (nombre, versión, descripción). */
export const meta: SeferPluginMeta = {
  id: "almacen",
  name: tr("almacen.name"),
  version: "0.2.0",
  description: tr("almacen.description"),
};

/**
 * Punto de entrada del plugin «Almacén».
 *
 * Usa el registro imperativo de Sefer para exponer:
 * - una pestaña propia en el riel (Almacén);
 * - los componentes reutilizables `MarkdownEditor` y `CanvasBoard`;
 * - el comando «Almacén: abrir» en la paleta.
 *
 * Los archivos del Vault se leen y escriben mediante la API interna
 * `vault_fs_*` expuesta por el núcleo de Sefer a través del SDK.
 */
export function activate(api: PluginApi) {
  api.registerComponent("MarkdownEditor", MarkdownEditor);
  api.registerComponent("CanvasBoard", CanvasBoard);

  api.registerTab({
    id: "almacen",
    label: tr("almacen.name"),
    icon: ArchiveIcon,
    component: AlmacenView,
  });

  api.registerSettings({
    fields: [
      {
        key: "autosave",
        type: "boolean",
        label: tr("almacen.settingsAutosave"),
        description: tr("almacen.settingsAutosaveHelp"),
        defaultValue: true,
      },
      {
        key: "showMinimap",
        type: "boolean",
        label: tr("almacen.settingsMinimap"),
        description: tr("almacen.settingsMinimapHelp"),
        defaultValue: true,
      },
      {
        key: "fontSize",
        type: "select",
        label: tr("almacen.settingsFontSize"),
        description: tr("almacen.settingsFontSizeHelp"),
        defaultValue: "15",
        options: [
          { value: "14", label: tr("almacen.fontSmall") },
          { value: "15", label: tr("almacen.fontNormal") },
          { value: "16", label: tr("almacen.fontMedium") },
          { value: "18", label: tr("almacen.fontLarge") },
        ],
      },
      {
        key: "markdownMode",
        type: "select",
        label: tr("almacen.settingsMarkdownMode"),
        description: tr("almacen.settingsMarkdownModeHelp"),
        defaultValue: "wysiwyg",
        options: [
          { value: "wysiwyg", label: tr("almacen.modeWysiwyg") },
          { value: "live", label: tr("almacen.modeLive") },
          { value: "source", label: tr("almacen.modeSource") },
        ],
      },
    ],
  });

  api.registerCommand({
    id: "abrir",
    title: tr("almacen.commandOpen"),
    run: () => {
      window.dispatchEvent(
        new CustomEvent("sefer:navigate", {
          detail: { tabId: `${api.pluginId}:almacen` },
        }),
      );
    },
  });
}

export default activate;
