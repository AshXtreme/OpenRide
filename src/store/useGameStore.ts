import { create } from 'zustand';

/** Active camera rig mode. */
export type CameraMode = 'chase' | 'orbit';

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

  activeLocation: LocationPreset;
  setActiveLocation: (location: LocationPreset) => void;

  cityStatus: CityLoadStatus;
  cityStatusMessage: string;
  fromCache: boolean | null;
  roadCount: number;
  buildingCount: number;
  setCityStatus: (update: CityStatusUpdate) => void;
}

/**
 * Lightweight Zustand store for UI, location presets, and loading state.
 * Frame-rate-critical bike transforms stay in mutable refs inside R3F.
 */
export const useGameStore = create<GameStoreState>((set) => ({
  cameraMode: 'chase',
  setCameraMode: (cameraMode) => set({ cameraMode }),
  toggleCameraMode: () =>
    set((state) => ({
      cameraMode: state.cameraMode === 'chase' ? 'orbit' : 'chase',
    })),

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
}));
