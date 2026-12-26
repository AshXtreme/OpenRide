# System Architecture: OpenRide

## 1. Tech Stack
- **Framework:** React 19 + TypeScript + Vite
- **3D Engine:** Three.js + `@react-three/fiber` + `@react-three/drei`
- **Post-Processing:** `@react-three/postprocessing` (Bloom for headlights/streetlights, ToneMapping ACESFilmic)
- **State Management:** Zustand (lightweight, non-React-rerendering refs for 60 FPS game loop)
- **Styling:** Tailwind CSS (dark-mode frosted glass / liquid glass HUD)
- **Data Layer:** OpenStreetMap Overpass API + `idb-keyval` (IndexedDB caching)
- **Audio:** Native Web Audio API (procedural motorcycle engine oscillator + wind noise filter)
- **Deployment:** Vercel (static SPA)

## 2. Directory Structure
```text
openride/
├── src/
│   ├── components/
│   │   ├── canvas/
│   │   │   ├── Scene.tsx             # Main R3F Canvas, lighting, fog, post-processing
│   │   │   ├── CityMesh.tsx          # Renders roads, sidewalks, buildings, instanced props
│   │   │   ├── Bike.tsx              # Bike mesh, wheel/fork animations, headlight, lean rig
│   │   │   └── ChaseCamera.tsx       # Spring-damped chase & FPV camera with dynamic FOV
│   │   └── ui/
│   │       ├── Hud.tsx               # Speedometer, gear, time-of-day toggle, controls hint
│   │       ├── MiniMap.tsx           # 2D HTML5 Canvas radar drawn from cached OSM roads
│   │       └── LocationPicker.tsx    # Preset selector & custom lat/lon loader modal
│   ├── core/
│   │   ├── osm/
│   │   │   ├── overpass.ts           # Overpass QL query builder & fetcher with fallback mirrors
│   │   │   ├── cache.ts              # IndexedDB read/write wrapper
│   │   │   └── projection.ts         # WGS84 (lat, lon) <-> Local ENU meters conversion
│   │   ├── geometry/
│   │   │   ├── roadBuilder.ts        # Converts OSM Way nodes into flat ribbon BufferGeometry
│   │   │   ├── buildingBuilder.ts    # Extrudes OSM Polygon footprints into 3D meshes
│   │   │   └── propsBuilder.ts       # Computes transforms for InstancedMesh streetlights/trees
│   │   ├── physics/
│   │   │   ├── bikeController.ts     # Arcade-sim kinematic bike physics (speed, lean, drag)
│   │   │   └── collision.ts          # Spatial grid + 2D polygon/segment collision against buildings
│   │   └── audio/
│   │       └── engineSound.ts        # Web Audio procedural RPM sound generator
│   ├── store/
│   │   └── useGameStore.ts           # Zustand store (location, loading state, HUD metrics, settings)
│   └── App.tsx
├── PRD.md
└── ARCHITECTURE.mds