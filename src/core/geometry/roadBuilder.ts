import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GeoProjector, LocalPoint } from '../osm/projection';
import type { OsmNode, OsmWay } from '../osm/overpass';

/**
 * Grouped road surface material classes used to minimize WebGL draw calls.
 * All ways sharing a material type are merged into a single `BufferGeometry`.
 */
export type RoadMaterialType = 'asphalt' | 'concrete' | 'cobblestone';

/**
 * Default road widths in meters keyed by OpenStreetMap `highway` tag.
 */
const HIGHWAY_WIDTH_METERS: Readonly<Record<string, number>> = {
  motorway: 12,
  trunk: 12,
  primary: 10,
  secondary: 8,
  tertiary: 7,
  unclassified: 5.5,
  residential: 5.5,
};

/** Default fallback road width in meters when `highway` tag is unrecognized. */
const DEFAULT_ROAD_WIDTH = 6;

/** Minimum consecutive vertex spacing in meters to avoid degenerate segments. */
const MIN_SEGMENT_LENGTH = 0.1;

/** Clamp applied to corner miter scale so sharp hairpins do not spike outward. */
const MAX_MITER_SCALE = 2.0;

/**
 * Projected metadata for a single road centerline, reusable by prop placement
 * and the 2D mini-map radar.
 */
export interface BuiltRoadSegment {
  /** OpenStreetMap way ID. */
  id: number;
  /** OpenStreetMap `highway` tag value. */
  highway: string;
  /** Resolved road material bucket. */
  materialType: RoadMaterialType;
  /** Full carriageway width in meters. */
  width: number;
  /** Projected local tangent-plane centerline points (`+X` East, `-Z` North). */
  points: LocalPoint[];
}

/**
 * Options controlling merged road ribbon generation.
 */
export interface RoadBuildOptions {
  /** Vertical offset in meters above `y = 0` to prevent z-fighting. Defaults to `0.02`. */
  elevation?: number;
  /** Longitudinal distance in meters per single UV `V` tile repeat. Defaults to `8`. */
  uvTileLength?: number;
}

/**
 * Output of {@link buildRoadGeometries}, providing one merged `BufferGeometry`
 * per material class plus a cleanup method to prevent GPU memory leaks.
 */
export interface RoadBuildResult {
  /** Merged `BufferGeometry` per road material type (1 draw call per material). */
  geometries: Partial<Record<RoadMaterialType, THREE.BufferGeometry>>;
  /** Number of road ways included in the merged buffers. */
  roadCount: number;
  /** Projected road centerlines for downstream lane markings, lamps, and minimap. */
  segments: BuiltRoadSegment[];
  /** Disposes every merged `BufferGeometry` created by this build. */
  dispose: () => void;
}

/**
 * Determines the road surface material bucket from OSM way tags.
 * Defaults to `'asphalt'` so typical city extracts render in 1 draw call.
 */
export function resolveRoadMaterialType(
  tags: Readonly<Record<string, string>>
): RoadMaterialType {
  const surface = tags.surface?.toLowerCase();
  if (surface === 'concrete' || surface === 'concrete:plates') {
    return 'concrete';
  }
  if (
    surface === 'cobblestone' ||
    surface === 'sett' ||
    surface === 'paving_stones'
  ) {
    return 'cobblestone';
  }
  return 'asphalt';
}

/**
 * Computes carriageway width in meters from OSM `width` or `highway` tags.
 */
export function resolveRoadWidth(tags: Readonly<Record<string, string>>): number {
  if (tags.width) {
    const parsed = Number.parseFloat(tags.width);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(Math.max(parsed, 3), 24);
    }
  }
  const highway = tags.highway?.toLowerCase() ?? '';
  return HIGHWAY_WIDTH_METERS[highway] ?? DEFAULT_ROAD_WIDTH;
}

/**
 * Projects a way's node IDs to deduplicated local meter points.
 */
function projectWayPoints(
  way: OsmWay,
  nodes: Map<number, OsmNode>,
  projector: GeoProjector
): LocalPoint[] {
  const points: LocalPoint[] = [];

  for (const nodeId of way.nodes) {
    const node = nodes.get(nodeId);
    if (!node) {
      continue;
    }
    const projected = projector.project(node.lat, node.lon);
    const prev = points[points.length - 1];
    if (
      prev &&
      Math.hypot(projected.x - prev.x, projected.z - prev.z) < MIN_SEGMENT_LENGTH
    ) {
      continue;
    }
    points.push(projected);
  }

  return points;
}

/**
 * Creates a flat upward-facing (`+Y`) indexed ribbon `BufferGeometry` along a polyline.
 */
function createRibbonGeometry(
  points: readonly LocalPoint[],
  width: number,
  elevation: number,
  uvTileLength: number
): THREE.BufferGeometry {
  const count = points.length;
  const halfWidth = width * 0.5;

  const positions = new Float32Array(count * 2 * 3);
  const normals = new Float32Array(count * 2 * 3);
  const uvs = new Float32Array(count * 2 * 2);
  const indices = new Uint32Array((count - 1) * 6);

  let cumulativeDistance = 0;

  for (let i = 0; i < count; i++) {
    const curr = points[i];
    const prev = i > 0 ? points[i - 1] : null;
    const next = i < count - 1 ? points[i + 1] : null;

    if (prev) {
      cumulativeDistance += Math.hypot(curr.x - prev.x, curr.z - prev.z);
    }

    // Compute right-hand perpendicular normal on XZ plane for forward tangent (tx, 0, tz):
    // R = T x Up = (-tz, 0, tx). For North (0, 0, -1), R = (+1, 0, 0) East.
    let nx = 0;
    let nz = 0;

    if (prev && next) {
      const dx1 = curr.x - prev.x;
      const dz1 = curr.z - prev.z;
      const len1 = Math.hypot(dx1, dz1) || 1;
      const r1x = -dz1 / len1;
      const r1z = dx1 / len1;

      const dx2 = next.x - curr.x;
      const dz2 = next.z - curr.z;
      const len2 = Math.hypot(dx2, dz2) || 1;
      const r2x = -dz2 / len2;
      const r2z = dx2 / len2;

      const mx = r1x + r2x;
      const mz = r1z + r2z;
      const mLen = Math.hypot(mx, mz);

      if (mLen > 1e-4) {
        const unitMx = mx / mLen;
        const unitMz = mz / mLen;
        const dot = unitMx * r1x + unitMz * r1z;
        const scale =
          Math.abs(dot) > 1e-4
            ? Math.min(1 / dot, MAX_MITER_SCALE)
            : 1;
        nx = unitMx * scale;
        nz = unitMz * scale;
      } else {
        nx = r1x;
        nz = r1z;
      }
    } else {
      const dx = next ? next.x - curr.x : curr.x - prev!.x;
      const dz = next ? next.z - curr.z : curr.z - prev!.z;
      const len = Math.hypot(dx, dz) || 1;
      nx = -dz / len;
      nz = dx / len;
    }

    const leftX = curr.x - nx * halfWidth;
    const leftZ = curr.z - nz * halfWidth;
    const rightX = curr.x + nx * halfWidth;
    const rightZ = curr.z + nz * halfWidth;

    const vBase = i * 6;
    positions[vBase] = leftX;
    positions[vBase + 1] = elevation;
    positions[vBase + 2] = leftZ;
    positions[vBase + 3] = rightX;
    positions[vBase + 4] = elevation;
    positions[vBase + 5] = rightZ;

    normals[vBase] = 0;
    normals[vBase + 1] = 1;
    normals[vBase + 2] = 0;
    normals[vBase + 3] = 0;
    normals[vBase + 4] = 1;
    normals[vBase + 5] = 0;

    const vCoord = cumulativeDistance / uvTileLength;
    const uvBase = i * 4;
    uvs[uvBase] = 0;
    uvs[uvBase + 1] = vCoord;
    uvs[uvBase + 2] = 1;
    uvs[uvBase + 3] = vCoord;

    if (i < count - 1) {
      const iBase = i * 6;
      const l0 = i * 2;
      const r0 = l0 + 1;
      const l1 = l0 + 2;
      const r1 = l0 + 3;

      // Counter-clockwise winding when viewed from +Y so face normals point upward.
      indices[iBase] = l0;
      indices[iBase + 1] = r0;
      indices[iBase + 2] = l1;
      indices[iBase + 3] = r0;
      indices[iBase + 4] = r1;
      indices[iBase + 5] = l1;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.Uint32BufferAttribute(indices, 1));
  return geometry;
}

/**
 * Disposes all merged road `BufferGeometry` objects in a {@link RoadBuildResult}.
 */
export function disposeRoadGeometries(result: RoadBuildResult): void {
  for (const geometry of Object.values(result.geometries)) {
    geometry?.dispose();
  }
}

/**
 * Builds merged flat road ribbon geometries grouped by material class.
 *
 * All roads sharing a {@link RoadMaterialType} are merged into a single
 * `BufferGeometry` via `mergeGeometries` (1 draw call per material type).
 * Intermediate per-way geometries are disposed immediately after merging.
 *
 * @param roadWays - Filtered OSM highway ways from Overpass.
 * @param nodes - Lookup map of OSM node IDs to coordinates.
 * @param projector - Local tangent-plane coordinate projector.
 * @param options - Optional ribbon elevation and UV tiling configuration.
 * @returns Merged geometries, projected centerline segments, and a `dispose()` helper.
 */
export function buildRoadGeometries(
  roadWays: readonly OsmWay[],
  nodes: Map<number, OsmNode>,
  projector: GeoProjector,
  options: RoadBuildOptions = {}
): RoadBuildResult {
  const { elevation = 0.02, uvTileLength = 8 } = options;

  const buckets: Record<RoadMaterialType, THREE.BufferGeometry[]> = {
    asphalt: [],
    concrete: [],
    cobblestone: [],
  };
  const segments: BuiltRoadSegment[] = [];

  try {
    for (const way of roadWays) {
      const points = projectWayPoints(way, nodes, projector);
      if (points.length < 2) {
        continue;
      }

      const highway = way.tags.highway ?? 'unclassified';
      const materialType = resolveRoadMaterialType(way.tags);
      const width = resolveRoadWidth(way.tags);

      const ribbon = createRibbonGeometry(points, width, elevation, uvTileLength);
      buckets[materialType].push(ribbon);
      segments.push({ id: way.id, highway, materialType, width, points });
    }

    const geometries: Partial<Record<RoadMaterialType, THREE.BufferGeometry>> = {};

    (Object.keys(buckets) as RoadMaterialType[]).forEach((materialType) => {
      const list = buckets[materialType];
      if (list.length === 0) {
        return;
      }

      const merged = mergeGeometries(list, false);
      if (!merged) {
        throw new Error(
          `[OpenRide roadBuilder] mergeGeometries failed for material "${materialType}".`
        );
      }

      merged.computeBoundingBox();
      merged.computeBoundingSphere();
      geometries[materialType] = merged;
    });

    const result: RoadBuildResult = {
      geometries,
      roadCount: segments.length,
      segments,
      dispose: () => disposeRoadGeometries(result),
    };

    return result;
  } finally {
    // Always dispose intermediate per-way geometries to avoid memory leaks.
    for (const list of Object.values(buckets)) {
      for (const geometry of list) {
        geometry.dispose();
      }
    }
  }
}
