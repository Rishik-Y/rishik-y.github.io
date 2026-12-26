# Rishik Yalamanchili - Interactive Portfolio

A 2D autonomous-vehicle visualizer (RViz / Foxglove style) that doubles as a résumé. Built with Vite + TypeScript + vanilla HTML/CSS and Canvas 2D. No external sprites, no UI libraries.

## Local development

```bash
npm install
npm run dev          # http://localhost:5173
npm run typecheck    # tsc --noEmit
npm run build        # tsc --noEmit && vite build -> dist/
npm run preview
```

## Résumé PDF

Drop your PDF at `public/resume.pdf`. The "Download PDF" button links to `./resume.pdf`.

## Editing content

All résumé content lives in `src/data/resume.ts`.

## Deployment

1. In the repo: Settings -> Pages -> Source: **GitHub Actions**.
2. Push to `main`. `.github/workflows/deploy.yml` builds `dist/` and deploys it.

The workflow copies the archived `GSoC/` documentation site (and `404.html`) into the build output, so `/GSoC/` keeps working unchanged.

## Controls

| Input | Action |
| --- | --- |
| Click map / station chip | Plan a path (A*) and drive autonomously |
| Double-click chip, or its icon | Open that section's panel immediately |
| W A S D / arrow keys | Manual teleop (cancels autonomous goal) |
| Space | Brake |
| R | Reset vehicle to the start station |
| Mouse wheel / pinch | Zoom |
| Esc | Close panel |

## Layout

- `src/sim/` - map, kinematic bicycle model, LiDAR raycaster, A* planner, pure-pursuit controller, simulation loop
- `src/render.ts` - Canvas 2D renderer (HiDPI, camera)
- `src/ui/sections.ts` - HTML for résumé sections (used by drawer and Plain View)
- `src/main.ts` - DOM wiring
