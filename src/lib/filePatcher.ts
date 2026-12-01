export interface PatchHunk {
  kind: 'replace' | 'insert_after' | 'insert_before' | 'append' | 'prepend' | 'at_line';
  search?: string;
  replace: string;
  line?: number;
}

export interface ParsedFilePatch {
  path: string;
  language: string;
  rawBody: string;
  hunks: PatchHunk[];
}

export interface TextPageInfo {
  pageNumber: number;
  startLine: number; // 1-indexed
  endLine: number;   // 1-indexed
  preview: string;
}

function cleanPatchPath(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^[*_`"'<]+|[*_`"'<>]+$/g, '')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .trim();
}

export function isSurgicalPatchBody(body: string): boolean {
  if (!body) return false;
  if (/<<<<<<<\s*SEARCH[\s\S]*?=======[\s\S]*?>>>>>>>\s*REPLACE/i.test(body)) {
    return true;
  }
  if (/^\s*(?:INSERT_AFTER|INSERT_BEFORE|APPEND|PREPEND|AT_LINE)\s*:/im.test(body)) {
    return true;
  }
  return false;
}

export function parsePatchHunks(rawBody: string): PatchHunk[] {
  const normalized = rawBody.replace(/\r\n/g, '\n');
  const hunks: PatchHunk[] = [];

  // 1) Standard SEARCH / REPLACE blocks
  const srRegex = /<<<<<<<\s*SEARCH\s*\n([\s\S]*?)\n=======\s*\n([\s\S]*?)\n>>>>>>>\s*REPLACE/gi;
  let m: RegExpExecArray | null;
  let matchedAnySr = false;
  while ((m = srRegex.exec(normalized)) !== null) {
    matchedAnySr = true;
    hunks.push({
      kind: 'replace',
      search: m[1],
      replace: m[2],
    });
  }
  if (matchedAnySr) {
    return hunks;
  }

  // 2) Directive-based surgical edits:
  //    INSERT_AFTER: <anchor>
  //    <<<CONTENT
  //    ...
  //    CONTENT>>>
  //    or single/multi-section APPEND: / PREPEND: / AT_LINE: 42
  const directiveRegex =
    /(?:^|\n)(INSERT_AFTER|INSERT_BEFORE|APPEND|PREPEND|AT_LINE)\s*:\s*([^\n]*)\n([\s\S]*?)(?=\n(?:INSERT_AFTER|INSERT_BEFORE|APPEND|PREPEND|AT_LINE)\s*:|$)/gi;
  let dm: RegExpExecArray | null;
  while ((dm = directiveRegex.exec(normalized)) !== null) {
    const tag = dm[1].toUpperCase();
    const arg = dm[2].trim();
    let payload = dm[3];
    const fenced = payload.match(/^\s*<<<(?:CONTENT)?\s*\n([\s\S]*?)\n(?:CONTENT)?>>>\s*$/);
    if (fenced) payload = fenced[1];

    if (tag === 'INSERT_AFTER') {
      hunks.push({ kind: 'insert_after', search: arg, replace: payload });
    } else if (tag === 'INSERT_BEFORE') {
      hunks.push({ kind: 'insert_before', search: arg, replace: payload });
    } else if (tag === 'APPEND') {
      hunks.push({ kind: 'append', replace: arg ? `${arg}\n${payload}` : payload });
    } else if (tag === 'PREPEND') {
      hunks.push({ kind: 'prepend', replace: arg ? `${arg}\n${payload}` : payload });
    } else if (tag === 'AT_LINE') {
      const lineNum = Math.max(1, parseInt(arg, 10) || 1);
      hunks.push({ kind: 'at_line', line: lineNum, replace: payload });
    }
  }

  return hunks;
}

function findFuzzyLineRange(
  lines: string[],
  searchLines: string[]
): { startIdx: number; endIdx: number } | null {
  if (searchLines.length === 0) return null;
  const trimmedSearch = searchLines.map((l) => l.trim());
  for (let i = 0; i <= lines.length - searchLines.length; i++) {
    let ok = true;
    for (let j = 0; j < searchLines.length; j++) {
      if (lines[i + j].trim() !== trimmedSearch[j]) {
        ok = false;
        break;
      }
    }
    if (ok) {
      return { startIdx: i, endIdx: i + searchLines.length };
    }
  }
  return null;
}

export function applySurgicalPatch(
  originalContent: string,
  patchBodyOrHunks: string | PatchHunk[]
): { nextContent: string; appliedHunks: number; failedHunks: number } {
  const hunks = typeof patchBodyOrHunks === 'string' ? parsePatchHunks(patchBodyOrHunks) : patchBodyOrHunks;
  if (hunks.length === 0) {
    return { nextContent: originalContent, appliedHunks: 0, failedHunks: 0 };
  }

  const lineEnding = originalContent.includes('\r\n') ? '\r\n' : '\n';
  let text = originalContent.replace(/\r\n/g, '\n');
  let applied = 0;
  let failed = 0;

  for (const hunk of hunks) {
    if (hunk.kind === 'replace') {
      const search = (hunk.search ?? '').replace(/\r\n/g, '\n');
      const replace = (hunk.replace ?? '').replace(/\r\n/g, '\n');
      if (!search) {
        // Empty SEARCH means prepend/insert
        text = replace + (text ? '\n' + text : '');
        applied++;
        continue;
      }
      const exactIdx = text.indexOf(search);
      if (exactIdx !== -1) {
        text = text.slice(0, exactIdx) + replace + text.slice(exactIdx + search.length);
        applied++;
        continue;
      }
      // Trimmed line-by-line fallback
      const lines = text.split('\n');
      const sLines = search.split('\n');
      const range = findFuzzyLineRange(lines, sLines);
      if (range) {
        const rLines = replace ? replace.split('\n') : [];
        lines.splice(range.startIdx, range.endIdx - range.startIdx, ...rLines);
        text = lines.join('\n');
        applied++;
      } else {
        failed++;
      }
    } else if (hunk.kind === 'insert_after') {
      const anchor = (hunk.search ?? '').replace(/\r\n/g, '\n');
      const insert = (hunk.replace ?? '').replace(/\r\n/g, '\n');
      const idx = anchor ? text.indexOf(anchor) : -1;
      if (idx !== -1) {
        const endPos = idx + anchor.length;
        text = text.slice(0, endPos) + '\n' + insert + text.slice(endPos);
        applied++;
      } else {
        const lines = text.split('\n');
        const range = findFuzzyLineRange(lines, anchor.split('\n'));
        if (range) {
          lines.splice(range.endIdx, 0, ...insert.split('\n'));
          text = lines.join('\n');
          applied++;
        } else {
          failed++;
        }
      }
    } else if (hunk.kind === 'insert_before') {
      const anchor = (hunk.search ?? '').replace(/\r\n/g, '\n');
      const insert = (hunk.replace ?? '').replace(/\r\n/g, '\n');
      const idx = anchor ? text.indexOf(anchor) : -1;
      if (idx !== -1) {
        text = text.slice(0, idx) + insert + '\n' + text.slice(idx);
        applied++;
      } else {
        const lines = text.split('\n');
        const range = findFuzzyLineRange(lines, anchor.split('\n'));
        if (range) {
          lines.splice(range.startIdx, 0, ...insert.split('\n'));
          text = lines.join('\n');
          applied++;
        } else {
          failed++;
        }
      }
    } else if (hunk.kind === 'append') {
      const add = (hunk.replace ?? '').replace(/\r\n/g, '\n');
      text = text.endsWith('\n') || !text ? text + add : text + '\n' + add;
      applied++;
    } else if (hunk.kind === 'prepend') {
      const add = (hunk.replace ?? '').replace(/\r\n/g, '\n');
      text = add + (text ? '\n' + text : '');
      applied++;
    } else if (hunk.kind === 'at_line') {
      const lines = text.split('\n');
      const targetIdx = Math.max(0, Math.min(lines.length, hunk.line ?? lines.length));
      const addLines = (hunk.replace ?? '').replace(/\r\n/g, '\n').split('\n');
      lines.splice(targetIdx, 0, ...addLines);
      text = lines.join('\n');
      applied++;
    }
  }

  return {
    nextContent: lineEnding === '\r\n' ? text.replace(/\n/g, '\r\n') : text,
    appliedHunks: applied,
    failedHunks: failed,
  };
}

export function extractFilePatchesFromMarkdown(markdown: string): ParsedFilePatch[] {
  if (!markdown) return [];
  const parts = markdown.split(/(```[\s\S]*?```)/g);
  const patches: ParsedFilePatch[] = [];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part.startsWith('```') || !part.endsWith('```')) continue;

    const firstNewLine = part.indexOf('\n');
    const langLine = firstNewLine !== -1 ? part.slice(3, firstNewLine).trim() : part.slice(3, -3).trim();
    const body = firstNewLine !== -1 ? part.slice(firstNewLine + 1, -3).trim() : '';
    if (!body) continue;

    const [rawLang = 'diff', ...rest] = langLine.split(/\s+/);
    const langLower = rawLang.toLowerCase();
    const rawRest = rest.join(' ').trim();
    const attrMatch = rawRest.match(/(?:file|path|title)=["']?([^"'\s]+)["']?/i);
    const headerPath = cleanPatchPath(attrMatch ? attrMatch[1] : rawRest);

    const prevText = i > 0 ? parts[i - 1] : '';
    const patchDirectiveMatches = [
      ...prevText.matchAll(/\b(?:PATCH_FILE|EDIT_FILE|UPDATE_FILE|MODIFY_FILE|FILENAME|FILE|PATH):[ \t]*([^\n\r]+)/gi),
    ];
    const hasExplicitPatchTag = /(?:PATCH_FILE|EDIT_FILE|UPDATE_FILE|MODIFY_FILE):/i.test(
      prevText.split('\n').slice(-4).join('\n')
    );

    const surgicalBody = isSurgicalPatchBody(body);
    if (!hasExplicitPatchTag && !surgicalBody) continue;

    const hunks = parsePatchHunks(body);
    if (hunks.length === 0) continue;

    const directivePath =
      patchDirectiveMatches.length > 0
        ? cleanPatchPath(patchDirectiveMatches[patchDirectiveMatches.length - 1][1])
        : '';
    const resolvedPath = directivePath || (headerPath && /[./]/.test(headerPath) ? headerPath : '');
    if (!resolvedPath) continue;

    patches.push({
      path: resolvedPath,
      language: langLower,
      rawBody: body,
      hunks,
    });
  }

  return patches;
}

export function inspectTextPages(
  content: string,
  charsPerPage = 1800,
  maxLinesPerPage = 45
): TextPageInfo[] {
  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n');
  if (lines.length === 0) {
    return [{ pageNumber: 1, startLine: 1, endLine: 1, preview: '' }];
  }

  const pageBreakRe = /^(?:\f|---\s*page(?:\s*break)?\s*---|<!--\s*page(?:\s*break|\s+\d+)\s*-->|<div[^>]*page-break[^>]*>)/i;
  const hasExplicitBreaks = lines.some((l) => pageBreakRe.test(l.trim()));

  const pages: TextPageInfo[] = [];
  let startLine = 1;
  let charAcc = 0;

  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];
    const lineNum = i + 1;
    charAcc += lineText.length + 1;

    const explicitBreak = hasExplicitBreaks && pageBreakRe.test(lineText.trim());
    const heuristicBreak =
      !hasExplicitBreaks &&
      i < lines.length - 1 &&
      (lineNum - startLine + 1 >= maxLinesPerPage || charAcc >= charsPerPage);

    if (explicitBreak || heuristicBreak || i === lines.length - 1) {
      const endLine = explicitBreak && lineNum > startLine ? lineNum - 1 : lineNum;
      const slice = lines.slice(startLine - 1, endLine);
      const preview = slice.find((l) => l.trim())?.trim().slice(0, 80) || `Line ${startLine}`;
      pages.push({
        pageNumber: pages.length + 1,
        startLine,
        endLine,
        preview,
      });
      startLine = lineNum + 1;
      charAcc = 0;
    }
  }

  return pages.length > 0 ? pages : [{ pageNumber: 1, startLine: 1, endLine: lines.length, preview: '' }];
}

export interface TextInsertionOptions {
  targetPage?: number;
  targetLine?: number;
  position: 'start' | 'end' | 'after_line';
  text?: string;
  image?: {
    name: string;
    dataUrl: string;
  };
}

function formatImageInsertion(filename: string, img: { name: string; dataUrl: string }): string {
  const ext = (filename.split('.').pop() || '').toLowerCase();
  const safeAlt = img.name.replace(/["\]<>]/g, '').trim() || 'image';
  if (ext === 'html' || ext === 'htm') {
    return `<figure style="margin:12px 0;"><img src="${img.dataUrl}" alt="${safeAlt}" style="max-width:100%;height:auto;border-radius:6px;" /></figure>`;
  }
  if (ext === 'svg') {
    return `<image href="${img.dataUrl}" width="320" height="220" />`;
  }
  return `![${safeAlt}](${img.dataUrl})`;
}

export function insertIntoTextAtTarget(
  content: string,
  filename: string,
  options: TextInsertionOptions
): string {
  const lineEnding = content.includes('\r\n') ? '\r\n' : '\n';
  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n');

  const blocksToInsert: string[] = [];
  if (options.text && options.text.trim()) {
    blocksToInsert.push(options.text.replace(/\r\n/g, '\n'));
  }
  if (options.image?.dataUrl) {
    blocksToInsert.push(formatImageInsertion(filename, options.image));
  }
  if (blocksToInsert.length === 0) return content;

  const insertLines = blocksToInsert.join('\n').split('\n');

  let insertIndex = lines.length;
  if (options.position === 'after_line' && options.targetLine !== undefined) {
    insertIndex = Math.max(0, Math.min(lines.length, Math.floor(options.targetLine)));
  } else {
    const pages = inspectTextPages(content);
    const pageIdx = Math.max(0, Math.min(pages.length - 1, (options.targetPage ?? 1) - 1));
    const page = pages[pageIdx];
    insertIndex = options.position === 'start' ? Math.max(0, page.startLine - 1) : page.endLine;
  }

  lines.splice(insertIndex, 0, ...insertLines);
  const joined = lines.join('\n');
  return lineEnding === '\r\n' ? joined.replace(/\n/g, '\r\n') : joined;
}
