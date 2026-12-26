import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GeoProjector, LocalPoint } from '../osm/projection';
import type { OsmNode, OsmWay } from '../osm/overpass';

/** Average floor-to-floor height in meters when using `building:levels`. */
const METERS_PER_LEVEL = 3.5;

/** Minimum allowed building height in meters. */
const MIN_BUILDING_HEIGHT = 3;

/** Maximum allowed building height in meters. */
const MAX_BUILDING_HEIGHT = 180;

/** Minimum signed polygon area in square meters to avoid degenerate extrusions. */
const MIN_FOOTPRINT_AREA = 1.0;

/** Minimum spacing between consecutive footprint vertices in meters. */
const MIN_EDGE_LENGTH = 0.05;

/**
 * Bounding circle describing a building footprint on the horizontal XZ plane,
 * ready to insert into the 20m × 20m spatial hash grid in `collision.ts`.
 */
export interface BuildingBoundingCircle {
  /** OpenStreetMap way ID. */
  id: number;
  /** Center X coordinate in local meters. */
  x: number;
  /** Center Z coordinate in local meters. */
  z: number;
  /** Conservative bounding circle radius in meters on the XZ plane. */
  radius: number;
  /** Extruded building height in meters. */
  height: number;
}

/**
 * Options controlling merged building extrusion.
 */
export interface BuildingBuildOptions {
  /** Base Y elevation in meters where building foundations rest. Defaults to `0`. */
  baseElevation?: number;
  /** Bake subtle deterministic per-building vertex colors for visual variety in 1 draw call. Defaults to `true`. */
  bakeVertexColors?: boolean;
}

/**
 * Output of {@link buildBuildingGeometries}, containing a single merged
 * `BufferGeometry` for all buildings, collision circles, and a cleanup helper.
 */
export interface BuildingBuildResult {
  /** Single merged `BufferGeometry` for all buildings (1 draw call), or `null` when empty. */
  geometry: THREE.BufferGeometry | null;
  /** Number of building footprints successfully extruded and merged. */
  buildingCount: number;
  /** Bounding circles for O(1) spatial hash grid collision queries. */
  colliders: BuildingBoundingCircle[];
  /** Disposes the merged building `BufferGeometry`. */
  dispose: () => void;
}

/**
 * Deterministic hash mapping an OSM way ID to `[0, 1)`.
 */
function hashWayId(wayId: number): number {
  let h = wayId ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 0x100000000;
}

/**
 * Resolves building height in meters from OSM `height` / `building:levels` tags,
 * falling back to a deterministic seeded height in `[8, 18]` meters.
 */
export function resolveBuildingHeight(
  tags: Readonly<Record<string, string>>,
  wayId: number
): number {
  if (tags.height) {
    const parsed = Number.parseFloat(tags.height);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(Math.max(parsed, MIN_BUILDING_HEIGHT), MAX_BUILDING_HEIGHT);
    }
  }

  const levelsTag = tags['building:levels'];
  if (levelsTag) {
    const levels = Number.parseFloat(levelsTag);
    if (Number.isFinite(levels) && levels > 0) {
      return Math.min(
        Math.max(levels * METERS_PER_LEVEL, MIN_BUILDING_HEIGHT),
        MAX_BUILDING_HEIGHT
      );
    }
  }

  // Deterministic range [8m, 18m] so building skylines stay consistent across reloads.
  return 8 + hashWayId(wayId) * 10;
}

/**
 * Projects an OSM building way's node IDs into a sanitized open polygon ring
 * plus its horizontal footprint area in square meters.
 */
function extractFootprint(
  way: OsmWay,
  nodes: Map<number, OsmNode>,
  projector: GeoProjector
): { ring: LocalPoint[]; area: number } | null {
  const ring: LocalPoint[] = [];

  for (const nodeId of way.nodes) {
    const node = nodes.get(nodeId);
    if (!node) {
      continue;
    }
    const projected = projector.project(node.lat, node.lon);
    const prev = ring[ring.length - 1];
    if (
      prev &&
      Math.hypot(projected.x - prev.x, projected.z - prev.z) < MIN_EDGE_LENGTH
    ) {
      continue;
    }
    ring.push(projected);
  }

  // Strip duplicate closing vertex if the ring is explicitly closed.
  if (ring.length >= 2) {
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (Math.hypot(last.x - first.x, last.z - first.z) < MIN_EDGE_LENGTH) {
      ring.pop();
    }
  }

  if (ring.length < 3) {
    return null;
  }

  // Reject degenerate polygons using the shoelace area formula.
  let doubleArea = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    doubleArea += a.x * b.z - b.x * a.z;
  }

  const area = Math.abs(doubleArea) * 0.5;
  if (area < MIN_FOOTPRINT_AREA) {
    return null;
  }

  return { ring, area };
}

/**
 * Computes a conservative XZ bounding circle for a polygon ring.
 */
function computeBoundingCircle(
  id: number,
  ring: readonly LocalPoint[],
  height: number
): BuildingBoundingCircle {
  let sumX = 0;
  let sumZ = 0;
  for (const pt of ring) {
    sumX += pt.x;
    sumZ += pt.z;
  }
  const cx = sumX / ring.length;
  const cz = sumZ / ring.length;

  let maxRadius = 0;
  for (const pt of ring) {
    const dist = Math.hypot(pt.x - cx, pt.z - cz);
    if (dist > maxRadius) {
      maxRadius = dist;
    }
  }

  return { id, x: cx, z: cz, radius: maxRadius, height };
}

/**
 * Extrudes a 2D XZ footprint into an upright Three.js geometry whose base sits
 * at `baseElevation` and whose vertices match `(pt.x, y, pt.z)`.
 */
function extrudeFootprint(
  ring: readonly LocalPoint[],
  height: number,
  baseElevation: number,
  wayId: number,
  footprintArea: number,
  bakeVertexColors: boolean
): THREE.BufferGeometry {
  // Shape uses (x, -z) so rotating -Math.PI / 2 around X maps:
  // (x, -z, depth) -> (x, depth, z) directly matching world XZ coordinates.
  const shape = new THREE.Shape();
  shape.moveTo(ring[0].x, -ring[0].z);
  for (let i = 1; i < ring.length; i++) {
    shape.lineTo(ring[i].x, -ring[i].z);
  }
  shape.closePath();

  const extruded = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    steps: 1,
  });

  extruded.rotateX(-Math.PI / 2);
  if (baseElevation !== 0) {
    extruded.translate(0, baseElevation, 0);
  }

  const geometry = extruded.index ? extruded.toNonIndexed() : extruded;
  if (geometry !== extruded) {
    extruded.dispose();
  }

  if (!geometry.getAttribute('normal')) {
    geometry.computeVertexNormals();
  }

  if (bakeVertexColors) {
    const posAttr = geometry.getAttribute('position');
    const positionCount = posAttr.count;
    const colors = new Float32Array(positionCount * 3);
    const seed = hashWayId(wayId);
    const heightRatio = Math.min(height / 36, 1);
    const largeFootprintFactor = Math.min(footprintArea / 1200, 1);

    // Architectural palette driven by height & footprint:
    // - Low/small buildings: warmer plaster & sandstone
    // - Tall/large structures: slightly cooler glass & brushed concrete
    const baseShade = 0.64 + seed * 0.24 - largeFootprintFactor * 0.08;
    const warmth =
      (1 - heightRatio) * 0.065 -
      heightRatio * 0.055 +
      (hashWayId(wayId + 17) - 0.5) * 0.05;
    const roofTint = 0.9;

    const rBase = Math.min(Math.max(baseShade + warmth, 0.28), 0.98);
    const gBase = Math.min(Math.max(baseShade + warmth * 0.25, 0.28), 0.98);
    const bBase = Math.min(Math.max(baseShade - warmth * 0.85, 0.28), 0.98);

    const normalAttr = geometry.getAttribute('normal');
    for (let i = 0; i < positionCount; i++) {
      const base = i * 3;
      const isRoof = normalAttr ? normalAttr.getY(i) > 0.7 : false;
      const y = posAttr.getY(i);
      // Subtle ambient grounding near street level for depth.
      const groundAO = isRoof ? roofTint : 0.76 + Math.min(y / 14, 1) * 0.24;
      colors[base] = rBase * groundAO;
      colors[base + 1] = gBase * groundAO;
      colors[base + 2] = bBase * groundAO;
    }

    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  return geometry;
}

/**
 * Disposes the merged building `BufferGeometry` in a {@link BuildingBuildResult}.
 */
export function disposeBuildingGeometries(result: BuildingBuildResult): void {
  result.geometry?.dispose();
  result.geometry = null;
}

/**
 * Extrudes all OSM building footprints and merges them into a single
 * `BufferGeometry` (1 draw call) via `mergeGeometries`.
 *
 * Intermediate per-building geometries are disposed immediately after merging
 * to avoid leaking GPU or CPU memory on location switches.
 *
 * @param buildingWays - Filtered OSM ways tagged with `building`.
 * @param nodes - Lookup map of OSM node IDs to coordinates.
 * @param projector - Local tangent-plane coordinate projector.
 * @param options - Optional base elevation and vertex color baking settings.
 * @returns Merged geometry, bounding circles for collision, and a `dispose()` helper.
 */
export function buildBuildingGeometries(
  buildingWays: readonly OsmWay[],
  nodes: Map<number, OsmNode>,
  projector: GeoProjector,
  options: BuildingBuildOptions = {}
): BuildingBuildResult {
  const { baseElevation = 0, bakeVertexColors = true } = options;

  const extrudedGeometries: THREE.BufferGeometry[] = [];
  const colliders: BuildingBoundingCircle[] = [];

  try {
    for (const way of buildingWays) {
      const footprint = extractFootprint(way, nodes, projector);
      if (!footprint) {
        continue;
      }

      const height = resolveBuildingHeight(way.tags, way.id);
      const geometry = extrudeFootprint(
        footprint.ring,
        height,
        baseElevation,
        way.id,
        footprint.area,
        bakeVertexColors
      );
      extrudedGeometries.push(geometry);
      colliders.push(computeBoundingCircle(way.id, footprint.ring, height));
    }

    let merged: THREE.BufferGeometry | null = null;
    if (extrudedGeometries.length > 0) {
      merged = mergeGeometries(extrudedGeometries, false);
      if (!merged) {
        throw new Error('[OpenRide buildingBuilder] mergeGeometries failed.');
      }
      merged.computeBoundingBox();
      merged.computeBoundingSphere();
    }

    const result: BuildingBuildResult = {
      geometry: merged,
      buildingCount: colliders.length,
      colliders,
      dispose: () => disposeBuildingGeometries(result),
    };

    return result;
  } finally {
    // Always dispose intermediate extruded geometries after merging.
    for (const geometry of extrudedGeometries) {
      geometry.dispose();
    }
  }
}
