import { create } from 'zustand';
import { engineSound } from '../core/audio/engineSound';

/** Active camera rig mode cycled with the `C` key. */
export type CameraMode = 'chase' | 'fpv' | 'orbit';

/** Atmospheric lighting and sky preset. */
export type TimeOfDay = 'golden' | 'noon' | 'night';

/** Lifecycle status for fetching and building the active OSM city. */
export type CityLoadStatus = 'idle' | 'loading' | 'loaded' | 'error';

/** Preconfigured real-world city location anchored for OSM fetching. */
export interface LocationPreset {
  id: string;
  name: string;
  region: string;
  lat: number;
  lon: number;
  radius: number;
}

/** Throttled (~12 Hz) bike display metrics synced from mutable physics refs. */
export interface BikeTelemetry {
  speedKmh: number;
  headingDeg: number;
  bikeX: number;
  bikeZ: number;
  isBoosting: boolean;
  isDrifting: boolean;
}

/**
 * Default OpenRide location presets, starting with Berhampur City Center.
 */
export const LOCATION_PRESETS: readonly LocationPreset[] = [
  {
    id: 'berhampur',
    name: 'Berhampur City Center',
    region: 'Odisha, India',
    lat: 19.315,
    lon: 84.7941,
    radius: 800,
  },
  {
    id: 'tokyo-shibuya',
    name: 'Tokyo Shibuya',
    region: 'Japan',
    lat: 35.6595,
    lon: 139.7004,
    radius: 800,
  },
  {
    id: 'london-soho',
    name: 'London Soho',
    region: 'United Kingdom',
    lat: 51.5137,
    lon: -0.1337,
    radius: 800,
  },
  {
    id: 'nyc-lower-manhattan',
    name: 'NYC Lower Manhattan',
    region: 'United States',
    lat: 40.7128,
    lon: -74.006,
    radius: 800,
  },
] as const;

const CAMERA_CYCLE: Readonly<Record<CameraMode, CameraMode>> = {
  chase: 'fpv',
  fpv: 'orbit',
  orbit: 'chase',
};

const TIME_OF_DAY_CYCLE: Readonly<Record<TimeOfDay, TimeOfDay>> = {
  golden: 'noon',
  noon: 'night',
  night: 'golden',
};

interface CityStatusUpdate {
  status: CityLoadStatus;
  message: string;
  fromCache?: boolean | null;
  roadCount?: number;
  buildingCount?: number;
}

interface GameStoreState {
  cameraMode: CameraMode;
  setCameraMode: (mode: CameraMode) => void;
  toggleCameraMode: () => void;

  timeOfDay: TimeOfDay;
  setTimeOfDay: (mode: TimeOfDay) => void;
  cycleTimeOfDay: () => void;

  isMuted: boolean;
  setMuted: (muted: boolean) => void;
  toggleMute: () => void;

  activeLocation: LocationPreset;
  setActiveLocation: (location: LocationPreset) => void;

  cityStatus: CityLoadStatus;
  cityStatusMessage: string;
  fromCache: boolean | null;
  roadCount: number;
  buildingCount: number;
  setCityStatus: (update: CityStatusUpdate) => void;

  speedKmh: number;
  headingDeg: number;
  bikeX: number;
  bikeZ: number;
  isBoosting: boolean;
  isDrifting: boolean;
  updateTelemetry: (telemetry: BikeTelemetry) => void;
}

/**
 * Lightweight Zustand store for UI, location presets, lighting, audio mute,
 * loading state, and throttled (~12 Hz) display telemetry.
 */
export const useGameStore = create<GameStoreState>((set) => ({
  cameraMode: 'chase',
  setCameraMode: (cameraMode) => set({ cameraMode }),
  toggleCameraMode: () =>
    set((state) => ({
      cameraMode: CAMERA_CYCLE[state.cameraMode],
    })),

  timeOfDay: 'golden',
  setTimeOfDay: (timeOfDay) => set({ timeOfDay }),
  cycleTimeOfDay: () =>
    set((state) => ({
      timeOfDay: TIME_OF_DAY_CYCLE[state.timeOfDay],
    })),

  isMuted: false,
  setMuted: (isMuted) => {
    engineSound.setMuted(isMuted);
    if (!isMuted) {
      engineSound.unlock();
    }
    set({ isMuted });
  },
  toggleMute: () =>
    set((state) => {
      const nextMuted = !state.isMuted;
      engineSound.setMuted(nextMuted);
      if (!nextMuted) {
        engineSound.unlock();
      }
      return { isMuted: nextMuted };
    }),

  activeLocation: LOCATION_PRESETS[0],
  setActiveLocation: (activeLocation) =>
    set({
      activeLocation,
      cityStatus: 'loading',
      cityStatusMessage: 'Fetching OSM data...',
      fromCache: null,
    }),

  cityStatus: 'idle',
  cityStatusMessage: '',
  fromCache: null,
  roadCount: 0,
  buildingCount: 0,
  setCityStatus: ({ status, message, fromCache, roadCount, buildingCount }) =>
    set((state) => ({
      cityStatus: status,
      cityStatusMessage: message,
      fromCache: fromCache !== undefined ? fromCache : state.fromCache,
      roadCount: roadCount !== undefined ? roadCount : state.roadCount,
      buildingCount:
        buildingCount !== undefined ? buildingCount : state.buildingCount,
    })),

  speedKmh: 0,
  headingDeg: 0,
  bikeX: 0,
  bikeZ: 0,
  isBoosting: false,
  isDrifting: false,
  updateTelemetry: (telemetry) => set(telemetry),
}));
