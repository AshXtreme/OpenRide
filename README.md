# OpenRide

*Ride real-world streets anywhere on Earth in 3D. Zero API keys. Zero billing accounts. 100% open-source.*

![License: MIT](https://img.shields.io/badge/License-MIT-amber.svg)
![Three.js WebGL2](https://img.shields.io/badge/Three.js-WebGL2-000000.svg?logo=three.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5%2B-3178C6.svg?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-SPA-646CFF.svg?logo=vite&logoColor=white)

## Features

- **Any Location on Earth:** Pick from global city presets (Berhampur City Center, Tokyo Shibuya, London Soho, NYC Lower Manhattan) or load any custom `lat, lon` coordinate.
- **Overpass API + IndexedDB Caching:** Fetches real road vectors and building footprints directly from OpenStreetMap Overpass API with automatic mirror fallback and local caching via `idb-keyval` so reloads are instant.
- **Local ENU Coordinate Projection:** Converts WGS84 `(lat, lon)` coordinates into flat local metric tangent-plane coordinates (`+X` East, `-Z` North) aligned to Three.js axes.
- **Merged `BufferGeometry` & `InstancedMesh` Rendering:** Merges road ribbons and extruded building footprints into minimal draw calls and batches dashed center lane markings and streetlamps with `THREE.InstancedMesh` for smooth 60 FPS WebGL2 performance on Apple Silicon.
- **Spatial Hash Grid Collision:** Buckets building bounding circles into a `20m × 20m` spatial hash grid for O(1) per-frame collision checks without frame drops or GC churn.
- **Arcade-Sim Bike Controller:** Responsive steering, acceleration, braking, handbrake drift, banking/lean angle, wheel spin, and spring-damped Chase / First-Person camera rigs.
- **Day, Golden-Hour & Night Modes:** Switch atmospheric lighting presets with dynamic shadows, streetlights, and bike headlight illumination.
- **Procedural Web Audio Engine Synth:** Native Web Audio API motorcycle engine oscillator and wind noise filter scaled dynamically with speed and RPM.

## Controls

| Key | Action |
| --- | --- |
| `W` `A` `S` `D` / Arrow Keys | Accelerate, steer, brake / reverse |
| `Space` | Brake / handbrake drift |
| `Shift` | Boost / turbo |
| `C` | Toggle camera mode (Chase / Orbit / FPV) |
| `R` | Reset bike to nearest road |

## Tech Stack

- **UI Framework:** React 19, TypeScript, Tailwind CSS
- **Build & Hosting:** Vite, Vercel (static SPA)
- **3D Engine:** Three.js, React Three Fiber (`@react-three/fiber`, `@react-three/drei`)
- **State Management:** Zustand
- **Data & Caching:** OpenStreetMap Overpass API, `idb-keyval` (IndexedDB)
- **Audio:** Native Web Audio API

## Getting Started

```bash
git clone https://github.com/AshXtreme/openride.git
cd openride
npm install
npm run dev
```

To run a strict TypeScript check and build the production bundle:

```bash
npm run build
```

## Roadmap

- [x] **Phase 1: Core Scaffolding & 3D Scene** — Vite + React 19 + TypeScript + R3F setup, ground plane, golden-hour lighting, articulated placeholder motorcycle, and Chase / Orbit camera toggle.
- [ ] **Phase 2: Real-World OSM Data Pipeline** — Overpass API client with mirror fallback, IndexedDB caching, WGS84 → local ENU projection, merged road ribbons, and extruded buildings.
- [ ] **Phase 3: Bike Controller & Road Collision** — Arcade-sim physics (acceleration, steering, leaning, drift, boost), spatial hash grid building collision, and reset-to-road logic.
- [ ] **Phase 4: Street-Level Realism & Audio** — PBR textures, instanced lane markings & streetlamps, Day / Golden-Hour / Night lighting presets, and Web Audio procedural engine synth.
- [ ] **Phase 5: Frosted-Glass UI & Polish** — Location picker modal, speedometer & compass HUD, 2D canvas mini-map radar from OSM roads, and loading polish.

## Data Attribution & License

Map data © OpenStreetMap contributors, available under the **Open Database License (ODbL)**.

OpenRide's source code is released under the [MIT License](./LICENSE).

Created by **Ashutosh Samal (AshXtreme)**.
