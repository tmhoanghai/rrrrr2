import { describe, it, expect } from 'vitest';
import {
  applySurgicalPatch,
  extractFilePatchesFromMarkdown,
  inspectTextPages,
  insertIntoTextAtTarget,
} from '../src/lib/filePatcher';

describe('Surgical File Patcher & Long-File Text Insertion', () => {
  it('applies SEARCH/REPLACE, INSERT_AFTER, and AT_LINE hunks while keeping untouched lines intact', () => {
    const original = [
      'line 1: header',
      'line 2: const alpha = 1;',
      'line 3: const beta = 2;',
      'line 4: footer',
    ].join('\n');

    const patchBody = [
      '<<<<<<< SEARCH',
      'line 2: const alpha = 1;',
      '=======',
      'line 2: const alpha = 42;',
      '>>>>>>> REPLACE',
    ].join('\n');

    const res1 = applySurgicalPatch(original, patchBody);
    expect(res1.appliedHunks).toBe(1);
    expect(res1.failedHunks).toBe(0);
    expect(res1.nextContent).toContain('line 2: const alpha = 42;');
    expect(res1.nextContent).toContain('line 1: header');
    expect(res1.nextContent).toContain('line 3: const beta = 2;');
    expect(res1.nextContent).toContain('line 4: footer');

    const res2 = applySurgicalPatch(res1.nextContent, [
      { kind: 'insert_after', search: 'line 3: const beta = 2;', replace: 'line 3.5: const gamma = 3;' },
      { kind: 'at_line', line: 1, replace: '// inserted at line 1' },
    ]);
    expect(res2.appliedHunks).toBe(2);
    const outLines = res2.nextContent.split('\n');
    expect(outLines[1]).toBe('// inserted at line 1');
    expect(res2.nextContent).toContain('line 3.5: const gamma = 3;');
    expect(res2.nextContent).toContain('line 4: footer');
  });

  it('extracts PATCH_FILE blocks cleanly from AI markdown responses', () => {
    const md = [
      'Here is a fast patch for the file:',
      '',
      'PATCH_FILE: src/demo.ts',
      '```diff',
      '<<<<<<< SEARCH',
      'export const v = 1;',
      '=======',
      'export const v = 2;',
      '>>>>>>> REPLACE',
      '```',
    ].join('\n');

    const patches = extractFilePatchesFromMarkdown(md);
    expect(patches).toHaveLength(1);
    expect(patches[0].path).toBe('src/demo.ts');
    expect(patches[0].hunks).toHaveLength(1);
    expect(patches[0].hunks[0].kind).toBe('replace');
  });

  it('inspects text pages and inserts text/images in-place on target page without altering other pages', () => {
    const page1 = Array.from({ length: 10 }, (_, i) => `P1 line ${i + 1}`).join('\n');
    const page2 = Array.from({ length: 10 }, (_, i) => `P2 line ${i + 1}`).join('\n');
    const page3 = Array.from({ length: 10 }, (_, i) => `P3 line ${i + 1}`).join('\n');
    const doc = `${page1}\n--- page break ---\n${page2}\n--- page break ---\n${page3}`;

    const pages = inspectTextPages(doc);
    expect(pages).toHaveLength(3);
    expect(pages[1].pageNumber).toBe(2);

    const updated = insertIntoTextAtTarget(doc, 'notes.md', {
      targetPage: 2,
      position: 'end',
      text: 'Added note on page 2',
      image: {
        name: 'chart.png',
        dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2Z0AAAAASUVORK5CYII=',
      },
    });

    const pagesAfter = inspectTextPages(updated);
    expect(pagesAfter).toHaveLength(3);
    expect(updated).toContain('Added note on page 2');
    expect(updated).toContain('![chart.png](data:image/png;base64,');
    // Page 1 and Page 3 remain completely untouched
    expect(updated.startsWith(page1)).toBe(true);
    expect(updated.endsWith(page3)).toBe(true);
  });
});
