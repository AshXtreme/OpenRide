import * as THREE from 'three';
import type { BuiltRoadSegment } from './roadBuilder';

/** Default highway classes receiving dashed center lane markings. */
export const DEFAULT_LANE_MARKING_HIGHWAYS: readonly string[] = [
  'motorway',
  'trunk',
  'primary',
  'secondary',
];

/**
 * Shared physical dimensions for streetlamp poles and luminaire bulbs so
 * `propsBuilder.ts` and `CityMesh.tsx` align cleanly.
 */
export const STREET_LAMP_DIMENSIONS = {
  poleHeight: 6.2,
  armReach: 1.45,
  bulbHeight: 6.08,
} as const;

/**
 * Configuration options for instanced street prop transform generation.
 */
export interface PropsBuildOptions {
  /** Length of each center-line dash in meters. Defaults to `3`. */
  dashLength?: number;
  /** Gap between consecutive center-line dashes in meters. Defaults to `4`. */
  dashGap?: number;
  /** Width of each dashed lane marking in meters. Defaults to `0.18`. */
  dashWidth?: number;
  /** Elevation of lane markings in meters (above road ribbon to avoid z-fighting). Defaults to `0.035`. */
  markingElevation?: number;
  /** Minimum road width in meters required to receive dashed center markings. Defaults to `6`. */
  minLaneMarkingWidth?: number;
  /** OSM highway classes eligible for dashed center lane markings. */
  laneMarkingHighways?: readonly string[];
  /** Distance between consecutive streetlamps along a road in meters. Defaults to `28`. */
  lampSpacing?: number;
  /** Outward offset from the road edge/curb to the lamp pole base in meters. Defaults to `0.85`. */
  lampOffsetFromCurb?: number;
  /** Minimum road width in meters required to receive streetlamps. Defaults to `5.5`. */
  minLampRoadWidth?: number;
  /** Road width threshold at or above which lamps are placed on both sides. Defaults to `12`. */
  bothSidesLampWidth?: number;
  /** Ground elevation in meters where streetlamp poles rest. Defaults to `0`. */
  lampBaseElevation?: number;
}

/**
 * Pre-computed world transform matrices for instanced city props.
 *
 * Each array feeds directly into a single `THREE.InstancedMesh`
 * (1 draw call per prop type):
 * - **Lane markings**: unit `1 × 1` horizontal plane lying on XZ (`PlaneGeometry(1, 1)` rotated `-Math.PI / 2` on X), scaled per instance to `(dashWidth, 1, dashLength)`.
 * - **Streetlamps**: pole mesh rooted at `y = 0` with its luminaire arm pointing along local `+Z` (toward the road centerline).
 */
export interface PropsBuildResult {
  /** Pre-computed `Matrix4` transforms for dashed center lane markings. */
  laneMarkingMatrices: THREE.Matrix4[];
  /** Pre-computed `Matrix4` transforms for roadside streetlamps. */
  streetlampMatrices: THREE.Matrix4[];
}

/**
 * Computes pre-baked `THREE.Matrix4` instance transforms for dashed center lane
 * markings and roadside streetlamps from projected road centerlines.
 *
 * @param segments - Road centerline segments returned by `buildRoadGeometries`.
 * @param options - Optional spacing, offset, and elevation parameters.
 * @returns Pre-computed transform arrays for `THREE.InstancedMesh` rendering.
 */
export function buildPropTransforms(
  segments: readonly BuiltRoadSegment[],
  options: PropsBuildOptions = {}
): PropsBuildResult {
  const {
    dashLength = 3,
    dashGap = 4,
    dashWidth = 0.18,
    markingElevation = 0.035,
    minLaneMarkingWidth = 6,
    laneMarkingHighways = DEFAULT_LANE_MARKING_HIGHWAYS,
    lampSpacing = 28,
    lampOffsetFromCurb = 0.85,
    minLampRoadWidth = 5.5,
    bothSidesLampWidth = 12,
    lampBaseElevation = 0,
  } = options;

  const laneMarkingHighwaySet = new Set(laneMarkingHighways);
  const laneMarkingMatrices: THREE.Matrix4[] = [];
  const streetlampMatrices: THREE.Matrix4[] = [];

  const dashPitch = Math.max(dashLength + dashGap, 0.5);
  const safeLampSpacing = Math.max(lampSpacing, 4);

  // Reusable scratch objects to minimize GC churn while populating transforms.
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const dashScale = new THREE.Vector3(dashWidth, 1, dashLength);
  const lampScale = new THREE.Vector3(1, 1, 1);
  const upAxis = new THREE.Vector3(0, 1, 0);

  for (const segment of segments) {
    const { points, width, highway } = segment;
    if (points.length < 2) {
      continue;
    }

    const drawMarkings =
      width >= minLaneMarkingWidth && laneMarkingHighwaySet.has(highway);
    const drawLamps = width >= minLampRoadWidth;
    if (!drawMarkings && !drawLamps) {
      continue;
    }

    const bothSides = width >= bothSidesLampWidth;
    const edgeOffset = width * 0.5 + lampOffsetFromCurb;

    let nextDashStart = dashGap * 0.5;
    let nextLampDist = safeLampSpacing * 0.5;
    let lampSideToggle = 1;
    let traveled = 0;

    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 1e-3) {
        continue;
      }

      const dirX = dx / segLen;
      const dirZ = dz / segLen;
      // Right-hand perpendicular vector on XZ plane: R = T x Up = (-dirZ, 0, dirX).
      const rightX = -dirZ;
      const rightZ = dirX;

      const segStart = traveled;
      const segEnd = traveled + segLen;

      if (drawMarkings) {
        const dashYaw = Math.atan2(dirX, dirZ);
        quaternion.setFromAxisAngle(upAxis, dashYaw);

        while (nextDashStart + dashLength <= segEnd) {
          const centerAlong = nextDashStart + dashLength * 0.5;
          const localT = centerAlong - segStart;
          if (localT >= 0 && localT <= segLen) {
            position.set(
              a.x + dirX * localT,
              markingElevation,
              a.z + dirZ * localT
            );
            const matrix = new THREE.Matrix4();
            matrix.compose(position, quaternion, dashScale);
            laneMarkingMatrices.push(matrix);
          }
          nextDashStart += dashPitch;
        }
      }

      if (drawLamps) {
        while (nextLampDist <= segEnd) {
          const localT = nextLampDist - segStart;
          if (localT >= 0 && localT <= segLen) {
            const baseX = a.x + dirX * localT;
            const baseZ = a.z + dirZ * localT;

            const sides = bothSides ? [1, -1] : [lampSideToggle];
            for (const side of sides) {
              // Place lamp outside the curb and point local +Z inward toward the road.
              const lx = baseX + rightX * edgeOffset * side;
              const lz = baseZ + rightZ * edgeOffset * side;
              const inwardX = -rightX * side;
              const inwardZ = -rightZ * side;

              position.set(lx, lampBaseElevation, lz);
              quaternion.setFromAxisAngle(upAxis, Math.atan2(inwardX, inwardZ));

              const matrix = new THREE.Matrix4();
              matrix.compose(position, quaternion, lampScale);
              streetlampMatrices.push(matrix);
            }

            if (!bothSides) {
              lampSideToggle = -lampSideToggle;
            }
          }
          nextLampDist += safeLampSpacing;
        }
      }

      traveled = segEnd;
    }
  }

  return { laneMarkingMatrices, streetlampMatrices };
}

/**
 * Applies pre-computed world matrices to a `THREE.InstancedMesh` in one pass
 * and refreshes its bounding sphere for accurate frustum culling.
 *
 * @param mesh - Target `InstancedMesh` whose `instanceMatrix` capacity is at least `matrices.length`.
 * @param matrices - Transform matrices produced by {@link buildPropTransforms}.
 */
export function applyTransformsToInstancedMesh(
  mesh: THREE.InstancedMesh,
  matrices: readonly THREE.Matrix4[]
): void {
  const count = Math.min(matrices.length, mesh.instanceMatrix.count);
  mesh.count = count;

  for (let i = 0; i < count; i++) {
    mesh.setMatrixAt(i, matrices[i]);
  }

  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
}
