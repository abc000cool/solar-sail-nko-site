/**
 * Prebuild asset fetch.
 *
 * The Vercel deployment for this site uploads source files only; the binary
 * assets (rendered paper pages, the PDF, and procedural textures) live in the
 * canonical GitHub repository. This script downloads any that are missing —
 * a no-op in local development where the files already exist.
 */
import { mkdir, writeFile, access } from "node:fs/promises";
import { dirname } from "node:path";

const BASE =
  "https://raw.githubusercontent.com/abc000cool/solar-sail-nko-site/main/";

const FILES = [
  "public/paper/heliocentric-nko-pareto.pdf",
  "public/textures/sail-normal.webp",
  "public/textures/star.png",
  "public/data/pareto.json",
  ...Array.from({ length: 15 }, (_, i) =>
    `public/paper/pages/page-${String(i + 1).padStart(2, "0")}.webp`),
];

let fetched = 0;
for (const file of FILES) {
  try {
    await access(file);
    continue; // already present (local dev / cached)
  } catch {}
  const url = BASE + file;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`asset fetch failed: ${url} (${res.status})`);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, Buffer.from(await res.arrayBuffer()));
  fetched++;
}
console.log(`[fetch-assets] ${fetched} downloaded, ${FILES.length - fetched} already present`);
