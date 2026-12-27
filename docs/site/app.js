// Navegación activa, filtro de secciones y botón de copiar para la documentación.

const navLinks = Array.from(document.querySelectorAll("#nav a"));
const sections = navLinks
  .map((link) => document.querySelector(link.getAttribute("href")))
  .filter(Boolean);

function setActive(id) {
  for (const link of navLinks) {
    link.classList.toggle("active", link.getAttribute("href") === `#${id}`);
  }
}

if ("IntersectionObserver" in window) {
  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (visible[0]) setActive(visible[0].target.id);
    },
    { rootMargin: "-10% 0px -70% 0px", threshold: 0 },
  );
  for (const section of sections) observer.observe(section);
}

// Filtro simple: oculta secciones cuyo texto no contiene el término buscado.
const search = document.getElementById("search");
if (search) {
  search.addEventListener("input", () => {
    const term = search.value.trim().toLowerCase();
    for (const link of navLinks) {
      const section = document.querySelector(link.getAttribute("href"));
      if (!section) continue;
      const match = !term || section.textContent.toLowerCase().includes(term);
      link.classList.toggle("hidden", !match);
      section.classList.toggle("hidden", !match);
    }
  });
}

// Botones «Copiar» en los bloques de código.
for (const pre of document.querySelectorAll("pre")) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "copy-btn";
  button.textContent = "Copiar";
  button.addEventListener("click", async () => {
    const code = pre.querySelector("code")?.textContent ?? "";
    try {
      await navigator.clipboard.writeText(code);
      button.textContent = "Copiado";
    } catch {
      button.textContent = "No se pudo copiar";
    }
    setTimeout(() => {
      button.textContent = "Copiar";
    }, 1600);
  });
  pre.appendChild(button);
}
