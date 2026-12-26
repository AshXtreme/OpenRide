import {
  deleteCachedOsm,
  getCachedOsm,
  setCachedOsm,
  type CachedOsmData,
  type OsmNode,
  type OsmWay,
} from './cache';

export type { CachedOsmData, OsmNode, OsmWay } from './cache';

/** Default Overpass query radius in meters. */
export const DEFAULT_OVERPASS_RADIUS = 800;

/** Default request timeout per Overpass mirror in milliseconds. */
export const DEFAULT_OVERPASS_TIMEOUT_MS = 25_000;

/** Ordered list of public Overpass API mirrors tried sequentially on failure. */
export const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
] as const;

/** Regex matching navigable OSM highway classes requested for OpenRide. */
const HIGHWAY_FILTER_REGEX =
  'motorway|trunk|primary|secondary|tertiary|residential|unclassified';

/**
 * Raw OSM node element as returned by Overpass JSON responses.
 */
export interface OverpassRawNode {
  type: 'node';
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
}

/**
 * Raw OSM way element as returned by Overpass JSON responses.
 */
export interface OverpassRawWay {
  type: 'way';
  id: number;
  nodes: number[];
  tags?: Record<string, string>;
}

/**
 * Union of raw Overpass JSON element shapes handled by OpenRide.
 */
export type OverpassRawElement =
  | OverpassRawNode
  | OverpassRawWay
  | { type: string; id: number; [key: string]: unknown };

/**
 * Top-level JSON structure returned by the Overpass interpreter endpoint.
 */
export interface OverpassResponse {
  version?: number;
  generator?: string;
  elements: OverpassRawElement[];
}

/**
 * Parsed OpenStreetMap elements indexed for fast geometry generation.
 */
export interface OsmData {
  /** Lookup map from OSM node ID to geographic coordinates. */
  nodes: Map<number, OsmNode>;
  /** Road centerline ways matching the highway filter. */
  roadWays: OsmWay[];
  /** Building footprint ways tagged with `building`. */
  buildingWays: OsmWay[];
}

/**
 * Result returned by {@link fetchOsmData}, including whether it came from cache.
 */
export interface FetchOsmResult {
  /** Parsed OSM nodes, roads, and buildings. */
  data: OsmData;
  /** `true` if served from IndexedDB cache; `false` if fetched live. */
  fromCache: boolean;
}

/**
 * Options for customizing an Overpass fetch operation.
 */
export interface FetchOsmOptions {
  /** Query radius around `(lat, lon)` in meters. Defaults to `800`. */
  radius?: number;
  /** Timeout per mirror attempt in milliseconds. Defaults to `25000`. */
  timeoutMs?: number;
  /** Skip reading from IndexedDB cache (still writes successful live responses). */
  skipCache?: boolean;
  /** Override the ordered list of Overpass interpreter mirror URLs. */
  mirrors?: readonly string[];
  /** Optional external abort signal to cancel the fetch without retrying mirrors. */
  signal?: AbortSignal;
}

/**
 * Builds an Overpass QL query for roads and buildings within a circular radius
 * around the target WGS84 coordinate.
 *
 * @param lat - Center latitude in decimal degrees.
 * @param lon - Center longitude in decimal degrees.
 * @param radius - Search radius in meters. Defaults to {@link DEFAULT_OVERPASS_RADIUS}.
 * @param timeoutSeconds - Server-side Overpass query timeout in seconds. Defaults to `25`.
 * @returns Overpass QL query string ready to send to `/api/interpreter`.
 */
export function buildOverpassQuery(
  lat: number,
  lon: number,
  radius: number = DEFAULT_OVERPASS_RADIUS,
  timeoutSeconds: number = Math.ceil(DEFAULT_OVERPASS_TIMEOUT_MS / 1000)
): string {
  return `[out:json][timeout:${timeoutSeconds}];
(
  way["highway"~"${HIGHWAY_FILTER_REGEX}"](around:${radius},${lat},${lon});
  way["building"](around:${radius},${lat},${lon});
);
out body;
>;
out skel qt;`;
}

/**
 * Parses a raw Overpass JSON response into indexed nodes, road ways, and building ways.
 *
 * @param response - Raw JSON payload returned by an Overpass interpreter endpoint.
 * @returns Typed {@link OsmData} structure containing a `Map` of nodes and filtered way arrays.
 */
export function parseOverpassResponse(response: OverpassResponse): OsmData {
  const nodes = new Map<number, OsmNode>();
  const roadWays: OsmWay[] = [];
  const buildingWays: OsmWay[] = [];

  for (const element of response.elements) {
    if (
      element.type === 'node' &&
      'lat' in element &&
      'lon' in element &&
      typeof element.lat === 'number' &&
      typeof element.lon === 'number'
    ) {
      nodes.set(element.id, {
        id: element.id,
        lat: element.lat,
        lon: element.lon,
      });
      continue;
    }

    if (element.type === 'way' && 'nodes' in element && Array.isArray(element.nodes)) {
      const rawTags = 'tags' in element ? element.tags : undefined;
      const tags =
        rawTags && typeof rawTags === 'object'
          ? (rawTags as Record<string, string>)
          : {};
      const way: OsmWay = {
        id: element.id,
        nodes: element.nodes as number[],
        tags,
      };

      if (tags.highway) {
        roadWays.push(way);
      }
      if (tags.building) {
        buildingWays.push(way);
      }
    }
  }

  return { nodes, roadWays, buildingWays };
}

/**
 * Converts parsed {@link OsmData} into a JSON-serializable payload for IndexedDB storage.
 */
function serializeOsmData(data: OsmData): CachedOsmData {
  const nodes: Record<number, OsmNode> = {};
  for (const [id, node] of data.nodes) {
    nodes[id] = node;
  }

  return {
    nodes,
    roadWays: data.roadWays,
    buildingWays: data.buildingWays,
    fetchedAt: Date.now(),
  };
}

/**
 * Reconstructs {@link OsmData} (with a `Map` of nodes) from a cached JSON payload.
 */
function deserializeOsmData(cached: CachedOsmData): OsmData {
  const nodes = new Map<number, OsmNode>();
  for (const node of Object.values(cached.nodes)) {
    nodes.set(node.id, node);
  }

  return {
    nodes,
    roadWays: cached.roadWays,
    buildingWays: cached.buildingWays,
  };
}

/**
 * Validates that a value read from IndexedDB matches {@link CachedOsmData}.
 */
function isValidCachedOsmData(value: unknown): value is CachedOsmData {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.nodes === 'object' &&
    candidate.nodes !== null &&
    Array.isArray(candidate.roadWays) &&
    Array.isArray(candidate.buildingWays)
  );
}

/**
 * Fetches Overpass JSON from a single mirror URL with an `AbortController` timeout.
 */
async function fetchFromMirror(
  mirrorUrl: string,
  query: string,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<OverpassResponse> {
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      throw externalSignal.reason ?? new Error('Overpass fetch aborted by caller.');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(`Overpass request timed out after ${timeoutMs}ms.`));
  }, timeoutMs);

  try {
    const response = await fetch(mirrorUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
    }

    const json = (await response.json()) as OverpassResponse;
    if (!json || !Array.isArray(json.elements)) {
      throw new Error('Malformed Overpass response: missing elements array.');
    }

    return json;
  } catch (error) {
    if (timedOut) {
      throw new Error(`Timed out after ${timeoutMs}ms`);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * Loads road and building OSM data for a circular area around `(lat, lon)`.
 *
 * Strategy:
 * 1. Checks IndexedDB via {@link getCachedOsm}; returns `{ data, fromCache: true }` on hit.
 * 2. Builds an Overpass QL query for navigable highways and buildings.
 * 3. Tries each mirror in {@link OVERPASS_MIRRORS} sequentially with an `AbortController`
 *    timeout, falling back to the next mirror on timeout, network error, or non-OK status.
 * 4. Parses the response into indexed `nodes` (`Map`), `roadWays`, and `buildingWays`,
 *    caches it in IndexedDB, and returns `{ data, fromCache: false }`.
 *
 * @param lat - Center latitude in decimal degrees.
 * @param lon - Center longitude in decimal degrees.
 * @param options - Optional radius, timeout, cache, mirror, and abort settings.
 * @returns Parsed OSM dataset and cache-hit indicator.
 * @throws {Error} If every configured Overpass mirror fails or the caller aborts the request.
 */
export async function fetchOsmData(
  lat: number,
  lon: number,
  options: FetchOsmOptions = {}
): Promise<FetchOsmResult> {
  const {
    radius = DEFAULT_OVERPASS_RADIUS,
    timeoutMs = DEFAULT_OVERPASS_TIMEOUT_MS,
    skipCache = false,
    mirrors = OVERPASS_MIRRORS,
    signal,
  } = options;

  if (!skipCache) {
    const cached = await getCachedOsm(lat, lon, radius);
    if (cached !== null) {
      if (isValidCachedOsmData(cached)) {
        return { data: deserializeOsmData(cached), fromCache: true };
      }
      console.warn('[OpenRide overpass] Ignoring malformed cached OSM payload.');
      await deleteCachedOsm(lat, lon, radius);
    }
  }

  const query = buildOverpassQuery(lat, lon, radius, Math.ceil(timeoutMs / 1000));
  const errors: string[] = [];
  let lastError: unknown;

  for (const mirrorUrl of mirrors) {
    try {
      const raw = await fetchFromMirror(mirrorUrl, query, timeoutMs, signal);
      const data = parseOverpassResponse(raw);
      await setCachedOsm(lat, lon, radius, serializeOsmData(data));
      return { data, fromCache: false };
    } catch (error) {
      if (signal?.aborted) {
        throw error;
      }
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`${mirrorUrl}: ${message}`);
      console.warn(`[OpenRide overpass] Mirror failed (${mirrorUrl}): ${message}`);
    }
  }

  throw new Error(
    `Failed to fetch OSM data from all Overpass mirrors. ${errors.join(' | ')}`,
    { cause: lastError }
  );
}
