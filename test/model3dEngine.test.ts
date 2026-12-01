import { describe, expect, it } from 'vitest';
import {
  extractLatheObjectFromPixels,
  extractVolumetricObjectFromPixels,
  parseModel3DPayload,
  segmentForegroundFromPixels,
} from '../src/lib/model3dEngine';

function createSyntheticRgba(
  width: number,
  height: number,
  paint: (x: number, y: number) => [number, number, number, number]
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = paint(x, y);
      const i = (y * width + x) * 4;
      buf[i] = r;
      buf[i + 1] = g;
      buf[i + 2] = b;
      buf[i + 3] = a;
    }
  }
  return buf;
}

describe('model3dEngine 2D-to-3D reconstruction', () => {
  it('segments transparent-alpha cutout accurately', () => {
    const w = 32;
    const h = 32;
    const pixels = createSyntheticRgba(w, h, (x, y) => {
      const dist = Math.hypot(x - 15.5, y - 15.5);
      return dist <= 8 ? [40, 130, 220, 255] : [0, 0, 0, 0];
    });

    const seg = segmentForegroundFromPixels(pixels, w, h);
    expect(seg.mask[0]).toBe(0);
    expect(seg.mask[16 * w + 16]).toBe(1);
    expect(seg.bounds.minX).toBeGreaterThanOrEqual(6);
    expect(seg.bounds.maxX).toBeLessThanOrEqual(25);
    expect(seg.foregroundRatio).toBeGreaterThan(0.1);
    expect(seg.foregroundRatio).toBeLessThan(0.45);
  });

  it('strips uniform studio background while keeping enclosed white highlight inside object', () => {
    const w = 40;
    const h = 40;
    const pixels = createSyntheticRgba(w, h, (x, y) => {
      const dist = Math.hypot(x - 20, y - 20);
      if (dist <= 3) return [255, 255, 255, 255]; // enclosed white highlight inside subject
      if (dist <= 12) return [180, 60, 45, 255]; // solid red subject
      return [255, 255, 255, 255]; // outer white studio background
    });

    const seg = segmentForegroundFromPixels(pixels, w, h);
    // Outer corners stripped
    expect(seg.mask[0]).toBe(0);
    expect(seg.mask[(h - 1) * w + (w - 1)]).toBe(0);
    // Object ring kept
    expect(seg.mask[20 * w + 12]).toBe(1);
    // Enclosed highlight inside object preserved via border-connected flood fill
    expect(seg.mask[20 * w + 20]).toBe(1);
  });

  it('extracts closed double-sided volumetric mesh with valid UVs and stripped background triangles', () => {
    const w = 48;
    const h = 48;
    const pixels = createSyntheticRgba(w, h, (x, y) => {
      const inBox = x >= 14 && x <= 34 && y >= 10 && y <= 38;
      return inBox ? [60, 140, 210, 255] : [245, 245, 245, 255];
    });

    const mesh = extractVolumetricObjectFromPixels(pixels, w, h, 36, 36, 0.9, 3.2);
    expect(mesh.mode).toBe('volumetric');
    expect(mesh.positions.length).toBe(36 * 36 * 2 * 3);
    expect(mesh.uvs.length).toBe(36 * 36 * 2 * 2);
    expect(mesh.boundsMin[2]).toBeLessThan(-0.05);
    expect(mesh.boundsMax[2]).toBeGreaterThan(0.05);

    // Stripped background means total triangles < full double-sided grid
    const fullDoubleGridIndices = 35 * 35 * 12;
    expect(mesh.indices.length).toBeGreaterThan(0);
    expect(mesh.indices.length).toBeLessThan(fullDoubleGridIndices);

    for (let i = 0; i < mesh.uvs.length; i++) {
      expect(mesh.uvs[i]).toBeGreaterThanOrEqual(0);
      expect(mesh.uvs[i]).toBeLessThanOrEqual(1);
    }
  });

  it('reconstructs 360-degree lathe mesh from radially symmetric silhouette', () => {
    const w = 40;
    const h = 56;
    const pixels = createSyntheticRgba(w, h, (x, y) => {
      // Bottle silhouette: narrow neck at top, wider body at bottom
      const halfWidth = y < 20 ? 4 : 11;
      const inBottle = y >= 6 && y <= 50 && Math.abs(x - 20) <= halfWidth;
      return inBottle ? [40, 120, 90, 255] : [255, 255, 255, 255];
    });

    const lathe = extractLatheObjectFromPixels(pixels, w, h, 32, 24, 3.0);
    expect(lathe.mode).toBe('lathe');
    expect(lathe.boundsMin[0]).toBeLessThan(-0.2);
    expect(lathe.boundsMax[0]).toBeGreaterThan(0.2);
    expect(lathe.boundsMin[2]).toBeLessThan(-0.2);
    expect(lathe.boundsMax[2]).toBeGreaterThan(0.2);
    expect(lathe.indices.length).toBe((32 - 1) * 24 * 6);
  });

  it('parses image_3d reconMode/depth and extrude CAD primitives accurately', () => {
    const imgSpec = parseModel3DPayload(
      JSON.stringify({
        title: 'Ceramic Vase 3D',
        category: 'image_3d',
        image: 'attach://img_vase',
        reconMode: 'lathe',
        depth: 1.15,
      })
    );
    expect(imgSpec.category).toBe('image_3d');
    expect(imgSpec.imageSource).toBe('attach://img_vase');
    expect(imgSpec.reconMode).toBe('lathe');
    expect(imgSpec.depthScale).toBeCloseTo(1.15, 2);
    expect(imgSpec.autoRotate).toBe(true);

    const extrudeSpec = parseModel3DPayload(
      JSON.stringify({
        title: 'Custom Bracket',
        category: 'design_3d',
        parts: [
          {
            id: 'bracket',
            label: 'L-Bracket',
            type: 'extrude',
            size: [1.2, 1.0, 0.3],
            points2d: [
              [-0.5, -0.5],
              [0.5, -0.5],
              [0.5, -0.1],
              [-0.1, -0.1],
              [-0.1, 0.5],
              [-0.5, 0.5],
            ],
          },
        ],
      })
    );
    expect(extrudeSpec.parts).toHaveLength(1);
    expect(extrudeSpec.parts[0].type).toBe('extrude');
    expect(extrudeSpec.parts[0].points2d).toHaveLength(6);
  });

  it('preserves light-colored T-pose character limbs against light gray studio background', () => {
    const w = 80;
    const h = 80;
    const pixels = createSyntheticRgba(w, h, (x, y) => {
      if (Math.hypot(x - 40, y - 16) <= 7) return [130, 65, 35, 255];
      if (x >= 33 && x <= 47 && y >= 24 && y <= 56) return [245, 245, 248, 255];
      if (y >= 26 && y <= 31 && x >= 10 && x <= 70) return [248, 248, 250, 255];
      if (y > 56 && y <= 72 && ((x >= 35 && x <= 38) || (x >= 42 && x <= 45))) return [55, 50, 62, 255];
      return [218, 218, 218, 255];
    });

    const seg = segmentForegroundFromPixels(pixels, w, h);
    expect(seg.mask[0]).toBe(0);
    expect(seg.mask[16 * w + 40]).toBe(1);
    expect(seg.mask[40 * w + 40]).toBe(1);
    expect(seg.mask[28 * w + 15]).toBe(1);
    expect(seg.mask[28 * w + 65]).toBe(1);
    expect(seg.mask[64 * w + 36]).toBe(1);

    const vol = extractVolumetricObjectFromPixels(pixels, w, h, 56, 56, 0.95, 3.2);
    expect(vol.mode).toBe('volumetric');
    expect(vol.indices.length).toBeGreaterThan(0);
    expect(vol.boundsMax[2]).toBeGreaterThan(0.15);
    expect(vol.boundsMin[2]).toBeLessThan(-0.15);
  });
});

