import * as THREE from 'three';

/**
 * Tiled procedural PBR texture set for road asphalt surfaces.
 */
export interface AsphaltTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Tiled procedural PBR texture set for extruded city building facades.
 */
export interface FacadeTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  dispose: () => void;
}

/** Fast deterministic PRNG for reproducible canvas grain without external assets. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Converts a scalar heightfield into a tangent-space normal map `CanvasTexture`
 * using toroidal Sobel sampling so the result tiles seamlessly.
 */
function buildNormalMapFromHeightfield(
  height: Float32Array,
  size: number,
  strength: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = sample(x - 1, y);
      const hR = sample(x + 1, y);
      const hD = sample(x, y - 1);
      const hU = sample(x, y + 1);

      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates seamless procedural PBR asphalt textures (albedo, roughness, normal)
 * mapped cleanly along road ribbon UVs (`u` across road width, `v` along length).
 */
export function createAsphaltTextures(size = 512): AsphaltTextureSet {
  const rand = mulberry32(4219);
  const height = new Float32Array(size * size);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const albedoCtx = albedoCanvas.getContext('2d')!;
  const albedoImg = albedoCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const p = idx * 4;

      // Subtle worn tire tracks near u = 0.27 and u = 0.73 + slightly dusty curb shoulders.
      const trackL = Math.exp(-Math.pow((u - 0.27) / 0.11, 2));
      const trackR = Math.exp(-Math.pow((u - 0.73) / 0.11, 2));
      const tireWear = Math.min(1, trackL + trackR);
      const shoulder = Math.pow(Math.abs(u - 0.5) * 2, 5);

      // Multi-scale aggregate grain.
      const fine = rand();
      const speck = rand() > 0.96 ? (rand() - 0.5) * 42 : 0;
      const band = Math.sin((y / size) * Math.PI * 4) * 2.5;
      const h = fine * 0.65 + (speck / 80) * 0.35;
      height[idx] = h;

      // Base dark neutral asphalt tinted slightly lighter at shoulders, darker in tire polish tracks.
      const base =
        44 + (fine - 0.5) * 20 + speck * 0.45 + band - tireWear * 9 + shoulder * 16;
      const r = Math.min(255, Math.max(0, Math.round(base * 1.01)));
      const g = Math.min(255, Math.max(0, Math.round(base * 1.0)));
      const b = Math.min(255, Math.max(0, Math.round(base * 1.04)));

      albedoImg.data[p] = r;
      albedoImg.data[p + 1] = g;
      albedoImg.data[p + 2] = b;
      albedoImg.data[p + 3] = 255;

      // Roughness: aggregate matte ~0.82-0.96, tire tracks slightly glossier ~0.68-0.78.
      const roughVal = Math.min(
        255,
        Math.max(
          0,
          Math.round((0.88 + (fine - 0.5) * 0.16 - tireWear * 0.18 + shoulder * 0.08) * 255)
        )
      );
      roughImg.data[p] = roughVal;
      roughImg.data[p + 1] = roughVal;
      roughImg.data[p + 2] = roughVal;
      roughImg.data[p + 3] = 255;
    }
  }

  albedoCtx.putImageData(albedoImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  // Subtle asphalt edge curb lines baked right into albedo.
  albedoCtx.fillStyle = 'rgba(215, 220, 228, 0.28)';
  albedoCtx.fillRect(Math.round(size * 0.03), 0, Math.max(2, Math.round(size * 0.012)), size);
  albedoCtx.fillRect(
    Math.round(size * 0.958),
    0,
    Math.max(2, Math.round(size * 0.012)),
    size
  );

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  map.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 8;
  roughnessMap.needsUpdate = true;

  const normalMap = buildNormalMapFromHeightfield(height, size, 1.35);

  return {
    map,
    roughnessMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Generates seamless procedural building facade textures featuring subtle
 * concrete grain, horizontal floor bands, and lit night-time window panes.
 */
export function createFacadeTextures(size = 256): FacadeTextureSet {
  const rand = mulberry32(9001);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const albedoCtx = albedoCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;

  const emissiveCanvas = document.createElement('canvas');
  emissiveCanvas.width = size;
  emissiveCanvas.height = size;
  const emissiveCtx = emissiveCanvas.getContext('2d')!;

  // Base concrete wall fill.
  albedoCtx.fillStyle = '#cfd3da';
  albedoCtx.fillRect(0, 0, size, size);

  roughCtx.fillStyle = '#dcdcdc'; // ~0.86 concrete roughness
  roughCtx.fillRect(0, 0, size, size);

  emissiveCtx.fillStyle = '#000000';
  emissiveCtx.fillRect(0, 0, size, size);

  // Fine plaster/concrete speckle noise.
  for (let i = 0; i < 1800; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const w = 1 + Math.floor(rand() * 3);
    const h = 1 + Math.floor(rand() * 2);
    const delta = Math.floor((rand() - 0.5) * 28);
    const shade = 207 + delta;
    albedoCtx.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade + 5})`;
    albedoCtx.fillRect(x, y, w, h);
  }

  // 4×4 architectural floor & window grid (tiled cleanly via UV repeat).
  const cols = 4;
  const rows = 4;
  const cellW = size / cols;
  const cellH = size / rows;

  for (let row = 0; row < rows; row++) {
    const bandY = row * cellH;
    // Subtle floor ledge seam.
    albedoCtx.fillStyle = 'rgba(70, 76, 88, 0.24)';
    albedoCtx.fillRect(0, bandY, size, 3);

    for (let col = 0; col < cols; col++) {
      const winX = Math.round(col * cellW + cellW * 0.2);
      const winY = Math.round(row * cellH + cellH * 0.24);
      const winW = Math.round(cellW * 0.6);
      const winH = Math.round(cellH * 0.54);

      // Dark tinted architectural window glass.
      const tint = 46 + Math.floor(rand() * 24);
      albedoCtx.fillStyle = `rgb(${tint}, ${tint + 12}, ${tint + 28})`;
      albedoCtx.fillRect(winX, winY, winW, winH);

      // Subtle window mullion / frame line.
      albedoCtx.strokeStyle = 'rgba(225, 230, 238, 0.35)';
      albedoCtx.lineWidth = 1;
      albedoCtx.strokeRect(winX + 0.5, winY + 0.5, winW - 1, winH - 1);

      // Glossy glass roughness (~0.24).
      roughCtx.fillStyle = '#3d3d3d';
      roughCtx.fillRect(winX, winY, winW, winH);

      // Warm lit windows for night mode (sparse ~32% occupancy for realism).
      if (rand() < 0.32) {
        const warmth = rand();
        const r = Math.round(235 + warmth * 20);
        const g = Math.round(178 + warmth * 42);
        const b = Math.round(108 + warmth * 55);
        emissiveCtx.fillStyle = `rgb(${r}, ${g}, ${b})`;
        emissiveCtx.fillRect(winX + 2, winY + 2, winW - 4, winH - 4);
      }
    }
  }

  // ExtrudeGeometry generates wall UVs in world meters, so repeat every ~12m.
  const tileMeters = 12;

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1 / tileMeters, 1 / tileMeters);
  map.anisotropy = 4;
  map.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1 / tileMeters, 1 / tileMeters);
  roughnessMap.anisotropy = 4;
  roughnessMap.needsUpdate = true;

  const emissiveMap = new THREE.CanvasTexture(emissiveCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.repeat.set(1 / tileMeters, 1 / tileMeters);
  emissiveMap.anisotropy = 4;
  emissiveMap.needsUpdate = true;

  return {
    map,
    roughnessMap,
    emissiveMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      emissiveMap.dispose();
    },
  };
}
