# Sitio de documentación de plugins

Sitio estático sin dependencias ni paso de compilación: `index.html`, `styles.css`
y `app.js`. Está pensado para publicarse tal cual (GitHub Pages, Netlify,
Cloudflare Pages o cualquier servidor de archivos estáticos).

## Verlo en local

```bash
cd docs/site
python3 -m http.server 8080
```

Abre `http://localhost:8080`.

## Publicarlo

- **GitHub Pages:** ajusta *Settings → Pages → Deploy from a branch* a la rama
  principal y la carpeta `/docs/site` (o copia esta carpeta a `gh-pages`).
- **Netlify / Cloudflare Pages:** selecciona el repositorio, sin comando de
  build, y usa `docs/site` como directorio de publicación.
- **Cualquier hosting:** sube los tres archivos de esta carpeta.

## Mantenerlo sincronizado

El contrato detallado vive en `docs/PLUGINS.md` y la decisión de arquitectura en
`docs/ADR.md` (`ADR-0012`). Cuando cambie el SDK, `apiVersion` o los comandos
`vault_fs_*`, actualiza también este sitio.
