import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import {
  inspectDocxPages,
  patchDocxInPlace,
  inspectPptxSlides,
  patchPptxInPlace,
} from '../src/lib/documentPatcher';

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2Z0AAAAASUVORK5CYII=';

async function createSyntheticDocx(): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '</Types>'
  );
  zip.file(
    'word/_rels/document.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>'
  );
  zip.file(
    'word/document.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:body>' +
      '<w:p><w:r><w:t>Page One Original</w:t></w:r></w:p>' +
      '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' +
      '<w:p><w:r><w:t>Page Two Original</w:t></w:r></w:p>' +
      '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' +
      '<w:p><w:r><w:t>Page Three Original</w:t></w:r></w:p>' +
      '<w:sectPr/>' +
      '</w:body>' +
      '</w:document>'
  );
  return zip.generateAsync({ type: 'uint8array' });
}

async function createSyntheticPptx(): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '</Types>'
  );
  zip.file(
    'ppt/presentation.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<p:sldIdLst>' +
      '<p:sldId id="256" r:id="rId1"/>' +
      '<p:sldId id="257" r:id="rId2"/>' +
      '</p:sldIdLst>' +
      '</p:presentation>'
  );
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>' +
      '</Relationships>'
  );
  const mkSlide = (label: string) =>
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<p:cSld><p:spTree>' +
    '<p:sp><p:txBody><a:p><a:r><a:t>' +
    label +
    '</a:t></a:r></a:p></p:txBody></p:sp>' +
    '</p:spTree></p:cSld></p:sld>';
  zip.file('ppt/slides/slide1.xml', mkSlide('Slide One Keep'));
  zip.file('ppt/slides/slide2.xml', mkSlide('Slide Two Keep'));
  return zip.generateAsync({ type: 'uint8array' });
}

describe('Zero-Quota In-Place DOCX & PPTX Document Patcher', () => {
  it('inspects DOCX pages and inserts text + PNG on page 2 while preserving page 1 and page 3', async () => {
    const bytes = await createSyntheticDocx();
    const inspected = await inspectDocxPages(bytes);
    expect(inspected.pageCount).toBe(3);
    expect(inspected.pages[0].preview).toContain('Page One Original');
    expect(inspected.pages[1].preview).toContain('Page Two Original');
    expect(inspected.pages[2].preview).toContain('Page Three Original');

    const patched = await patchDocxInPlace(bytes, {
      targetPage: 2,
      position: 'end',
      text: 'Inserted On Page Two',
      image: { name: 'diagram.png', dataUrl: TINY_PNG_DATA_URL, widthPx: 200, heightPx: 100 },
    });

    expect(patched.count).toBe(3);
    const outZip = await JSZip.loadAsync(patched.uint8Array);
    const docXml = await outZip.file('word/document.xml')!.async('string');
    const relsXml = await outZip.file('word/_rels/document.xml.rels')!.async('string');
    const ctXml = await outZip.file('[Content_Types].xml')!.async('string');

    // Original content preserved on every page
    expect(docXml).toContain('Page One Original');
    expect(docXml).toContain('Page Two Original');
    expect(docXml).toContain('Page Three Original');

    // Inserted text and drawing sit strictly between Page Two Original and Page Three Original
    const p2Idx = docXml.indexOf('Page Two Original');
    const insIdx = docXml.indexOf('Inserted On Page Two');
    const drawIdx = docXml.indexOf('<w:drawing>');
    const p3Idx = docXml.indexOf('Page Three Original');
    expect(insIdx).toBeGreaterThan(p2Idx);
    expect(drawIdx).toBeGreaterThan(insIdx);
    expect(drawIdx).toBeLessThan(p3Idx);

    // Media file and relationship registered
    const mediaKeys = Object.keys(outZip.files).filter((k) => k.startsWith('word/media/') && !outZip.files[k].dir);
    expect(mediaKeys.length).toBe(1);
    expect(relsXml).toContain('media/');
    expect(ctXml).toContain('Extension="png"');
  });

  it('inspects PPTX slides and inserts text + PNG strictly into target slide 2 without modifying slide 1', async () => {
    const bytes = await createSyntheticPptx();
    const inspected = await inspectPptxSlides(bytes);
    expect(inspected.slideCount).toBe(2);
    expect(inspected.slides[0].preview).toContain('Slide One Keep');
    expect(inspected.slides[1].preview).toContain('Slide Two Keep');

    const patched = await patchPptxInPlace(bytes, {
      targetSlide: 2,
      text: 'Slide Two Note',
      image: { name: 'badge.png', dataUrl: TINY_PNG_DATA_URL },
    });

    expect(patched.count).toBe(2);
    const outZip = await JSZip.loadAsync(patched.uint8Array);
    const slide1Xml = await outZip.file('ppt/slides/slide1.xml')!.async('string');
    const slide2Xml = await outZip.file('ppt/slides/slide2.xml')!.async('string');
    const slide2Rels = await outZip.file('ppt/slides/_rels/slide2.xml.rels')!.async('string');

    expect(slide1Xml).not.toContain('Slide Two Note');
    expect(slide1Xml).not.toContain('<p:pic>');
    expect(slide2Xml).toContain('Slide Two Keep');
    expect(slide2Xml).toContain('Slide Two Note');
    expect(slide2Xml).toContain('<p:pic>');
    expect(slide2Rels).toContain('../media/');
    const mediaKeys = Object.keys(outZip.files).filter((k) => k.startsWith('ppt/media/') && !outZip.files[k].dir);
    expect(mediaKeys.length).toBe(1);
  });
});
