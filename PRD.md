# Product Requirements Document (PRD): OpenRide

## 1. Overview
**OpenRide** is a free, zero-API-key, browser-based 3D motorcycle riding game that dynamically generates playable real-world street networks and 3D buildings from OpenStreetMap (OSM) data. Instead of low-resolution aerial photogrammetry, it achieves crisp street-level realism through PBR materials, dynamic lighting, HDRI environments, and responsive arcade-sim bike physics.

## 2. Core Goals & Constraints
- **Zero Cost / Zero Billing:** Entirely open-source and CC0 assets; deployable on Vercel free tier with no API keys or credit cards required.
- **Target Hardware:** Smooth 60 FPS on Apple Silicon (MacBook Air M4) and modern desktop browsers via WebGL2.
- **Any Location on Earth:** User selects a city/preset or enters `lat, lon` coordinates (defaulting to Berhampur, Odisha, India + iconic global presets).
- **Street-Level Visual Fidelity:** Real asphalt roughness/normal maps, procedural building facades, dynamic directional sun shadows, atmospheric fog, and speed-reactive post-processing.

## 3. Core Features
1. **Location Selector & Caching:**
   - Preset locations (e.g., Berhampur City Center, Tokyo Shibuya, London Soho, NYC Lower Manhattan) + custom `lat, lon` input.
   - Fetch real road vectors and building footprints via OpenStreetMap Overpass API.
   - Cache fetched city JSON in `IndexedDB` so reloads are instant and public Overpass servers are never spammed.
2. **Procedural 3D City Generator:**
   - Convert geographic coordinates (`lat, lon`) to local flat tangent-plane metric coordinates (`X, Z` in meters).
   - Generate smooth road ribbons with width determined by OSM `highway` tag (`primary`, `secondary`, `residential`, `trunk`).
   - Extrude building footprints using OSM `height` / `building:levels` tags (with sensible randomized defaults when missing).
   - Procedural street props (streetlights, road markings/dashed centerlines, curbs) instanced via `InstancedMesh`.
3. **Bike Physics & Controls:**
   - Custom arcade-sim bike controller (more stable and responsive than raw two-wheel rigidbody physics) with acceleration, braking, handbrake drift, banking/leaning angle proportional to steering & speed, and wheel rotation.
   - Smooth chase camera with dynamic FOV boost at high speed, subtle banking tilt, and micro-shake.
   - Controls: `W/A/S/D` or Arrow keys, `Space` (brake/drift), `Shift` (boost/turbo), `R` (reset bike to nearest road), `C` (toggle camera: Chase / First-Person Handlebar).
4. **Realism & Atmosphere:**
   - PBR Asphalt & Concrete textures (CC0 from ambientCG/Poly Haven) with tiled UV mapping along road length.
   - Time-of-day toggle: Golden Hour, Noon, Night (with dynamic streetlamps + bike headlight spotlight).
   - Frosted-glass (dark-mode) minimal HUD: Speedometer (km/h), mini-map radar showing real road graph, compass, location badge, FPS toggle.

## 4. Phased Execution Plan
- **Phase 1: Core Scaffolding & 3D Scene** — Vite + React + TypeScript + React Three Fiber setup, flat ground plane, lighting, Sky/HDRI, Orbit/Chase camera, and a placeholder articulated bike mesh.
- **Phase 2: Real-World OSM Data Pipeline** — Overpass API client, `IndexedDB` cache, WGS84 → Local ENU (East-North-Up) meter projection, road ribbon geometry builder, and building extruder.
- **Phase 3: Bike Controller & Road Collision** — Smooth acceleration/steering/leaning controller, camera follow logic, road boundary/building collision detection (lightweight AABB/circle vs building polygons), and reset-to-road logic.
- **Phase 4: Street-Level Realism & Audio** — CC0 PBR textures (asphalt, concrete, building facades), instanced streetlights & dashed lane lines, dynamic sun/night lighting, and Web Audio API procedural engine synth (pitch scales with RPM/speed).
- **Phase 5: Frosted-Glass UI & Polish** — Location picker modal, HUD (speedometer, 2D canvas mini-map from OSM roads), loading progress overlay, mobile touch controls (optional).

## 5. Out of Scope (v1)
- Multiplayer / real-time traffic AI (can be added in v2).
- Photogrammetry / Google 3D Tiles integration.
- Backend database or user authentication.