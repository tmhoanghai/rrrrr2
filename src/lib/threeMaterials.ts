import * as THREE from 'three';

export type Model3DMaterialPreset =
  | 'auto'
  | 'brick'
  | 'stone'
  | 'marble'
  | 'concrete'
  | 'wood'
  | 'metal'
  | 'ceramic'
  | 'terrazzo';

export interface MaterialPresetOption {
  id: Model3DMaterialPreset;
  label: string;
  metalness: number;
  roughness: number;
  bumpScale: number;
  preservePartColor?: boolean;
}

export const MODEL_MATERIAL_PRESETS: MaterialPresetOption[] = [
  { id: 'auto', label: 'Mặc định', metalness: 0.25, roughness: 0.45, bumpScale: 0.02, preservePartColor: true },
  { id: 'brick', label: 'Gạch nung', metalness: 0.02, roughness: 0.88, bumpScale: 0.06 },
  { id: 'stone', label: 'Đá tự nhiên', metalness: 0.06, roughness: 0.82, bumpScale: 0.065 },
  { id: 'marble', label: 'Cẩm thạch', metalness: 0.04, roughness: 0.16, bumpScale: 0.014 },
  { id: 'concrete', label: 'Bê tông', metalness: 0.03, roughness: 0.86, bumpScale: 0.038 },
  { id: 'wood', label: 'Gỗ tự nhiên', metalness: 0.02, roughness: 0.56, bumpScale: 0.03 },
  { id: 'metal', label: 'Kim loại phay', metalness: 0.9, roughness: 0.24, bumpScale: 0.016, preservePartColor: true },
  { id: 'ceramic', label: 'Gốm sứ', metalness: 0.05, roughness: 0.14, bumpScale: 0.01, preservePartColor: true },
  { id: 'terrazzo', label: 'Đá mài', metalness: 0.04, roughness: 0.28, bumpScale: 0.02 },
];

export interface ProceduralTextureBundle {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export function normalizeMaterialPreset(raw?: string): Model3DMaterialPreset {
  const s = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .trim();

  if (!s || s === 'auto' || s === 'default' || s === 'mac_dinh') return 'auto';
  if (/brick|gach|ngoi|terracotta/.test(s)) return 'brick';
  if (/marble|cam\s*thach/.test(s)) return 'marble';
  if (/terrazzo|da\s*mai/.test(s)) return 'terrazzo';
  if (/concrete|be\s*tong|xi\s*mang|cement/.test(s)) return 'concrete';
  if (/stone|granite|basalt|rock|da\b/.test(s)) return 'stone';
  if (/wood|oak|walnut|timber|go\b/.test(s)) return 'wood';
  if (/metal|steel|iron|chrome|aluminum|brass|gold|silver|kim\s*loai|thep|sat|nhom|dong|inox/.test(s)) return 'metal';
  if (/ceramic|porcelain|gom|su\b/.test(s)) return 'ceramic';
  return 'auto';
}

export function inferMaterialFromLabel(label?: string): Model3DMaterialPreset | undefined {
  if (!label) return undefined;
  const preset = normalizeMaterialPreset(label);
  return preset === 'auto' ? undefined : preset;
}

// Deterministic pseudo-random helper so procedural textures look sharp and consistent
function hash2d(x: number, y: number, seed = 1337): number {
  let n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2d(x: number, y: number, period = 16, seed = 42): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;

  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;

  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const a = hash2d(x0, y0, seed);
  const b = hash2d(x1, y0, seed);
  const c = hash2d(x0, y1, seed);
  const d = hash2d(x1, y1, seed);

  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbmTileable(u: number, v: number, baseFreq = 8, octaves = 4, seed = 42): number {
  let total = 0;
  let amp = 0.5;
  let freq = baseFreq;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    total += amp * valueNoise2d(u * freq, v * freq, freq, seed + o * 19);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return total / Math.max(1e-6, norm);
}

function configureTexture(tex: THREE.CanvasTexture, isAlbedo: boolean, maxAnisotropy = 4, repeat = 2): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = isAlbedo ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createBrickBundle(maxAnisotropy: number): ProceduralTextureBundle {
  const size = 256;
  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  const rows = 8;
  const cols = 4;
  const rowH = size / rows;
  const colW = size / cols;
  const mortar = 3.5;

  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / rowH);
    const localY = y - row * rowH;
    const offset = row % 2 === 1 ? colW * 0.5 : 0;

    for (let x = 0; x < size; x++) {
      const shiftedX = (x + offset) % size;
      const col = Math.floor(shiftedX / colW);
      const localX = shiftedX - col * colW;

      const idx = (y * size + x) * 4;
      const u = x / size;
      const v = y / size;
      const grain = fbmTileable(u, v, 16, 4, 11);
      const fine = hash2d(x, y, 71);

      const isMortar =
        localY < mortar * 0.5 ||
        localY > rowH - mortar * 0.5 ||
        localX < mortar * 0.5 ||
        localX > colW - mortar * 0.5;

      if (isMortar) {
        // Sandy lime mortar
        const mShade = 178 + (grain - 0.5) * 32 + (fine - 0.5) * 14;
        aImg.data[idx] = Math.min(255, Math.max(0, mShade + 6));
        aImg.data[idx + 1] = Math.min(255, Math.max(0, mShade + 2));
        aImg.data[idx + 2] = Math.min(255, Math.max(0, mShade - 8));
        aImg.data[idx + 3] = 255;

        const bVal = 45 + fine * 35;
        bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
        bImg.data[idx + 3] = 255;

        const rVal = 240;
        rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
        rImg.data[idx + 3] = 255;
      } else {
        // Clay brick with per-brick hue shift + edge bevel
        const brickSeed = hash2d(col, row, 901);
        const edgeDist = Math.min(
          localY - mortar * 0.5,
          rowH - mortar * 0.5 - localY,
          localX - mortar * 0.5,
          colW - mortar * 0.5 - localX
        );
        const bevel = Math.min(1, edgeDist / 3.5);

        const baseR = 152 + brickSeed * 36 + (grain - 0.5) * 38 + (fine - 0.5) * 16;
        const baseG = 66 + brickSeed * 18 + (grain - 0.5) * 20 + (fine - 0.5) * 10;
        const baseB = 46 + brickSeed * 14 + (grain - 0.5) * 14 + (fine - 0.5) * 8;

        // Occasional dark kiln burn spot
        const kilnDark = grain < 0.25 ? 0.82 : 1;

        aImg.data[idx] = Math.min(255, Math.max(0, baseR * kilnDark * (0.88 + 0.12 * bevel)));
        aImg.data[idx + 1] = Math.min(255, Math.max(0, baseG * kilnDark * (0.88 + 0.12 * bevel)));
        aImg.data[idx + 2] = Math.min(255, Math.max(0, baseB * kilnDark * (0.88 + 0.12 * bevel)));
        aImg.data[idx + 3] = 255;

        const bVal = Math.min(255, Math.max(0, 130 + bevel * 70 + (grain - 0.5) * 45 + (fine - 0.5) * 20));
        bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
        bImg.data[idx + 3] = 255;

        const rVal = Math.min(255, Math.max(150, 195 + (grain - 0.5) * 40));
        rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
        rImg.data[idx + 3] = 255;
      }
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(new THREE.CanvasTexture(albedo), true, maxAnisotropy, 2),
    bumpMap: configureTexture(new THREE.CanvasTexture(bump), false, maxAnisotropy, 2),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rough), false, maxAnisotropy, 2),
  };
}

function createStoneBundle(maxAnisotropy: number): ProceduralTextureBundle {
  const size = 256;
  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  // Tileable Voronoi rock cells
  const cellCount = 22;
  const pts: Array<{ x: number; y: number; tint: number }> = [];
  for (let i = 0; i < cellCount; i++) {
    pts.push({
      x: hash2d(i, 1, 303) * size,
      y: hash2d(i, 2, 303) * size,
      tint: hash2d(i, 3, 303),
    });
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let d1 = 1e9;
      let d2 = 1e9;
      let cellTint = 0.5;
      for (const p of pts) {
        let dx = Math.abs(x - p.x);
        let dy = Math.abs(y - p.y);
        if (dx > size * 0.5) dx = size - dx;
        if (dy > size * 0.5) dy = size - dy;
        const d = Math.hypot(dx, dy);
        if (d < d1) {
          d2 = d1;
          d1 = d;
          cellTint = p.tint;
        } else if (d < d2) {
          d2 = d;
        }
      }

      const border = Math.min(1, (d2 - d1) / 5.5);
      const u = x / size;
      const v = y / size;
      const n1 = fbmTileable(u, v, 10, 4, 211);
      const speck = hash2d(x, y, 512);

      // Granite & mineral fleck shading
      const quartz = speck > 0.92 ? 32 : speck < 0.08 ? -28 : 0;
      const lum = (96 + cellTint * 42 + (n1 - 0.5) * 48 + quartz) * (0.58 + 0.42 * border);

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.min(255, Math.max(0, lum * 1.02));
      aImg.data[idx + 1] = Math.min(255, Math.max(0, lum * 1.0));
      aImg.data[idx + 2] = Math.min(255, Math.max(0, lum * 0.96));
      aImg.data[idx + 3] = 255;

      const bVal = Math.min(255, Math.max(0, 60 + border * 135 + (n1 - 0.5) * 65));
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      const rVal = Math.min(255, Math.max(130, 215 - border * 30 + (1 - n1) * 35));
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(new THREE.CanvasTexture(albedo), true, maxAnisotropy, 2),
    bumpMap: configureTexture(new THREE.CanvasTexture(bump), false, maxAnisotropy, 2),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rough), false, maxAnisotropy, 2),
  };
}

function createMarbleBundle(maxAnisotropy: number): ProceduralTextureBundle {
  const size = 256;
  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const turb = fbmTileable(u, v, 6, 4, 88);
      const fine = fbmTileable(u, v, 14, 3, 199);
      const veinWave = Math.abs(Math.sin((u * 2 + v * 2 + turb * 2.2) * Math.PI * 2));
      const vein = Math.pow(1 - veinWave, 7);
      const secondaryVein = Math.pow(1 - Math.abs(Math.cos((u * 3 - v + fine * 1.8) * Math.PI * 2)), 9) * 0.45;

      const idx = (y * size + x) * 4;
      const base = 236 - turb * 16 - vein * 125 - secondaryVein * 85;
      aImg.data[idx] = Math.min(255, Math.max(0, base + vein * 8));
      aImg.data[idx + 1] = Math.min(255, Math.max(0, base + vein * 4));
      aImg.data[idx + 2] = Math.min(255, Math.max(0, base - vein * 2));
      aImg.data[idx + 3] = 255;

      const bVal = 175 - vein * 45 + (fine - 0.5) * 18;
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      const rVal = 35 + vein * 65 + fine * 20;
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(new THREE.CanvasTexture(albedo), true, maxAnisotropy, 1),
    bumpMap: configureTexture(new THREE.CanvasTexture(bump), false, maxAnisotropy, 1),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rough), false, maxAnisotropy, 1),
  };
}

function createConcreteBundle(maxAnisotropy: number): ProceduralTextureBundle {
  const size = 256;
  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const mottle = fbmTileable(u, v, 8, 4, 404);
      const fine = hash2d(x, y, 405);
      const pore = fine > 0.975 ? -36 : 0;
      const seam = y % 128 < 2 ? -22 : 0;

      const lum = 148 + (mottle - 0.5) * 34 + (fine - 0.5) * 14 + pore * 0.5 + seam;
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.min(255, Math.max(0, lum));
      aImg.data[idx + 1] = Math.min(255, Math.max(0, lum + 1));
      aImg.data[idx + 2] = Math.min(255, Math.max(0, lum + 3));
      aImg.data[idx + 3] = 255;

      const bVal = Math.min(255, Math.max(0, 145 + (mottle - 0.5) * 45 + pore * 2 + seam * 2));
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      const rVal = Math.min(255, Math.max(160, 212 + (1 - mottle) * 30));
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(new THREE.CanvasTexture(albedo), true, maxAnisotropy, 2),
    bumpMap: configureTexture(new THREE.CanvasTexture(bump), false, maxAnisotropy, 2),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rough), false, maxAnisotropy, 2),
  };
}

function createWoodBundle(maxAnisotropy: number): ProceduralTextureBundle {
  const size = 256;
  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const warp = fbmTileable(u, v * 0.25, 6, 3, 606);
      const fiber = fbmTileable(u * 4, v * 0.5, 16, 2, 607);
      const ring = 0.5 + 0.5 * Math.sin((u * 10 + warp * 2.4) * Math.PI * 2);
      const ringSharp = Math.pow(ring, 1.8);

      const idx = (y * size + x) * 4;
      const r = 132 + ringSharp * 54 + (fiber - 0.5) * 18;
      const g = 86 + ringSharp * 38 + (fiber - 0.5) * 14;
      const b = 48 + ringSharp * 24 + (fiber - 0.5) * 10;

      aImg.data[idx] = Math.min(255, Math.max(0, r));
      aImg.data[idx + 1] = Math.min(255, Math.max(0, g));
      aImg.data[idx + 2] = Math.min(255, Math.max(0, b));
      aImg.data[idx + 3] = 255;

      const bVal = 115 + ringSharp * 75 + (fiber - 0.5) * 40;
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      const rVal = 130 + (1 - ringSharp) * 55;
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(new THREE.CanvasTexture(albedo), true, maxAnisotropy, 2),
    bumpMap: configureTexture(new THREE.CanvasTexture(bump), false, maxAnisotropy, 2),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rough), false, maxAnisotropy, 2),
  };
}

function createMetalBundle(maxAnisotropy: number): ProceduralTextureBundle {
  const size = 256;
  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const rowStreak = hash2d(0, y, 707);
    for (let x = 0; x < size; x++) {
      const fine = hash2d(x, y, 708);
      const streak = rowStreak * 0.7 + fine * 0.3;
      const lum = 202 + (streak - 0.5) * 34;

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.min(255, Math.max(0, lum));
      aImg.data[idx + 1] = Math.min(255, Math.max(0, lum + 2));
      aImg.data[idx + 2] = Math.min(255, Math.max(0, lum + 6));
      aImg.data[idx + 3] = 255;

      const bVal = 128 + (streak - 0.5) * 70;
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      const rVal = 55 + streak * 45;
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(new THREE.CanvasTexture(albedo), true, maxAnisotropy, 2),
    bumpMap: configureTexture(new THREE.CanvasTexture(bump), false, maxAnisotropy, 2),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rough), false, maxAnisotropy, 2),
  };
}

function createCeramicBundle(maxAnisotropy: number): ProceduralTextureBundle {
  const size = 256;
  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const glaze = fbmTileable(u, v, 6, 3, 808);
      const speckle = hash2d(x, y, 809) > 0.992 ? -40 : 0;
      const lum = 236 + (glaze - 0.5) * 14 + speckle;
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.min(255, Math.max(0, lum));
      aImg.data[idx + 1] = Math.min(255, Math.max(0, lum - 2));
      aImg.data[idx + 2] = Math.min(255, Math.max(0, lum - 5));
      aImg.data[idx + 3] = 255;

      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = 140 + (glaze - 0.5) * 20;
      bImg.data[idx + 3] = 255;

      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = 32 + glaze * 18;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: configureTexture(new THREE.CanvasTexture(albedo), true, maxAnisotropy, 1),
    bumpMap: configureTexture(new THREE.CanvasTexture(bump), false, maxAnisotropy, 1),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rough), false, maxAnisotropy, 1),
  };
}

function createTerrazzoBundle(maxAnisotropy: number): ProceduralTextureBundle {
  const size = 256;
  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const rough = document.createElement('canvas');
  albedo.width = bump.width = rough.width = size;
  albedo.height = bump.height = rough.height = size;

  const aCtx = albedo.getContext('2d')!;
  const bCtx = bump.getContext('2d')!;
  const rCtx = rough.getContext('2d')!;

  aCtx.fillStyle = '#e5e0d8';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#a0a0a0';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#585858';
  rCtx.fillRect(0, 0, size, size);

  const chipColors = ['#b4533c', '#334155', '#d97706', '#64748b', '#0f766e', '#fef3c7'];
  for (let i = 0; i < 160; i++) {
    const cx = hash2d(i, 1, 910) * size;
    const cy = hash2d(i, 2, 910) * size;
    const radius = 3 + hash2d(i, 3, 910) * 9;
    const sides = 3 + Math.floor(hash2d(i, 4, 910) * 4);
    const color = chipColors[i % chipColors.length];

    const drawPoly = (ctx: CanvasRenderingContext2D, ox: number, oy: number) => {
      ctx.beginPath();
      for (let s = 0; s < sides; s++) {
        const ang = (s / sides) * Math.PI * 2 + hash2d(i, s + 10, 910) * 0.9;
        const rad = radius * (0.65 + hash2d(i, s + 20, 910) * 0.5);
        const px = ox + Math.cos(ang) * rad;
        const py = oy + Math.sin(ang) * rad;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    };

    // Wrap across tile borders so seamless RepeatWrapping never shows seams
    for (const dx of [-size, 0, size]) {
      for (const dy of [-size, 0, size]) {
        if (cx + dx < -20 || cx + dx > size + 20 || cy + dy < -20 || cy + dy > size + 20) continue;
        aCtx.fillStyle = color;
        drawPoly(aCtx, cx + dx, cy + dy);
        bCtx.fillStyle = '#c8c8c8';
        drawPoly(bCtx, cx + dx, cy + dy);
        rCtx.fillStyle = '#323232';
        drawPoly(rCtx, cx + dx, cy + dy);
      }
    }
  }

  return {
    map: configureTexture(new THREE.CanvasTexture(albedo), true, maxAnisotropy, 2),
    bumpMap: configureTexture(new THREE.CanvasTexture(bump), false, maxAnisotropy, 2),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rough), false, maxAnisotropy, 2),
  };
}

export class ProceduralMaterialRegistry {
  private cache = new Map<Model3DMaterialPreset, ProceduralTextureBundle>();
  private maxAnisotropy: number;

  constructor(maxAnisotropy = 4) {
    this.maxAnisotropy = Math.max(1, maxAnisotropy);
  }

  getBundle(preset: Model3DMaterialPreset): ProceduralTextureBundle | null {
    if (preset === 'auto') return null;
    const existing = this.cache.get(preset);
    if (existing) return existing;

    let bundle: ProceduralTextureBundle | null = null;
    switch (preset) {
      case 'brick':
        bundle = createBrickBundle(this.maxAnisotropy);
        break;
      case 'stone':
        bundle = createStoneBundle(this.maxAnisotropy);
        break;
      case 'marble':
        bundle = createMarbleBundle(this.maxAnisotropy);
        break;
      case 'concrete':
        bundle = createConcreteBundle(this.maxAnisotropy);
        break;
      case 'wood':
        bundle = createWoodBundle(this.maxAnisotropy);
        break;
      case 'metal':
        bundle = createMetalBundle(this.maxAnisotropy);
        break;
      case 'ceramic':
        bundle = createCeramicBundle(this.maxAnisotropy);
        break;
      case 'terrazzo':
        bundle = createTerrazzoBundle(this.maxAnisotropy);
        break;
    }

    if (bundle) {
      this.cache.set(preset, bundle);
    }
    return bundle;
  }

  dispose() {
    for (const bundle of this.cache.values()) {
      bundle.map.dispose();
      bundle.bumpMap.dispose();
      bundle.roughnessMap.dispose();
    }
    this.cache.clear();
  }
}
