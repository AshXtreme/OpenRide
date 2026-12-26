/**
 * Default spatial hash grid cell width/depth in meters (`20m × 20m`).
 */
export const DEFAULT_COLLISION_CELL_SIZE = 20;

/**
 * Building bounding circle entry stored in the spatial hash grid.
 * Structurally compatible with `BuildingBoundingCircle` from `buildingBuilder.ts`.
 */
export interface BuildingCollider {
  /** Unique OpenStreetMap building way ID. */
  id: number;
  /** Center X coordinate in local meters. */
  x: number;
  /** Center Z coordinate in local meters. */
  z: number;
  /** Bounding circle radius on the horizontal XZ plane in meters. */
  radius: number;
  /** Optional building height in meters. */
  height?: number;
}

/**
 * Result of resolving an actor bounding circle against nearby building colliders.
 * Reuse a mutable instance via the `out` parameter inside `useFrame` to avoid allocations.
 */
export interface CollisionResult {
  /** `true` if the actor overlapped at least one building bounding circle. */
  hit: boolean;
  /** Resolved actor X position in meters (unchanged when `hit` is `false`). */
  x: number;
  /** Resolved actor Z position in meters (unchanged when `hit` is `false`). */
  z: number;
  /** Outward unit normal X component away from the collider (`0` when `hit` is `false`). */
  normalX: number;
  /** Outward unit normal Z component away from the collider (`0` when `hit` is `false`). */
  normalZ: number;
  /** Penetration depth in meters of the deepest collision (`0` when `hit` is `false`). */
  penetration: number;
  /** Building collider that caused the deepest overlap, or `null` when `hit` is `false`. */
  collider: BuildingCollider | null;
}

/**
 * Creates a reusable empty {@link CollisionResult} suitable for caching inside a `useRef`.
 */
export function createCollisionResult(): CollisionResult {
  return {
    hit: false,
    x: 0,
    z: 0,
    normalX: 0,
    normalZ: 0,
    penetration: 0,
    collider: null,
  };
}

/**
 * Uniform 2D spatial hash grid partitioning building bounding circles into
 * `cellSize × cellSize` buckets (default `20m × 20m`) keyed by `"${cellX}_${cellZ}"`.
 *
 * Pre-bucketing static city geometry keeps per-frame collision queries inside
 * `useFrame` O(1) with respect to total city building count.
 */
export class SpatialHashGrid {
  /** Side length of each square grid cell in meters. */
  readonly cellSize: number;

  /** Inverse cell size used to replace division with multiplication on hot paths. */
  private readonly invCellSize: number;

  /** Map from `"${cellX}_${cellZ}"` cell key to colliders overlapping that cell. */
  private readonly buckets = new Map<string, BuildingCollider[]>();

  /** Total count of unique colliders inserted into the grid. */
  private count = 0;

  /**
   * Creates an empty spatial hash grid.
   *
   * @param cellSize - Square bucket size in meters. Defaults to `20`.
   * @throws {RangeError} If `cellSize` is not a positive finite number.
   */
  constructor(cellSize: number = DEFAULT_COLLISION_CELL_SIZE) {
    if (!Number.isFinite(cellSize) || cellSize <= 0) {
      throw new RangeError(
        `SpatialHashGrid cellSize must be a positive finite number, received ${cellSize}.`
      );
    }
    this.cellSize = cellSize;
    this.invCellSize = 1 / cellSize;
  }

  /** Number of populated hash grid cells. */
  get cellCount(): number {
    return this.buckets.size;
  }

  /** Number of building colliders inserted since the last {@link clear}. */
  get colliderCount(): number {
    return this.count;
  }

  /**
   * Computes the string bucket key `"${cellX}_${cellZ}"` for integer cell indices.
   */
  static cellKey(cellX: number, cellZ: number): string {
    return `${cellX}_${cellZ}`;
  }

  /**
   * Converts a world XZ coordinate into its grid cell indices.
   */
  getCellCoords(x: number, z: number): { cellX: number; cellZ: number } {
    return {
      cellX: Math.floor(x * this.invCellSize),
      cellZ: Math.floor(z * this.invCellSize),
    };
  }

  /**
   * Inserts a building bounding circle into every grid cell overlapping its AABB.
   */
  insert(collider: BuildingCollider): void {
    const r = Math.max(collider.radius, 0);
    const minX = Math.floor((collider.x - r) * this.invCellSize);
    const maxX = Math.floor((collider.x + r) * this.invCellSize);
    const minZ = Math.floor((collider.z - r) * this.invCellSize);
    const maxZ = Math.floor((collider.z + r) * this.invCellSize);

    for (let cx = minX; cx <= maxX; cx++) {
      for (let cz = minZ; cz <= maxZ; cz++) {
        const key = `${cx}_${cz}`;
        let bucket = this.buckets.get(key);
        if (!bucket) {
          bucket = [];
          this.buckets.set(key, bucket);
        }
        bucket.push(collider);
      }
    }

    this.count += 1;
  }

  /**
   * Bulk-inserts an array of building bounding circles into the grid.
   */
  insertAll(colliders: readonly BuildingCollider[]): void {
    for (let i = 0; i < colliders.length; i++) {
      this.insert(colliders[i]);
    }
  }

  /**
   * Removes all buckets and resets the collider count.
   */
  clear(): void {
    this.buckets.clear();
    this.count = 0;
  }

  /**
   * Returns all unique building colliders stored in cells overlapping the
   * square query window around `(x, z)` with half-extent `queryRadius`.
   */
  queryNearby(x: number, z: number, queryRadius = 0): BuildingCollider[] {
    const r = Math.max(queryRadius, 0);
    const minX = Math.floor((x - r) * this.invCellSize);
    const maxX = Math.floor((x + r) * this.invCellSize);
    const minZ = Math.floor((z - r) * this.invCellSize);
    const maxZ = Math.floor((z + r) * this.invCellSize);

    const seenIds = new Set<number>();
    const results: BuildingCollider[] = [];

    for (let cx = minX; cx <= maxX; cx++) {
      for (let cz = minZ; cz <= maxZ; cz++) {
        const bucket = this.buckets.get(`${cx}_${cz}`);
        if (!bucket) {
          continue;
        }
        for (let i = 0; i < bucket.length; i++) {
          const collider = bucket[i];
          if (!seenIds.has(collider.id)) {
            seenIds.add(collider.id);
            results.push(collider);
          }
        }
      }
    }

    return results;
  }

  /**
   * Fast zero-allocation overlap test against nearby building bounding circles.
   *
   * @param x - Actor center X coordinate in meters.
   * @param z - Actor center Z coordinate in meters.
   * @param actorRadius - Actor bounding circle radius in meters.
   * @returns `true` if the actor intersects any nearby building bounding circle.
   */
  checkCollision(x: number, z: number, actorRadius: number): boolean {
    const r = Math.max(actorRadius, 0);
    const minX = Math.floor((x - r) * this.invCellSize);
    const maxX = Math.floor((x + r) * this.invCellSize);
    const minZ = Math.floor((z - r) * this.invCellSize);
    const maxZ = Math.floor((z + r) * this.invCellSize);

    for (let cx = minX; cx <= maxX; cx++) {
      for (let cz = minZ; cz <= maxZ; cz++) {
        const bucket = this.buckets.get(`${cx}_${cz}`);
        if (!bucket) {
          continue;
        }
        for (let i = 0; i < bucket.length; i++) {
          const collider = bucket[i];
          const dx = x - collider.x;
          const dz = z - collider.z;
          const combined = r + collider.radius;
          if (dx * dx + dz * dz < combined * combined) {
            return true;
          }
        }
      }
    }

    return false;
  }

  /**
   * Resolves an actor bounding circle against nearby cells in O(1) expected time.
   *
   * Pass a persistent `out` object (for example from `useRef(createCollisionResult())`)
   * inside `useFrame` to eliminate per-frame heap allocations.
   *
   * @param x - Actor center X coordinate in meters.
   * @param z - Actor center Z coordinate in meters.
   * @param actorRadius - Actor bounding circle radius in meters.
   * @param out - Optional mutable result object populated in place.
   * @returns Collision resolution containing push-out position, normal, and deepest collider.
   */
  resolveCircleCollision(
    x: number,
    z: number,
    actorRadius: number,
    out: CollisionResult = createCollisionResult()
  ): CollisionResult {
    const r = Math.max(actorRadius, 0);
    let resolvedX = x;
    let resolvedZ = z;
    let hit = false;
    let maxPenetration = 0;
    let bestNormalX = 0;
    let bestNormalZ = 0;
    let deepestCollider: BuildingCollider | null = null;

    const minX = Math.floor((resolvedX - r) * this.invCellSize);
    const maxX = Math.floor((resolvedX + r) * this.invCellSize);
    const minZ = Math.floor((resolvedZ - r) * this.invCellSize);
    const maxZ = Math.floor((resolvedZ + r) * this.invCellSize);

    for (let cx = minX; cx <= maxX; cx++) {
      for (let cz = minZ; cz <= maxZ; cz++) {
        const bucket = this.buckets.get(`${cx}_${cz}`);
        if (!bucket) {
          continue;
        }
        for (let i = 0; i < bucket.length; i++) {
          const collider = bucket[i];
          const dx = resolvedX - collider.x;
          const dz = resolvedZ - collider.z;
          const combined = r + collider.radius;
          const distSq = dx * dx + dz * dz;

          if (distSq >= combined * combined) {
            continue;
          }

          const dist = Math.sqrt(distSq);
          const nx = dist > 1e-6 ? dx / dist : 1;
          const nz = dist > 1e-6 ? dz / dist : 0;
          const penetration = combined - dist;

          resolvedX += nx * penetration;
          resolvedZ += nz * penetration;
          hit = true;

          if (penetration > maxPenetration) {
            maxPenetration = penetration;
            bestNormalX = nx;
            bestNormalZ = nz;
            deepestCollider = collider;
          }
        }
      }
    }

    out.hit = hit;
    out.x = resolvedX;
    out.z = resolvedZ;
    out.normalX = bestNormalX;
    out.normalZ = bestNormalZ;
    out.penetration = maxPenetration;
    out.collider = deepestCollider;
    return out;
  }
}

/**
 * Convenience factory that constructs and populates a {@link SpatialHashGrid}
 * from an array of building bounding circles.
 *
 * @param colliders - Building bounding circles produced by `buildBuildingGeometries`.
 * @param cellSize - Square bucket size in meters. Defaults to `20`.
 * @returns Populated spatial hash grid ready for per-frame collision queries.
 */
export function buildCollisionGrid(
  colliders: readonly BuildingCollider[],
  cellSize: number = DEFAULT_COLLISION_CELL_SIZE
): SpatialHashGrid {
  const grid = new SpatialHashGrid(cellSize);
  grid.insertAll(colliders);
  return grid;
}
