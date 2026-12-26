import {
  AlertCircle,
  Bike as BikeIcon,
  Camera,
  Compass,
  Database,
  Gauge,
  Loader2,
  MapPin,
  Moon,
  Sun,
  Sunset,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Scene } from './components/canvas/Scene';
import {
  LOCATION_PRESETS,
  useGameStore,
  type TimeOfDay,
} from './store/useGameStore';

const TIME_OPTIONS: readonly {
  id: TimeOfDay;
  label: string;
  Icon: typeof Sunset;
}[] = [
  { id: 'golden', label: 'Golden', Icon: Sunset },
  { id: 'noon', label: 'Noon', Icon: Sun },
  { id: 'night', label: 'Night', Icon: Moon },
];

/**
 * Phase 4 dark-mode frosted-glass shell with time-of-day selector, audio mute
 * toggle, location presets, OSM status badge, and throttled (~12 Hz) telemetry.
 */
export function App() {
  const cameraMode = useGameStore((state) => state.cameraMode);
  const toggleCameraMode = useGameStore((state) => state.toggleCameraMode);

  const timeOfDay = useGameStore((state) => state.timeOfDay);
  const setTimeOfDay = useGameStore((state) => state.setTimeOfDay);

  const isMuted = useGameStore((state) => state.isMuted);
  const toggleMute = useGameStore((state) => state.toggleMute);

  const activeLocation = useGameStore((state) => state.activeLocation);
  const setActiveLocation = useGameStore((state) => state.setActiveLocation);
  const cityStatus = useGameStore((state) => state.cityStatus);
  const cityStatusMessage = useGameStore((state) => state.cityStatusMessage);
  const fromCache = useGameStore((state) => state.fromCache);
  const roadCount = useGameStore((state) => state.roadCount);
  const buildingCount = useGameStore((state) => state.buildingCount);

  const speedKmh = useGameStore((state) => state.speedKmh);
  const headingDeg = useGameStore((state) => state.headingDeg);
  const isBoosting = useGameStore((state) => state.isBoosting);
  const isDrifting = useGameStore((state) => state.isDrifting);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#0b0d12]">
      <Scene />

      {/* Top-left phase badge + OSM status + Time of Day + Audio */}
      <div className="fixed left-5 top-5 flex flex-col items-start gap-2">
        <div className="flex items-center gap-2">
          <div className="pointer-events-none flex items-center gap-2.5 rounded-full border border-white/15 bg-black/45 px-4 py-2 text-sm font-medium tracking-wide text-white/95 shadow-lg backdrop-blur-md">
            <BikeIcon className="h-4 w-4 text-amber-400" />
            <span>OpenRide &bull; Phase 4</span>
          </div>

          {/* Audio mute toggle */}
          <button
            type="button"
            onClick={toggleMute}
            aria-label={isMuted ? 'Unmute engine audio' : 'Mute engine audio'}
            title={isMuted ? 'Unmute (M)' : 'Mute (M)'}
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/45 text-white/85 shadow-lg backdrop-blur-md transition hover:border-white/25 hover:bg-black/60"
          >
            {isMuted ? (
              <VolumeX className="h-4 w-4 text-white/55" />
            ) : (
              <Volume2 className="h-4 w-4 text-amber-400" />
            )}
          </button>
        </div>

        {/* Time-of-day segmented toggle */}
        <div
          role="group"
          aria-label="Time of day"
          className="flex items-center gap-1 rounded-full border border-white/15 bg-black/45 p-1 text-xs shadow-lg backdrop-blur-md"
        >
          {TIME_OPTIONS.map(({ id, label, Icon }) => {
            const active = timeOfDay === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTimeOfDay(id)}
                className={`flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 font-medium transition ${
                  active
                    ? 'bg-white/15 text-amber-300'
                    : 'text-white/65 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* OSM loading/cache status pill */}
        <div className="pointer-events-none flex items-center gap-2 rounded-full border border-white/12 bg-black/45 px-3.5 py-1.5 text-xs text-white/85 shadow-lg backdrop-blur-md">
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

      {/* Top-right location preset switcher + throttled telemetry readout */}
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

        <div className="pointer-events-none flex items-center gap-3 rounded-full border border-white/12 bg-black/45 px-3.5 py-1.5 text-xs text-white/90 shadow-lg backdrop-blur-md">
          <span className="flex items-center gap-1.5 font-mono tabular-nums">
            <Gauge className="h-3.5 w-3.5 text-amber-400" />
            <span className="text-sm font-semibold text-white">{speedKmh}</span>
            <span className="text-[10px] uppercase text-white/60">km/h</span>
          </span>
          <span className="h-3.5 w-px bg-white/15" />
          <span className="flex items-center gap-1 font-mono tabular-nums">
            <Compass className="h-3.5 w-3.5 text-sky-400" />
            <span>{headingDeg}&deg;</span>
          </span>
          {isBoosting && (
            <span className="rounded-full bg-amber-500/25 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
              Boost
            </span>
          )}
          {isDrifting && (
            <span className="rounded-full bg-rose-500/25 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-rose-300">
              Drift
            </span>
          )}
        </div>
      </div>

      {/* Bottom-center controls & camera mode pill */}
      <button
        type="button"
        onClick={toggleCameraMode}
        className="fixed bottom-6 left-1/2 flex -translate-x-1/2 cursor-pointer items-center gap-2.5 rounded-full border border-white/15 bg-black/45 px-4 py-2 text-xs font-medium text-white/90 shadow-lg backdrop-blur-md transition hover:border-white/25 hover:bg-black/60"
      >
        <span className="hidden items-center gap-1.5 sm:flex">
          <kbd className="rounded border border-white/20 bg-white/10 px-1.5 py-0.5 font-mono text-[10px]">
            WASD
          </kbd>
          <span className="text-white/60">Ride</span>
          <kbd className="ml-1 rounded border border-white/20 bg-white/10 px-1.5 py-0.5 font-mono text-[10px]">
            Space
          </kbd>
          <span className="text-white/60">Drift</span>
          <kbd className="ml-1 rounded border border-white/20 bg-white/10 px-1.5 py-0.5 font-mono text-[10px]">
            Shift
          </kbd>
          <span className="text-white/60">Boost</span>
          <kbd className="ml-1 rounded border border-white/20 bg-white/10 px-1.5 py-0.5 font-mono text-[10px]">
            R
          </kbd>
          <span className="text-white/60">Reset</span>
          <kbd className="ml-1 rounded border border-white/20 bg-white/10 px-1.5 py-0.5 font-mono text-[10px]">
            M
          </kbd>
          <span className="text-white/60">Audio</span>
        </span>
        <span className="hidden h-3.5 w-px bg-white/15 sm:block" />
        <Camera className="h-3.5 w-3.5 text-amber-400" />
        <kbd className="rounded border border-white/25 bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-white">
          C
        </kbd>
        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] uppercase tracking-wider text-amber-300">
          {cameraMode}
        </span>
      </button>
    </main>
  );
}

export default App;
