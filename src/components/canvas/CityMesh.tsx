import { useEffect, useState } from 'react';
import {
  buildBuildingGeometries,
  type BuildingBuildResult,
} from '../../core/geometry/buildingBuilder';
import {
  buildRoadGeometries,
  type RoadBuildResult,
  type RoadMaterialType,
} from '../../core/geometry/roadBuilder';
import { fetchOsmData } from '../../core/osm/overpass';
import { GeoProjector } from '../../core/osm/projection';
import { useGameStore } from '../../store/useGameStore';

interface BuiltCityState {
  locationKey: string;
  roads: RoadBuildResult;
  buildings: BuildingBuildResult;
}

const ROAD_MATERIAL_COLORS: Readonly<Record<RoadMaterialType, string>> = {
  asphalt: '#2e343d',
  concrete: '#4c535e',
  cobblestone: '#4a453f',
};

/**
 * Fetches/caches OSM data for the active location, builds merged road and
 * building `BufferGeometry` assets, renders them around `(0, 0, 0)`, and
 * properly disposes previous GPU geometries whenever the location changes.
 */
export function CityMesh() {
  const activeLocation = useGameStore((state) => state.activeLocation);
  const setCityStatus = useGameStore((state) => state.setCityStatus);

  const [city, setCity] = useState<BuiltCityState | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    const { id, name, lat, lon, radius } = activeLocation;
    const locationKey = `${id}_${lat.toFixed(4)}_${lon.toFixed(4)}_${radius}`;

    setCityStatus({
      status: 'loading',
      message: 'Fetching OSM data...',
      fromCache: null,
    });

    async function loadCity() {
      try {
        const { data, fromCache } = await fetchOsmData(lat, lon, {
          radius,
          signal: controller.signal,
        });

        if (cancelled) {
          return;
        }

        const projector = new GeoProjector(lat, lon);
        const roads = buildRoadGeometries(data.roadWays, data.nodes, projector, {
          elevation: 0.02,
          uvTileLength: 8,
        });
        const buildings = buildBuildingGeometries(
          data.buildingWays,
          data.nodes,
          projector,
          { baseElevation: 0, bakeVertexColors: true }
        );

        if (cancelled) {
          roads.dispose();
          buildings.dispose();
          return;
        }

        setCity((previous) => {
          if (previous) {
            previous.roads.dispose();
            previous.buildings.dispose();
          }
          return { locationKey, roads, buildings };
        });

        setCityStatus({
          status: 'loaded',
          message: fromCache ? 'Loaded from cache' : `Loaded ${name}`,
          fromCache,
          roadCount: roads.roadCount,
          buildingCount: buildings.buildingCount,
        });
      } catch (error) {
        if (cancelled || controller.signal.aborted) {
          return;
        }
        const message =
          error instanceof Error ? error.message : 'Failed to load OSM data.';
        setCityStatus({
          status: 'error',
          message,
          fromCache: null,
        });
      }
    }

    void loadCity();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activeLocation, setCityStatus]);

  // Dispose GPU geometries when CityMesh unmounts.
  useEffect(() => {
    return () => {
      setCity((previous) => {
        if (previous) {
          previous.roads.dispose();
          previous.buildings.dispose();
        }
        return null;
      });
    };
  }, []);

  if (!city) {
    return null;
  }

  return (
    <group name="city-mesh">
      {/* Merged road ribbon meshes (typically 1 draw call for all asphalt) */}
      {(
        Object.entries(city.roads.geometries) as Array<
          [RoadMaterialType, NonNullable<RoadBuildResult['geometries'][RoadMaterialType]>]
        >
      ).map(([materialType, geometry]) => (
        <mesh
          key={`${city.locationKey}-road-${materialType}`}
          name={`roads-${materialType}`}
          geometry={geometry}
          receiveShadow
        >
          <meshStandardMaterial
            color={ROAD_MATERIAL_COLORS[materialType]}
            roughness={0.9}
            metalness={0.05}
          />
        </mesh>
      ))}

      {/* Single merged extruded building mesh (1 draw call) */}
      {city.buildings.geometry && (
        <mesh
          key={`${city.locationKey}-buildings`}
          name="buildings-merged"
          geometry={city.buildings.geometry}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial
            color="#e2e4e9"
            vertexColors
            roughness={0.82}
            metalness={0.06}
          />
        </mesh>
      )}
    </group>
  );
}
