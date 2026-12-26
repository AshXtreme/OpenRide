import {
  AlertCircle,
  Bike as BikeIcon,
  Camera,
  Database,
  Loader2,
  MapPin,
} from 'lucide-react';
import { Scene } from './components/canvas/Scene';
import { LOCATION_PRESETS, useGameStore } from './store/useGameStore';

/**
 * Minimal Phase 2 dark-mode frosted-glass application shell showing the active
 * city preset, OSM loading/cache status, and camera toggle hint.
 */
export function App() {
  const cameraMode = useGameStore((state) => state.cameraMode);
  const toggleCameraMode = useGameStore((state) => state.toggleCameraMode);

  const activeLocation = useGameStore((state) => state.activeLocation);
  const setActiveLocation = useGameStore((state) => state.setActiveLocation);
  const cityStatus = useGameStore((state) => state.cityStatus);
  const cityStatusMessage = useGameStore((state) => state.cityStatusMessage);
  const fromCache = useGameStore((state) => state.fromCache);
  const roadCount = useGameStore((state) => state.roadCount);
  const buildingCount = useGameStore((state) => state.buildingCount);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#0b0d12]">
      <Scene />

      {/* Top-left phase badge + OSM status */}
      <div className="pointer-events-none fixed left-5 top-5 flex flex-col items-start gap-2">
        <div className="flex items-center gap-2.5 rounded-full border border-white/15 bg-black/45 px-4 py-2 text-sm font-medium tracking-wide text-white/95 shadow-lg backdrop-blur-md">
          <BikeIcon className="h-4 w-4 text-amber-400" />
          <span>OpenRide &bull; Phase 2</span>
        </div>

        <div className="flex items-center gap-2 rounded-full border border-white/12 bg-black/45 px-3.5 py-1.5 text-xs text-white/85 shadow-lg backdrop-blur-md">
          {cityStatus === 'loading' && (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
          )}
          {cityStatus === 'loaded' && (
            <Database
              className={`h-3.5 w-3.5 ${
                fromCache ? 'text-emerald-400' : 'text-sky-400'
              }`}
            />
          )}
          {cityStatus === 'error' && (
            <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
          )}
          <span className="max-w-[260px] truncate">
            {cityStatusMessage || 'Initializing city...'}
          </span>
          {cityStatus === 'loaded' && (
            <span className="ml-1 border-l border-white/15 pl-2 text-[11px] text-white/60">
              {roadCount} roads &middot; {buildingCount} buildings
            </span>
          )}
        </div>
      </div>

      {/* Top-right compact location preset switcher */}
      <div className="fixed right-5 top-5 flex flex-col items-end gap-2">
        <div className="flex items-center gap-2 rounded-full border border-white/15 bg-black/45 px-3.5 py-1.5 text-xs text-white/90 shadow-lg backdrop-blur-md">
          <MapPin className="h-3.5 w-3.5 text-amber-400" />
          <label htmlFor="location-select" className="sr-only">
            Select location
          </label>
          <select
            id="location-select"
            value={activeLocation.id}
            onChange={(event) => {
              const next = LOCATION_PRESETS.find(
                (preset) => preset.id === event.target.value
              );
              if (next) {
                setActiveLocation(next);
              }
            }}
            className="cursor-pointer bg-transparent pr-1 text-xs font-medium text-white outline-none"
          >
            {LOCATION_PRESETS.map((preset) => (
              <option
                key={preset.id}
                value={preset.id}
                className="bg-[#11151d] text-white"
              >
                {preset.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Bottom-center camera toggle hint pill */}
      <button
        type="button"
        onClick={toggleCameraMode}
        className="fixed bottom-6 left-1/2 flex -translate-x-1/2 cursor-pointer items-center gap-2.5 rounded-full border border-white/15 bg-black/45 px-4 py-2 text-xs font-medium text-white/90 shadow-lg backdrop-blur-md transition hover:border-white/25 hover:bg-black/60"
      >
        <Camera className="h-3.5 w-3.5 text-amber-400" />
        <span>
          Press{' '}
          <kbd className="rounded border border-white/25 bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-white">
            C
          </kbd>{' '}
          to toggle Chase / Orbit Camera
        </span>
        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] uppercase tracking-wider text-amber-300">
          {cameraMode}
        </span>
      </button>
    </main>
  );
}

export default App;
