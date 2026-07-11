import "@fontsource/newsreader/400.css";
import "@fontsource/newsreader/400-italic.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "./styles.css";

const N_PAGES = 15;
const mount = document.getElementById("pages");

for (let i = 1; i <= N_PAGES; i++) {
  const fig = document.createElement("figure");
  fig.className = "page-card";
  const img = document.createElement("img");
  img.src = `/paper/pages/page-${String(i).padStart(2, "0")}.webp`;
  img.alt = `Paper page ${i}`;
  img.width = 1347;
  img.height = 1743;
  img.loading = i <= 2 ? "eager" : "lazy";
  img.decoding = "async";
  const folio = document.createElement("span");
  folio.className = "folio";
  folio.textContent = `${String(i).padStart(2, "0")} / ${N_PAGES}`;
  fig.append(img, folio);
  mount.appendChild(fig);
}

const btn = document.getElementById("copy-bib");
btn.addEventListener("click", async () => {
  const text = document.getElementById("bibtex").textContent;
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = "Copied";
    setTimeout(() => (btn.textContent = "Copy"), 1800);
  } catch {
    btn.textContent = "Select & copy";
  }
});
