import { del, get, set } from 'idb-keyval';
import type { GeoPoint } from './projection';

/**
 * Geographic node element returned by the Overpass API.
 */
export interface OsmNode extends GeoPoint {
  /** Unique OpenStreetMap node ID. */
  id: number;
}

/**
 * Way element (road centerline or building footprint) returned by the Overpass API.
 */
export interface OsmWay {
  /** Unique OpenStreetMap way ID. */
  id: number;
  /** Ordered list of node IDs referencing entries in the nodes collection. */
  nodes: number[];
  /** OpenStreetMap key/value tags attached to this way. */
  tags: Record<string, string>;
}

/**
 * JSON-serializable parsed OSM dataset stored in IndexedDB.
 */
export interface CachedOsmData {
  /** Map-like lookup of OSM node ID to node coordinates. */
  nodes: Record<number, OsmNode>;
  /** Filtered road ways matching navigable highway classes. */
  roadWays: OsmWay[];
  /** Filtered building footprint ways. */
  buildingWays: OsmWay[];
  /** Unix timestamp (ms) when this payload was fetched and cached. */
  fetchedAt: number;
}

/**
 * Builds the deterministic IndexedDB cache key for an OSM query area.
 *
 * Format: `openride_osm_${lat.toFixed(4)}_${lon.toFixed(4)}_${radius}`
 *
 * @param lat - Center latitude in decimal degrees.
 * @param lon - Center longitude in decimal degrees.
 * @param radius - Search radius in meters.
 * @returns Cache key string.
 */
export function getOsmCacheKey(lat: number, lon: number, radius: number): string {
  return `openride_osm_${lat.toFixed(4)}_${lon.toFixed(4)}_${radius}`;
}

/**
 * Retrieves a cached OSM JSON payload from IndexedDB.
 *
 * Fails gracefully on IndexedDB errors (such as private browsing restrictions
 * or unavailable storage) by logging a warning and returning `null` so callers
 * can fall back to a live Overpass request.
 *
 * @typeParam T - Expected cached payload type.
 * @param lat - Center latitude in decimal degrees.
 * @param lon - Center longitude in decimal degrees.
 * @param radius - Search radius in meters.
 * @returns The cached payload if present and readable, otherwise `null`.
 */
export async function getCachedOsm<T = CachedOsmData>(
  lat: number,
  lon: number,
  radius: number
): Promise<T | null> {
  const key = getOsmCacheKey(lat, lon, radius);
  try {
    const value = await get<T>(key);
    return value ?? null;
  } catch (error) {
    console.warn(`[OpenRide cache] Failed to read key "${key}" from IndexedDB:`, error);
    return null;
  }
}

/**
 * Persists a parsed OSM JSON payload into IndexedDB.
 *
 * Fails gracefully on IndexedDB errors (for example, quota exceeded or
 * unavailable storage) by logging a warning without throwing.
 *
 * @typeParam T - Payload type to store.
 * @param lat - Center latitude in decimal degrees.
 * @param lon - Center longitude in decimal degrees.
 * @param radius - Search radius in meters.
 * @param data - Parsed OSM payload to cache.
 */
export async function setCachedOsm<T = CachedOsmData>(
  lat: number,
  lon: number,
  radius: number,
  data: T
): Promise<void> {
  const key = getOsmCacheKey(lat, lon, radius);
  try {
    await set(key, data);
  } catch (error) {
    console.warn(`[OpenRide cache] Failed to write key "${key}" to IndexedDB:`, error);
  }
}

/**
 * Removes a cached OSM payload from IndexedDB.
 *
 * Fails gracefully on IndexedDB errors by logging a warning without throwing.
 *
 * @param lat - Center latitude in decimal degrees.
 * @param lon - Center longitude in decimal degrees.
 * @param radius - Search radius in meters.
 */
export async function deleteCachedOsm(
  lat: number,
  lon: number,
  radius: number
): Promise<void> {
  const key = getOsmCacheKey(lat, lon, radius);
  try {
    await del(key);
  } catch (error) {
    console.warn(`[OpenRide cache] Failed to delete key "${key}" from IndexedDB:`, error);
  }
}
