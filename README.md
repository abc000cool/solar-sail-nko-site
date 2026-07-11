# Heliocentric Displaced Non-Keplerian Orbits — project site

Scroll-driven WebGL site for the research paper *"The joint Pareto envelope of
heliocentric circular displaced non-Keplerian orbits under the McInnes optical
sail force model"* (Ansh Pathak, 2026).

- **Home** — a scroll choreography through the physics: a procedural shader
  Sun, the ecliptic, a displaced orbit rising out of plane, a physically-based
  ACS3-style solar sail with a wrinkled aluminized membrane, the 55.5° optical
  thrust-cone ceiling, and the paper's actual 750 converged optimal transfers
  rendered as a 3-D Pareto point cloud.
- **Paper** — the full 15-page paper, rendered page-by-page, with PDF download
  and BibTeX.

## Stack

[Three.js](https://threejs.org) (WebGL, `MeshPhysicalMaterial`, PMREM
environment lighting, UnrealBloom post-processing) ·
[GSAP ScrollTrigger](https://gsap.com/scrolltrigger/) ·
[Lenis](https://lenis.darkroom.engineering/) smooth scrolling ·
[Vite](https://vitejs.dev) · self-hosted
[Fontsource](https://fontsource.org) fonts (Newsreader / Inter / JetBrains
Mono). All textures are generated procedurally (simplex-noise sun shader,
value-noise membrane normal map, canvas gradient sprites) — no third-party
texture assets.

## Develop

```bash
npm install
npm run dev      # dev server
npm run build    # production build to dist/
```

`fetch-assets.mjs` restores the binary assets (paper page renders, PDF,
textures) from this repository when they are absent — used by the Vercel
build, a no-op locally.

## Data

`public/data/pareto.json` contains the paper's production sweep results
(sail loading σ [g/m²], displacement z [au], minimum transfer time [yr] for
750 converged pseudospectral optimal-control solutions).

## License

MIT © 2026 Ansh Pathak
