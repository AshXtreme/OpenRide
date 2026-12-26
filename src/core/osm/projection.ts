/**
 * Geographic coordinate in WGS84 decimal degrees.
 */
export interface GeoPoint {
  /** Latitude in decimal degrees (`[-90, 90]`, positive North). */
  lat: number;
  /** Longitude in decimal degrees (`[-180, 180]`, positive East). */
  lon: number;
}

/**
 * Local flat tangent-plane coordinate in meters relative to a projector origin.
 *
 * Uses Three.js right-handed horizontal axes:
 * - `+X` points East
 * - `-Z` points North (`+Z` points South)
 */
export interface LocalPoint {
  /** East-West offset in meters from the origin (`+X` is East). */
  x: number;
  /** North-South offset in meters from the origin (`-Z` is North). */
  z: number;
}

/** Conversion factor from degrees to radians. */
const DEG_TO_RAD = Math.PI / 180;

/** Conversion factor from radians to degrees. */
const RAD_TO_DEG = 180 / Math.PI;

/** Minimum absolute cosine of origin latitude allowed during inverse projection. */
const MIN_COS_LAT = 1e-12;

/**
 * Projects WGS84 geographic coordinates (`lat`, `lon`) to and from a local
 * flat equirectangular tangent plane measured in meters around a fixed anchor
 * point, matching Three.js horizontal axes (`+X` East, `-Z` North).
 */
export class GeoProjector {
  /** WGS84 equatorial radius in meters. */
  static readonly EARTH_RADIUS_METERS = 6378137;

  /** Anchor latitude in decimal degrees. */
  readonly originLat: number;

  /** Anchor longitude in decimal degrees. */
  readonly originLon: number;

  /** Precomputed `cos(originLat)` in radians. */
  private readonly cosOriginLat: number;

  /**
   * Creates a projector anchored at the given WGS84 origin coordinate.
   *
   * @param originLat - Anchor latitude in decimal degrees (`-90` to `90`).
   * @param originLon - Anchor longitude in decimal degrees (`-180` to `180`).
   */
  constructor(originLat: number, originLon: number) {
    this.originLat = originLat;
    this.originLon = originLon;
    this.cosOriginLat = Math.cos(originLat * DEG_TO_RAD);
  }

  /**
   * Projects a WGS84 latitude/longitude coordinate into local meter coordinates
   * relative to the projector origin.
   *
   * Uses the local equirectangular tangent-plane approximation:
   * - `x = (lon - originLon) * (Math.PI / 180) * R * Math.cos(originLat * (Math.PI / 180))`
   * - `z = -(lat - originLat) * (Math.PI / 180) * R`
   *
   * @param lat - Latitude in decimal degrees.
   * @param lon - Longitude in decimal degrees.
   * @returns Local metric point where `+X` is East and `-Z` is North.
   */
  project(lat: number, lon: number): LocalPoint {
    const r = GeoProjector.EARTH_RADIUS_METERS;
    const x = (lon - this.originLon) * DEG_TO_RAD * r * this.cosOriginLat;
    const z = -(lat - this.originLat) * DEG_TO_RAD * r;
    return { x, z };
  }

  /**
   * Inverse-projects local meter coordinates back into WGS84 latitude/longitude.
   *
   * @param x - East-West offset in meters from the origin (`+X` is East).
   * @param z - North-South offset in meters from the origin (`-Z` is North).
   * @returns Corresponding geographic coordinate in decimal degrees.
   * @throws {RangeError} If the projector origin is at the exact North or South pole (`|originLat| === 90`).
   */
  unproject(x: number, z: number): GeoPoint {
    if (Math.abs(this.cosOriginLat) < MIN_COS_LAT) {
      throw new RangeError(
        `Cannot unproject longitude with polar origin latitude (${this.originLat}).`
      );
    }

    const r = GeoProjector.EARTH_RADIUS_METERS;
    const lon = this.originLon + (x / (r * this.cosOriginLat)) * RAD_TO_DEG;
    const lat = this.originLat - (z / r) * RAD_TO_DEG;
    return { lat, lon };
  }

  /**
   * Computes the flat Euclidean distance in meters between two local points.
   *
   * @param a - First local point.
   * @param b - Second local point.
   * @returns Straight-line horizontal distance in meters.
   */
  static distance(a: LocalPoint, b: LocalPoint): number {
    return Math.hypot(b.x - a.x, b.z - a.z);
  }

  /**
   * Converts a Three.js Y-axis heading in radians into a compass bearing in `[0, 360)`.
   *
   * In Three.js's right-handed coordinate system (`+Y` up, `-Z` North):
   * - `0` rad faces North (`-Z`) -> `0°`
   * - `-Math.PI / 2` rad faces East (`+X`) -> `90°`
   * - `±Math.PI` rad faces South (`+Z`) -> `180°`
   * - `+Math.PI / 2` rad faces West (`-X`) -> `270°`
   *
   * @param headingRad - Three.js heading angle around `+Y` in radians (`0 = -Z / North`, positive counter-clockwise from above).
   * @returns Clockwise compass bearing in degrees normalized to `[0, 360)`.
   */
  static headingToCompassDegrees(headingRad: number): number {
    const degrees = -headingRad * RAD_TO_DEG;
    return ((degrees % 360) + 360) % 360;
  }
}
