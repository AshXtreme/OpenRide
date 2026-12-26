import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  buildBuildingGeometries,
  type BuildingBuildResult,
} from '../../core/geometry/buildingBuilder';
import {
  applyTransformsToInstancedMesh,
  buildPropTransforms,
  STREET_LAMP_DIMENSIONS,
  type PropsBuildResult,
} from '../../core/geometry/propsBuilder';
import {
  buildRoadGeometries,
  type BuiltRoadSegment,
  type RoadBuildResult,
  type RoadMaterialType,
} from '../../core/geometry/roadBuilder';
import {
  createAsphaltTextures,
  createFacadeTextures,
} from '../../core/geometry/textures';
import { fetchOsmData } from '../../core/osm/overpass';
import { GeoProjector } from '../../core/osm/projection';
import {
  buildCollisionGrid,
  DEFAULT_COLLISION_CELL_SIZE,
  type SpatialHashGrid,
} from '../../core/physics/collision';
import { useGameStore } from '../../store/useGameStore';

/**
 * Spatial collision grid and projected road polylines exposed to the bike
 * physics loop via a mutable ref (zero React re-renders per frame).
 */
export interface CityWorldData {
  locationKey: string;
  collisionGrid: SpatialHashGrid;
  roadSegments: BuiltRoadSegment[];
}

interface CityMeshProps {
  /** Called whenever a new city finishes building (or with `null` on unmount). */
  onWorldReady?: (world: CityWorldData | null) => void;
}

interface BuiltCityState {
  locationKey: string;
  roads: RoadBuildResult;
  buildings: BuildingBuildResult;
  props: PropsBuildResult;
}

const ROAD_MATERIAL_TINTS: Readonly<Record<RoadMaterialType, string>> = {
  asphalt: '#ffffff',
  concrete: '#d2d6dc',
  cobblestone: '#b8aa98',
};

const ASPHALT_NORMAL_SCALE = new THREE.Vector2(0.75, 0.75);

/**
 * Builds the shared merged pole + arm + hood geometry for instanced streetlamps
 * (1 draw call for every lamp post across the city).
 */
function createStreetlampPoleGeometry(): THREE.BufferGeometry {
  const { poleHeight, armReach, bulbHeight } = STREET_LAMP_DIMENSIONS;

  const pole = new THREE.CylinderGeometry(0.065, 0.1, poleHeight, 8);
  pole.translate(0, poleHeight * 0.5, 0);

  const arm = new THREE.BoxGeometry(0.08, 0.08, armReach);
  arm.translate(0, poleHeight - 0.04, armReach * 0.5);

  const hood = new THREE.BoxGeometry(0.28, 0.07, 0.44);
  hood.translate(0, bulbHeight + 0.06, armReach);

  const parts = [pole, arm, hood].map((g) => {
    const nonIndexed = g.index ? g.toNonIndexed() : g;
    if (nonIndexed !== g) {
      g.dispose();
    }
    return nonIndexed;
  });

  const merged = mergeGeometries(parts, false);
  for (const part of parts) {
    part.dispose();
  }
  if (!merged) {
    throw new Error('[OpenRide CityMesh] Failed to merge streetlamp pole geometry.');
  }
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Fetches/caches OSM data for the active location, builds merged road/building
 * geometries with procedural PBR textures and instanced props (lane dashes and
 * streetlamps), and disposes all GPU resources cleanly on change/unmount.
 */
export function CityMesh({ onWorldReady }: CityMeshProps) {
  const activeLocation = useGameStore((state) => state.activeLocation);
  const setCityStatus = useGameStore((state) => state.setCityStatus);
  const timeOfDay = useGameStore((state) => state.timeOfDay);
  const isNight = timeOfDay === 'night';

  const [city, setCity] = useState<BuiltCityState | null>(null);

  const laneMeshRef = useRef<THREE.InstancedMesh>(null);
  const poleMeshRef = useRef<THREE.InstancedMesh>(null);
  const bulbMeshRef = useRef<THREE.InstancedMesh>(null);

  // Shared procedural PBR textures & instanced prop geometries (created once, disposed on unmount).
  const asphaltTextures = useMemo(() => createAsphaltTextures(512), []);
  const facadeTextures = useMemo(() => createFacadeTextures(256), []);
  const dashGeometry = useMemo(() => {
    const geom = new THREE.PlaneGeometry(1, 1);
    geom.rotateX(-Math.PI / 2);
    return geom;
  }, []);
  const poleGeometry = useMemo(() => createStreetlampPoleGeometry(), []);
  const bulbGeometry = useMemo(() => {
    const geom = new THREE.BoxGeometry(0.22, 0.055, 0.34);
    geom.translate(
      0,
      STREET_LAMP_DIMENSIONS.bulbHeight,
      STREET_LAMP_DIMENSIONS.armReach
    );
    return geom;
  }, []);

  useEffect(() => {
    return () => {
      asphaltTextures.dispose();
      facadeTextures.dispose();
      dashGeometry.dispose();
      poleGeometry.dispose();
      bulbGeometry.dispose();
    };
  }, [asphaltTextures, facadeTextures, dashGeometry, poleGeometry, bulbGeometry]);

  // Fetch OSM data and build merged city meshes + instanced prop transforms.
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
        const props = buildPropTransforms(roads.segments);

        if (cancelled) {
          roads.dispose();
          buildings.dispose();
          return;
        }

        const collisionGrid = buildCollisionGrid(
          buildings.colliders,
          DEFAULT_COLLISION_CELL_SIZE
        );

        setCity((previous) => {
          if (previous) {
            previous.roads.dispose();
            previous.buildings.dispose();
          }
          return { locationKey, roads, buildings, props };
        });

        onWorldReady?.({
          locationKey,
          collisionGrid,
          roadSegments: roads.segments,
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
  }, [activeLocation, onWorldReady, setCityStatus]);

  // Apply pre-computed Matrix4 transforms to InstancedMeshes whenever a city builds.
  useLayoutEffect(() => {
    if (!city) {
      return;
    }
    if (laneMeshRef.current && city.props.laneMarkingMatrices.length > 0) {
      applyTransformsToInstancedMesh(
        laneMeshRef.current,
        city.props.laneMarkingMatrices
      );
    }
    if (poleMeshRef.current && city.props.streetlampMatrices.length > 0) {
      applyTransformsToInstancedMesh(
        poleMeshRef.current,
        city.props.streetlampMatrices
      );
    }
    if (bulbMeshRef.current && city.props.streetlampMatrices.length > 0) {
      applyTransformsToInstancedMesh(
        bulbMeshRef.current,
        city.props.streetlampMatrices
      );
    }
  }, [city]);

  // Dispose GPU geometries and clear world ref when CityMesh unmounts.
  useEffect(() => {
    return () => {
      onWorldReady?.(null);
      setCity((previous) => {
        if (previous) {
          previous.roads.dispose();
          previous.buildings.dispose();
        }
        return null;
      });
    };
  }, [onWorldReady]);

  if (!city) {
    return null;
  }

  const laneCount = city.props.laneMarkingMatrices.length;
  const lampCount = city.props.streetlampMatrices.length;

  return (
    <group name="city-mesh">
      {/* Merged road ribbon meshes with tiled PBR asphalt maps */}
      {(
        Object.entries(city.roads.geometries) as Array<
          [
            RoadMaterialType,
            NonNullable<RoadBuildResult['geometries'][RoadMaterialType]>,
          ]
        >
      ).map(([materialType, geometry]) => (
        <mesh
          key={`${city.locationKey}-road-${materialType}`}
          name={`roads-${materialType}`}
          geometry={geometry}
          receiveShadow
        >
          <meshStandardMaterial
            color={ROAD_MATERIAL_TINTS[materialType]}
            map={asphaltTextures.map}
            roughnessMap={asphaltTextures.roughnessMap}
            normalMap={asphaltTextures.normalMap}
            normalScale={ASPHALT_NORMAL_SCALE}
            roughness={1}
            metalness={0.08}
          />
        </mesh>
      ))}

      {/* Single merged extruded building mesh with concrete/window PBR variation */}
      {city.buildings.geometry && (
        <mesh
          key={`${city.locationKey}-buildings`}
          name="buildings-merged"
          geometry={city.buildings.geometry}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial
            color="#e8eaef"
            vertexColors
            map={facadeTextures.map}
            roughnessMap={facadeTextures.roughnessMap}
            roughness={1}
            metalness={0.12}
            emissive={isNight ? '#ffcb7d' : '#000000'}
            emissiveMap={facadeTextures.emissiveMap}
            emissiveIntensity={isNight ? 0.92 : 0}
          />
        </mesh>
      )}

      {/* Instanced dashed center lane markings (1 draw call) */}
      {laneCount > 0 && (
        <instancedMesh
          key={`${city.locationKey}-lane-dashes-${laneCount}`}
          ref={laneMeshRef}
          name="lane-markings"
          args={[dashGeometry, undefined, laneCount]}
          receiveShadow
        >
          <meshStandardMaterial
            color="#e5c878"
            roughness={0.78}
            metalness={0.04}
          />
        </instancedMesh>
      )}

      {/* Instanced roadside streetlamp poles & arms (1 draw call) */}
      {lampCount > 0 && (
        <instancedMesh
          key={`${city.locationKey}-lamp-poles-${lampCount}`}
          ref={poleMeshRef}
          name="streetlamp-poles"
          args={[poleGeometry, undefined, lampCount]}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial
            color="#2b313b"
            roughness={0.5}
            metalness={0.78}
          />
        </instancedMesh>
      )}

      {/* Instanced streetlamp luminaire bulbs (1 draw call, glowing HDR at night) */}
      {lampCount > 0 && (
        <instancedMesh
          key={`${city.locationKey}-lamp-bulbs-${lampCount}`}
          ref={bulbMeshRef}
          name="streetlamp-bulbs"
          args={[bulbGeometry, undefined, lampCount]}
        >
          <meshStandardMaterial
            color={isNight ? '#fff3cc' : '#cbd5e1'}
            emissive={isNight ? '#ffbe66' : '#000000'}
            emissiveIntensity={isNight ? 2.6 : 0}
            roughness={0.2}
            toneMapped={!isNight}
          />
        </instancedMesh>
      )}
    </group>
  );
}
