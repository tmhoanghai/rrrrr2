import { describe, it, expect } from 'vitest';
import { Language } from '../src/types';
import { getUiExtras } from '../src/lib/i18nExtended';
import { buildKinematicsTimeGraph } from '../src/lib/kinematicsEngine';
import { buildAlgorithmTrace } from '../src/lib/algorithmVisualizer';
import { parseBigOSpecsFromPayload, buildBigODataset } from '../src/lib/bigOEngine';

const VIET_DIACRITICS_RE = /[ăđơưĂĐƠƯạảãầấậẩẫằắặẳẵẹẻẽềếệểễỉịọỏõồốộổỗờớợởỡụủũừứựửữỳýỵỷỹẠẢÃẦẤẬẨẪẰẮẶẲẴẸẺẼỀẾỆỂỄỈỊỌỎÕỒỐỘỔỖỜỚỢỞỠỤỦŨỪỨỰỬỮỲÝỴỶỸ]/;

function collectLeafStrings(obj: unknown, prefix = ''): Array<{ path: string; value: string }> {
  if (typeof obj === 'string') {
    return [{ path: prefix, value: obj }];
  }
  if (Array.isArray(obj)) {
    return obj.flatMap((item, idx) => collectLeafStrings(item, `${prefix}[${idx}]`));
  }
  if (obj && typeof obj === 'object') {
    return Object.entries(obj).flatMap(([k, v]) =>
      collectLeafStrings(v, prefix ? `${prefix}.${k}` : k)
    );
  }
  return [];
}

function extractPlaceholders(str: string): string[] {
  return Array.from(new Set(Array.from(str.matchAll(/\{(\w+)\}/g)).map((m) => m[1]))).sort();
}

describe('i18n Completeness Across All 7 Languages', () => {
  const allLangs = Object.values(Language);
  const enLeaves = collectLeafStrings(getUiExtras(Language.ENGLISH));
  const enMap = new Map(enLeaves.map((x) => [x.path, x.value]));

  it('has non-empty leaf strings, matching placeholders, and zero Vietnamese leaks in non-VI locales', () => {
    expect(allLangs.length).toBe(7);

    for (const lang of allLangs) {
      const pack = getUiExtras(lang);
      const leaves = collectLeafStrings(pack);
      expect(leaves.length).toBeGreaterThan(100);

      for (const { path, value } of leaves) {
        expect(value.trim().length, `${lang}:${path} should be non-empty`).toBeGreaterThan(0);

        const enVal = enMap.get(path);
        if (enVal !== undefined) {
          const enPlaceholders = extractPlaceholders(enVal);
          for (const ph of extractPlaceholders(value)) {
            expect(
              enPlaceholders,
              `${lang}:${path} has unknown placeholder {${ph}}`
            ).toContain(ph);
          }
        }

        if (lang !== Language.VIETNAMESE) {
          expect(
            VIET_DIACRITICS_RE.test(value),
            `${lang}:${path} leaked Vietnamese text: "${value}"`
          ).toBe(false);
        }
      }
    }
  });

  it('localizes kinematics, algorithm trace, and big-O engines in English without Vietnamese text', () => {
    const kin = buildKinematicsTimeGraph(
      {
        timeUnit: 's',
        speedUnit: 'm/s',
        distanceUnit: 'm',
        phases: [
          { duration: 4, v0: 0, v1: 8 },
          { duration: 6, speed: 8 },
        ],
      },
      Language.ENGLISH
    );
    expect(kin.series.length).toBeGreaterThanOrEqual(2);
    expect(kin.series.some((s) => VIET_DIACRITICS_RE.test(s))).toBe(false);

    const trace = buildAlgorithmTrace(
      {
        algorithm: 'bfs_vs_dfs',
        nodes: ['A', 'B', 'C', 'D'],
        edges: [
          ['A', 'B'],
          ['A', 'C'],
          ['B', 'D'],
        ],
        start: 'A',
      },
      Language.ENGLISH
    );
    expect(trace.steps.length).toBeGreaterThan(0);
    expect(VIET_DIACRITICS_RE.test(trace.title)).toBe(false);
    for (const step of trace.steps) {
      expect(VIET_DIACRITICS_RE.test(step.title)).toBe(false);
      expect(VIET_DIACRITICS_RE.test(step.description)).toBe(false);
    }

    const { specs, nMax } = parseBigOSpecsFromPayload(
      { type: 'big_o', functions: ['O(1)', 'O(n)', 'O(n log n)', 'O(n^2)'], domain: [1, 128] },
      Language.ENGLISH
    );
    const dataset = buildBigODataset(specs, nMax, 64, false, 16, Language.ENGLISH);
    expect(dataset.summaries.length).toBe(4);
    for (const s of dataset.summaries) {
      expect(VIET_DIACRITICS_RE.test(s.label)).toBe(false);
      expect(VIET_DIACRITICS_RE.test(s.formattedOps)).toBe(false);
      expect(VIET_DIACRITICS_RE.test(s.estimatedRuntime)).toBe(false);
    }
  });
});
