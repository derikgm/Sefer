import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { I18nProvider } from './i18n'
import { applyTheme, getStoredTheme } from './theme'
import { loadDiscoveredPlugins } from './plugins/loader'
import { loadInstalledPlugins } from './plugins/runtime'
import './index.css'

applyTheme(getStoredTheme())

// Los plugins se cargan de forma asíncrona; el núcleo se renderiza ya y se
// actualiza solo cuando el PluginRegistry notifica su registro.
void Promise.all([
  loadDiscoveredPlugins(),
  loadInstalledPlugins(),
]).catch((err) => {
  console.error('[sefer-plugins] Error inesperado cargando plugins:', err)
})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </React.StrictMode>,
)
