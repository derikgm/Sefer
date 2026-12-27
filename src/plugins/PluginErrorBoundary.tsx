import { Component, type ErrorInfo, type ReactNode } from "react";
import { pluginRegistry } from "./registry";
import { translate, getCurrentLanguage } from "../i18n";

interface PluginErrorBoundaryProps {
  pluginId: string;
  label: string;
  children: ReactNode;
}

interface PluginErrorBoundaryState {
  error: Error | null;
}

/**
 * Aísla los errores de render de una pestaña de plugin: el resto de Sefer
 * sigue funcionando y el plugin se desactiva tras varios fallos.
 */
export default class PluginErrorBoundary extends Component<
  PluginErrorBoundaryProps,
  PluginErrorBoundaryState
> {
  state: PluginErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): PluginErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(
      `[sefer-plugins] Error en «${this.props.label}» (${this.props.pluginId}):`,
      error,
      info.componentStack,
    );
    pluginRegistry.reportRuntimeError(
      this.props.pluginId,
      error.message || String(error),
    );
  }

  private handleRetry = () => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    if (this.state.error) {
      const t = (key: string, vars?: Record<string, string | number>) => translate(getCurrentLanguage(), key, vars);
      return (
        <div className="h-full flex items-center justify-center p-6">
          <div className="max-w-lg w-full rounded-xl border border-red-500/30 bg-red-500/5 p-5">
            <p className="text-sm font-semibold text-red-600 dark:text-red-400 mb-1">
              {t("pluginError.title")}
            </p>
            <p className="text-xs text-dim mb-3 leading-relaxed">
              {t("pluginError.body", { label: this.props.label })}
            </p>
            <p className="text-xs text-mute font-mono break-words bg-base/60 rounded p-2 mb-4">
              {this.state.error.message}
            </p>
            <button
              type="button"
              onClick={this.handleRetry}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-surface border border-line text-ink hover:bg-hover transition-colors"
            >
              {t("pluginError.retry")}
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
