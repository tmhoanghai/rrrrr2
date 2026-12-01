import JSZip from 'jszip';

export interface DocxPageInfo {
  pageNumber: number;
  preview: string;
  paragraphCount: number;
  insertStartOffset: number;
  insertEndOffset: number;
}

export interface DocxInspectionResult {
  pageCount: number;
  pages: DocxPageInfo[];
}

export interface PptxSlideInfo {
  slideNumber: number;
  path: string;
  preview: string;
}

export interface PptxInspectionResult {
  slideCount: number;
  slides: PptxSlideInfo[];
}

export interface DocumentImagePayload {
  name: string;
  dataUrl: string;
  widthPx?: number;
  heightPx?: number;
}

export interface PatchDocxOptions {
  targetPage: number;
  position: 'start' | 'end';
  text?: string;
  image?: DocumentImagePayload;
}

export interface PatchPptxOptions {
  targetSlide: number;
  text?: string;
  image?: DocumentImagePayload;
}

export interface PatchedDocumentResult {
  base64: string;
  uint8Array: Uint8Array;
  count: number;
}

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function decodeXmlText(xml: string): string {
  return xml
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function base64ToUint8Array(base64OrDataUrl: string): Uint8Array {
  const clean = base64OrDataUrl.includes(',')
    ? base64OrDataUrl.slice(base64OrDataUrl.indexOf(',') + 1)
    : base64OrDataUrl;
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function normalizeInputBytes(input: string | Uint8Array | ArrayBuffer): Uint8Array {
  if (typeof input === 'string') return base64ToUint8Array(input);
  if (input instanceof Uint8Array) return input;
  return new Uint8Array(input);
}

function parseDataUrlImage(img: DocumentImagePayload): {
  bytes: Uint8Array;
  ext: string;
  contentType: string;
} {
  const match = img.dataUrl.match(/^data:([^;]+);base64,([\s\S]+)$/i);
  const mime = (match?.[1] || 'image/png').toLowerCase();
  const base64Body = match?.[2] || img.dataUrl;
  let ext = 'png';
  let contentType = 'image/png';
  if (mime.includes('jpeg') || mime.includes('jpg')) {
    ext = 'jpg';
    contentType = 'image/jpeg';
  } else if (mime.includes('gif')) {
    ext = 'gif';
    contentType = 'image/gif';
  } else if (mime.includes('webp')) {
    ext = 'webp';
    contentType = 'image/webp';
  }
  return {
    bytes: base64ToUint8Array(base64Body),
    ext,
    contentType,
  };
}

function ensureContentTypeDefault(contentTypesXml: string, ext: string, contentType: string): string {
  const hasExt = new RegExp(`<Default[^>]*Extension=["']${ext}["']`, 'i').test(contentTypesXml);
  if (hasExt) return contentTypesXml;
  const entry = `<Default Extension="${ext}" ContentType="${contentType}"/>`;
  return contentTypesXml.replace(/<\/Types>/i, `${entry}</Types>`);
}

function getNextRelId(relsXml: string): string {
  const ids = Array.from(relsXml.matchAll(/Id=["']rId(\d+)["']/gi)).map((m) => parseInt(m[1], 10));
  const maxId = ids.length > 0 ? Math.max(...ids) : 0;
  return `rId${maxId + 1}`;
}

function ensureRelsEntry(
  relsXml: string | null,
  typeUri: string,
  target: string
): { nextXml: string; rId: string } {
  const baseXml =
    relsXml && /<\/Relationships>/i.test(relsXml)
      ? relsXml
      : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
  const rId = getNextRelId(baseXml);
  const relTag = `<Relationship Id="${rId}" Type="${typeUri}" Target="${target}"/>`;
  return {
    rId,
    nextXml: baseXml.replace(/<\/Relationships>/i, `${relTag}</Relationships>`),
  };
}

interface BodyBlockSpan {
  start: number;
  end: number;
  xml: string;
  text: string;
  hasPageBreak: boolean;
  hasTrailingPageBreakOnly: boolean;
}

function scanDocxBodyBlocks(documentXml: string): {
  bodyStart: number;
  bodyEnd: number;
  sectPrOffset: number;
  blocks: BodyBlockSpan[];
} {
  const bodyOpenMatch = documentXml.match(/<w:body(?:\s[^>]*)?>/);
  if (!bodyOpenMatch || bodyOpenMatch.index === undefined) {
    throw new Error('Invalid DOCX: missing <w:body>');
  }
  const bodyStart = bodyOpenMatch.index + bodyOpenMatch[0].length;
  const bodyCloseIdx = documentXml.lastIndexOf('</w:body>');
  if (bodyCloseIdx === -1) {
    throw new Error('Invalid DOCX: missing </w:body>');
  }

  // Find direct children of <w:body> (excluding final <w:sectPr>)
  const bodySlice = documentXml.slice(bodyStart, bodyCloseIdx);
  const sectPrMatch = bodySlice.match(/<w:sectPr\b[\s\S]*<\/w:sectPr>\s*$/);
  const effectiveEndInSlice = sectPrMatch && sectPrMatch.index !== undefined ? sectPrMatch.index : bodySlice.length;
  const sectPrOffset = bodyStart + effectiveEndInSlice;

  const blocks: BodyBlockSpan[] = [];
  let pos = 0;

  while (pos < effectiveEndInSlice) {
    const lt = bodySlice.indexOf('<', pos);
    if (lt === -1 || lt >= effectiveEndInSlice) break;

    if (bodySlice.startsWith('<!--', lt)) {
      const closeComment = bodySlice.indexOf('-->', lt + 4);
      pos = closeComment === -1 ? effectiveEndInSlice : closeComment + 3;
      continue;
    }

    const tagMatch = bodySlice.slice(lt).match(/^<([A-Za-z0-9_:-]+)/);
    if (!tagMatch) {
      pos = lt + 1;
      continue;
    }
    const tagName = tagMatch[1];
    // Scan depth for matching closing tag
    let cursor = lt;
    let depth = 0;
    let foundEnd = -1;

    while (cursor < effectiveEndInSlice) {
      const nextOpen = bodySlice.indexOf(`<${tagName}`, cursor);
      const nextClose = bodySlice.indexOf(`</${tagName}>`, cursor);

      if (nextOpen !== -1 && (nextClose === -1 || nextOpen < nextClose)) {
        const afterNameChar = bodySlice[nextOpen + tagName.length + 1];
        if (afterNameChar === '>' || afterNameChar === ' ' || afterNameChar === '\t' || afterNameChar === '\n' || afterNameChar === '/') {
          const gt = bodySlice.indexOf('>', nextOpen);
          if (gt === -1) break;
          if (bodySlice[gt - 1] === '/') {
            if (depth === 0) {
              foundEnd = gt + 1;
              break;
            }
            cursor = gt + 1;
            continue;
          }
          depth++;
          cursor = gt + 1;
          continue;
        }
        cursor = nextOpen + 1;
        continue;
      }

      if (nextClose !== -1) {
        depth--;
        cursor = nextClose + tagName.length + 3;
        if (depth <= 0) {
          foundEnd = cursor;
          break;
        }
        continue;
      }

      break;
    }

    if (foundEnd === -1) break;

    const xml = bodySlice.slice(lt, foundEnd);
    const hasExplicitPageBreak =
      /<w:br\b[^>]*w:type=["']page["']/i.test(xml) ||
      /<w:lastRenderedPageBreak\b/i.test(xml) ||
      /<w:pageBreakBefore\b/i.test(xml) ||
      /<w:sectPr\b/i.test(xml);

    const text = decodeXmlText(xml);
    const isPageBreakParagraph =
      hasExplicitPageBreak && (text.length === 0 || /<w:br\b[^>]*w:type=["']page["']/i.test(xml));

    blocks.push({
      start: bodyStart + lt,
      end: bodyStart + foundEnd,
      xml,
      text,
      hasPageBreak: hasExplicitPageBreak,
      hasTrailingPageBreakOnly: isPageBreakParagraph && text.length === 0,
    });

    pos = foundEnd;
  }

  return {
    bodyStart,
    bodyEnd: bodyCloseIdx,
    sectPrOffset,
    blocks,
  };
}

function buildDocxPagesFromScan(documentXml: string): DocxPageInfo[] {
  const { bodyStart, sectPrOffset, blocks } = scanDocxBodyBlocks(documentXml);
  if (blocks.length === 0) {
    return [
      {
        pageNumber: 1,
        preview: '',
        paragraphCount: 0,
        insertStartOffset: bodyStart,
        insertEndOffset: sectPrOffset,
      },
    ];
  }

  const hasExplicitBreaks = blocks.some((b) => b.hasPageBreak);
  const pages: DocxPageInfo[] = [];
  let pageBlocks: BodyBlockSpan[] = [];
  let charAcc = 0;

  const flushPage = (customEndOffset?: number) => {
    const first = pageBlocks[0];
    const last = pageBlocks[pageBlocks.length - 1];
    const preview =
      pageBlocks
        .map((b) => b.text)
        .filter(Boolean)
        .join(' ')
        .slice(0, 90) || `Page ${pages.length + 1}`;
    pages.push({
      pageNumber: pages.length + 1,
      preview,
      paragraphCount: pageBlocks.length,
      insertStartOffset: first ? first.start : bodyStart,
      insertEndOffset: customEndOffset ?? (last ? last.end : sectPrOffset),
    });
    pageBlocks = [];
    charAcc = 0;
  };

  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i];

    if (hasExplicitBreaks && /<w:pageBreakBefore\b/i.test(blk.xml) && pageBlocks.length > 0) {
      flushPage(blk.start);
    }

    pageBlocks.push(blk);
    charAcc += blk.text.length;

    const isEndBreak =
      hasExplicitBreaks &&
      (/<w:br\b[^>]*w:type=["']page["']/i.test(blk.xml) ||
        /<w:lastRenderedPageBreak\b/i.test(blk.xml) ||
        /<w:sectPr\b/i.test(blk.xml));

    const isHeuristicBreak =
      !hasExplicitBreaks &&
      i < blocks.length - 1 &&
      (pageBlocks.length >= 22 || charAcc >= 1800);

    if (isEndBreak) {
      // Insert before the page-break block if it's purely a break paragraph, else before the next block
      const endOffset = blk.hasTrailingPageBreakOnly ? blk.start : blk.end;
      flushPage(endOffset);
    } else if (isHeuristicBreak) {
      flushPage(blk.end);
    }
  }

  if (pageBlocks.length > 0) {
    flushPage(sectPrOffset);
  }

  return pages.length > 0
    ? pages
    : [
        {
          pageNumber: 1,
          preview: '',
          paragraphCount: 0,
          insertStartOffset: bodyStart,
          insertEndOffset: sectPrOffset,
        },
      ];
}

export async function inspectDocxPages(
  input: string | Uint8Array | ArrayBuffer
): Promise<DocxInspectionResult> {
  const zip = await JSZip.loadAsync(normalizeInputBytes(input));
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('Invalid DOCX: missing word/document.xml');
  }
  const xml = await docFile.async('string');
  const pages = buildDocxPagesFromScan(xml);
  return {
    pageCount: pages.length,
    pages,
  };
}

function buildDocxTextParagraphsXml(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      if (!line.trim()) return '<w:p/>';
      return `<w:p><w:r><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`;
    })
    .join('');
}

function buildDocxImageParagraphXml(rId: string, docPrId: number, name: string, widthPx = 420, heightPx = 280): string {
  const maxEmuW = 5400000; // ~5.9 in
  const rawCx = Math.max(914400, Math.round(widthPx * 9525));
  const cx = Math.min(maxEmuW, rawCx);
  const ratio = widthPx > 0 && heightPx > 0 ? heightPx / widthPx : 0.66;
  const cy = Math.max(600000, Math.round(cx * ratio));
  const safeName = escapeXml(name || `image_${docPrId}`);

  return (
    `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" ` +
    `xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">` +
    `<wp:extent cx="${cx}" cy="${cy}"/>` +
    `<wp:effectExtent l="0" t="0" r="0" b="0"/>` +
    `<wp:docPr id="${docPrId}" name="${safeName}"/>` +
    `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
    `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:nvPicPr><pic:cNvPr id="${docPrId}" name="${safeName}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${rId}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/>` +
    `<a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
  );
}

export async function patchDocxInPlace(
  input: string | Uint8Array | ArrayBuffer,
  options: PatchDocxOptions
): Promise<PatchedDocumentResult> {
  const zip = await JSZip.loadAsync(normalizeInputBytes(input));
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('Invalid DOCX: missing word/document.xml');
  }
  const xml = await docFile.async('string');
  const pages = buildDocxPagesFromScan(xml);
  const pageIdx = Math.max(0, Math.min(pages.length - 1, (options.targetPage || 1) - 1));
  const target = pages[pageIdx];

  let insertXml = '';
  if (options.text && options.text.trim()) {
    insertXml += buildDocxTextParagraphsXml(options.text);
  }

  if (options.image?.dataUrl) {
    const parsedImg = parseDataUrlImage(options.image);
    const mediaFilename = `tm_insert_${Date.now()}_${Math.floor(Math.random() * 10000)}.${parsedImg.ext}`;
    zip.file(`word/media/${mediaFilename}`, parsedImg.bytes);

    const ctXml = await zip.file('[Content_Types].xml')?.async('string');
    if (ctXml) {
      zip.file('[Content_Types].xml', ensureContentTypeDefault(ctXml, parsedImg.ext, parsedImg.contentType));
    }

    const relsPath = 'word/_rels/document.xml.rels';
    const existingRels = (await zip.file(relsPath)?.async('string')) ?? null;
    const { nextXml: updatedRels, rId } = ensureRelsEntry(
      existingRels,
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
      `media/${mediaFilename}`
    );
    zip.file(relsPath, updatedRels);

    const existingIds = Array.from(xml.matchAll(/<wp:docPr[^>]*id=["'](\d+)["']/gi)).map((m) =>
      parseInt(m[1], 10)
    );
    const nextDocPrId = existingIds.length > 0 ? Math.max(...existingIds) + 1 : 101;
    insertXml += buildDocxImageParagraphXml(
      rId,
      nextDocPrId,
      options.image.name,
      options.image.widthPx,
      options.image.heightPx
    );
  }

  if (!insertXml) {
    const out = await zip.generateAsync({ type: 'uint8array' });
    return { base64: uint8ArrayToBase64(out), uint8Array: out, count: pages.length };
  }

  const offset = options.position === 'start' ? target.insertStartOffset : target.insertEndOffset;
  const nextDocXml = xml.slice(0, offset) + insertXml + xml.slice(offset);
  zip.file('word/document.xml', nextDocXml);

  const outBytes = await zip.generateAsync({ type: 'uint8array' });
  const nextInspect = buildDocxPagesFromScan(nextDocXml);
  return {
    base64: uint8ArrayToBase64(outBytes),
    uint8Array: outBytes,
    count: nextInspect.length,
  };
}

async function resolveOrderedSlidePaths(zip: JSZip): Promise<string[]> {
  const presXml = await zip.file('ppt/presentation.xml')?.async('string');
  const presRelsXml = await zip.file('ppt/_rels/presentation.xml.rels')?.async('string');

  if (presXml && presRelsXml) {
    const rIdToTarget = new Map<string, string>();
    for (const m of presRelsXml.matchAll(/<Relationship\b[^>]*>/gi)) {
      const tag = m[0];
      const idM = tag.match(/Id=["']([^"']+)["']/i);
      const tgtM = tag.match(/Target=["']([^"']+)["']/i);
      if (idM && tgtM) {
        const cleanTarget = tgtM[1].replace(/^\/+/, '');
        rIdToTarget.set(idM[1], cleanTarget.startsWith('ppt/') ? cleanTarget : `ppt/${cleanTarget}`);
      }
    }
    const ordered: string[] = [];
    for (const m of presXml.matchAll(/<p:sldId\b[^>]*r:id=["']([^"']+)["']/gi)) {
      const path = rIdToTarget.get(m[1]);
      if (path && zip.file(path)) ordered.push(path);
    }
    if (ordered.length > 0) return ordered;
  }

  return Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
    .sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      const nb = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      return na - nb;
    });
}

export async function inspectPptxSlides(
  input: string | Uint8Array | ArrayBuffer
): Promise<PptxInspectionResult> {
  const zip = await JSZip.loadAsync(normalizeInputBytes(input));
  const slidePaths = await resolveOrderedSlidePaths(zip);
  const slides: PptxSlideInfo[] = [];

  for (let i = 0; i < slidePaths.length; i++) {
    const p = slidePaths[i];
    const xml = (await zip.file(p)?.async('string')) || '';
    const texts = Array.from(xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/gi))
      .map((m) => decodeXmlText(m[1]))
      .filter(Boolean);
    slides.push({
      slideNumber: i + 1,
      path: p,
      preview: texts.join(' · ').slice(0, 90) || `Slide ${i + 1}`,
    });
  }

  return {
    slideCount: slides.length,
    slides,
  };
}

function buildPptxTextShapeXml(spId: number, text: string): string {
  const paragraphs = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(
      (line) =>
        `<a:p><a:r><a:rPr lang="en-US" sz="1600" dirty="0"><a:solidFill><a:srgbClr val="111827"/></a:solidFill></a:rPr><a:t>${escapeXml(
          line
        )}</a:t></a:r></a:p>`
    )
    .join('');

  return (
    `<p:sp>` +
    `<p:nvSpPr><p:cNvPr id="${spId}" name="Inserted Text ${spId}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr>` +
    `<a:xfrm><a:off x="609600" y="5100000"/><a:ext cx="7924800" cy="1150000"/></a:xfrm>` +
    `<a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom>` +
    `<a:solidFill><a:srgbClr val="F8FAFC"><a:alpha val="90000"/></a:srgbClr></a:solidFill>` +
    `</p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720"/><a:lstStyle/>${paragraphs}</p:txBody>` +
    `</p:sp>`
  );
}

function buildPptxPictureXml(
  spId: number,
  rId: string,
  name: string,
  widthPx = 360,
  heightPx = 240
): string {
  const maxCx = 4200000;
  const cx = Math.min(maxCx, Math.max(1200000, Math.round(widthPx * 9525)));
  const ratio = widthPx > 0 && heightPx > 0 ? heightPx / widthPx : 0.66;
  const cy = Math.max(900000, Math.round(cx * ratio));
  const safeName = escapeXml(name || `image_${spId}`);

  return (
    `<p:pic>` +
    `<p:nvPicPr><p:cNvPr id="${spId}" name="${safeName}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
    `<p:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr><a:xfrm><a:off x="4600000" y="1600000"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
    `</p:pic>`
  );
}

export async function patchPptxInPlace(
  input: string | Uint8Array | ArrayBuffer,
  options: PatchPptxOptions
): Promise<PatchedDocumentResult> {
  const zip = await JSZip.loadAsync(normalizeInputBytes(input));
  const slidePaths = await resolveOrderedSlidePaths(zip);
  if (slidePaths.length === 0) {
    throw new Error('Invalid PPTX: no slides found');
  }

  const slideIdx = Math.max(0, Math.min(slidePaths.length - 1, (options.targetSlide || 1) - 1));
  const slidePath = slidePaths[slideIdx];
  const slideXml = await zip.file(slidePath)?.async('string');
  if (!slideXml || !/<\/p:spTree>/i.test(slideXml)) {
    throw new Error(`Invalid PPTX slide XML: ${slidePath}`);
  }

  const existingIds = Array.from(slideXml.matchAll(/<p:cNvPr[^>]*id=["'](\d+)["']/gi)).map((m) =>
    parseInt(m[1], 10)
  );
  let nextSpId = existingIds.length > 0 ? Math.max(...existingIds) + 1 : 200;

  let appendXml = '';
  if (options.text && options.text.trim()) {
    appendXml += buildPptxTextShapeXml(nextSpId++, options.text);
  }

  if (options.image?.dataUrl) {
    const parsedImg = parseDataUrlImage(options.image);
    const mediaFilename = `tm_slide_${Date.now()}_${Math.floor(Math.random() * 10000)}.${parsedImg.ext}`;
    zip.file(`ppt/media/${mediaFilename}`, parsedImg.bytes);

    const ctXml = await zip.file('[Content_Types].xml')?.async('string');
    if (ctXml) {
      zip.file('[Content_Types].xml', ensureContentTypeDefault(ctXml, parsedImg.ext, parsedImg.contentType));
    }

    const slideFileName = slidePath.split('/').pop()!;
    const relsPath = `ppt/slides/_rels/${slideFileName}.rels`;
    const existingRels = (await zip.file(relsPath)?.async('string')) ?? null;
    const { nextXml: updatedRels, rId } = ensureRelsEntry(
      existingRels,
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
      `../media/${mediaFilename}`
    );
    zip.file(relsPath, updatedRels);

    appendXml += buildPptxPictureXml(
      nextSpId++,
      rId,
      options.image.name,
      options.image.widthPx,
      options.image.heightPx
    );
  }

  if (appendXml) {
    const updatedSlideXml = slideXml.replace(/<\/p:spTree>/i, `${appendXml}</p:spTree>`);
    zip.file(slidePath, updatedSlideXml);
  }

  const outBytes = await zip.generateAsync({ type: 'uint8array' });
  return {
    base64: uint8ArrayToBase64(outBytes),
    uint8Array: outBytes,
    count: slidePaths.length,
  };
}
