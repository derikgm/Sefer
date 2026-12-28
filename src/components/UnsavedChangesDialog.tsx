import { useEffect } from "react";
import { useI18n } from "../i18n";

interface UnsavedChangesDialogProps {
  title: string;
  body: string;
  saveLabel: string;
  discardLabel: string;
  busy?: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}

/** Confirmación de tres salidas para cerrar pestañas con cambios pendientes. */
export default function UnsavedChangesDialog({
  title,
  body,
  saveLabel,
  discardLabel,
  busy = false,
  onSave,
  onDiscard,
  onCancel,
}: UnsavedChangesDialogProps) {
  const { t } = useI18n();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onCancel]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sefer-unsaved-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface shadow-2xl shadow-black/20 dark:shadow-black/60 p-5">
        <h3 id="sefer-unsaved-title" className="text-sm font-semibold text-ink">
          {title}
        </h3>
        <p className="text-xs text-dim mt-2 leading-relaxed">{body}</p>
        <div className="flex flex-wrap items-center justify-end gap-2 mt-5">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="px-3 py-1.5 rounded-lg border border-line text-xs font-medium text-dim hover:text-ink hover:bg-hover transition-colors disabled:opacity-50"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            onClick={onDiscard}
            disabled={busy}
            className="px-3 py-1.5 rounded-lg border border-line text-xs font-medium text-red-600 dark:text-red-400 hover:bg-hover transition-colors disabled:opacity-50"
          >
            {discardLabel}
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={busy}
            className="px-3 py-1.5 rounded-lg bg-accent-600 hover:bg-accent-500 text-accent-ink text-xs font-medium transition-colors disabled:opacity-50"
          >
            {busy ? t("common.loading") : saveLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
