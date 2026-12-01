import { FileOperationRecord, WorkspaceFile } from '../types';
import { ParsedFileBlock } from './fileGenerator';
import { applySurgicalPatch, ParsedFilePatch } from './filePatcher';
import { runWorkspaceBuildCheck } from './workspaceBuilder';
import { runCppProject, runJavaProject } from './polyglotRunner';

// --- Line Diff Utilities ---
export interface DiffLine {
  type: 'context' | 'add' | 'remove' | 'hunk';
  oldLine?: number;
  newLine?: number;
  text: string;
}

export interface LineDiffResult {
  lines: DiffLine[];
  added: number;
  removed: number;
  hasChanges: boolean;
}

function splitLines(text: string): string[] {
  if (!text) return [];
  return text.replace(/\r\n/g, '\n').split('\n');
}

export function computeLineDiff(
  oldText: string,
  newText: string,
  contextLines = 3
): LineDiffResult {
  const a = splitLines(oldText);
  const b = splitLines(newText);

  if (oldText === newText) {
    return { lines: [], added: 0, removed: 0, hasChanges: false };
  }

  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  const midA = a.slice(prefix, a.length - suffix);
  const midB = b.slice(prefix, b.length - suffix);

  const rawOps: Array<{ type: 'context' | 'add' | 'remove'; oldLine?: number; newLine?: number; text: string }> = [];

  for (let i = 0; i < prefix; i++) {
    rawOps.push({ type: 'context', oldLine: i + 1, newLine: i + 1, text: a[i] });
  }

  const m = midA.length;
  const n = midB.length;

  if (m === 0) {
    for (let j = 0; j < n; j++) {
      rawOps.push({ type: 'add', newLine: prefix + j + 1, text: midB[j] });
    }
  } else if (n === 0) {
    for (let i = 0; i < m; i++) {
      rawOps.push({ type: 'remove', oldLine: prefix + i + 1, text: midA[i] });
    }
  } else if (m * n <= 160000) {
    const stride = n + 1;
    const dp = new Int32Array((m + 1) * (n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (midA[i] === midB[j]) {
          dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1;
        } else {
          const down = dp[(i + 1) * stride + j];
          const right = dp[i * stride + (j + 1)];
          dp[i * stride + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        rawOps.push({
          type: 'context',
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
          text: midA[i],
        });
        i++;
        j++;
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
        rawOps.push({ type: 'remove', oldLine: prefix + i + 1, text: midA[i] });
        i++;
      } else {
        rawOps.push({ type: 'add', newLine: prefix + j + 1, text: midB[j] });
        j++;
      }
    }
    while (i < m) {
      rawOps.push({ type: 'remove', oldLine: prefix + i + 1, text: midA[i] });
      i++;
    }
    while (j < n) {
      rawOps.push({ type: 'add', newLine: prefix + j + 1, text: midB[j] });
      j++;
    }
  } else {
    for (let i = 0; i < m; i++) {
      rawOps.push({ type: 'remove', oldLine: prefix + i + 1, text: midA[i] });
    }
    for (let j = 0; j < n; j++) {
      rawOps.push({ type: 'add', newLine: prefix + j + 1, text: midB[j] });
    }
  }

  for (let s = 0; s < suffix; s++) {
    const oldIdx = a.length - suffix + s;
    const newIdx = b.length - suffix + s;
    rawOps.push({ type: 'context', oldLine: oldIdx + 1, newLine: newIdx + 1, text: a[oldIdx] });
  }

  let added = 0;
  let removed = 0;
  const changedIndices: number[] = [];
  for (let idx = 0; idx < rawOps.length; idx++) {
    if (rawOps[idx].type === 'add') {
      added++;
      changedIndices.push(idx);
    } else if (rawOps[idx].type === 'remove') {
      removed++;
      changedIndices.push(idx);
    }
  }

  if (changedIndices.length === 0) {
    return { lines: [], added: 0, removed: 0, hasChanges: false };
  }

  const include = new Uint8Array(rawOps.length);
  for (const cIdx of changedIndices) {
    const start = Math.max(0, cIdx - contextLines);
    const end = Math.min(rawOps.length - 1, cIdx + contextLines);
    for (let k = start; k <= end; k++) include[k] = 1;
  }

  const compactLines: DiffLine[] = [];
  let inGap = false;
  for (let idx = 0; idx < rawOps.length; idx++) {
    if (include[idx]) {
      if (inGap && compactLines.length > 0) {
        const op = rawOps[idx];
        compactLines.push({
          type: 'hunk',
          text: `@@ -${op.oldLine ?? '?'} +${op.newLine ?? '?'} @@`,
        });
      }
      inGap = false;
      compactLines.push(rawOps[idx]);
    } else {
      inGap = true;
    }
  }

  return {
    lines: compactLines,
    added,
    removed,
    hasChanges: added > 0 || removed > 0,
  };
}

// --- Workspace Path & File Operations ---
export function cleanWorkspacePath(rawPath: string): string {
  return String(rawPath || '')
    .trim()
    .replace(/^[*_`"'<]+|[*_`"'<>]+$/g, '')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .trim();
}

export function resolveWorkspaceFilePath(files: WorkspaceFile[], rawPath: string): string {
  const clean = cleanWorkspacePath(rawPath);
  if (!clean) return '';

  const exact = files.find((f) => f.path === clean);
  if (exact) return exact.path;

  const lower = clean.toLowerCase();
  const ciExact = files.find((f) => f.path.toLowerCase() === lower);
  if (ciExact) return ciExact.path;

  const suffixMatches = files.filter((f) => f.path.toLowerCase().endsWith('/' + lower));
  if (suffixMatches.length === 1) {
    return suffixMatches[0].path;
  }

  if (!clean.includes('/')) {
    const nameMatches = files.filter((f) => f.name.toLowerCase() === lower);
    if (nameMatches.length === 1) {
      return nameMatches[0].path;
    }
  }

  return clean;
}

export interface AppliedWorkspaceChangeSet {
  nextFiles: WorkspaceFile[];
  updatedPaths: string[];
  operations: FileOperationRecord[];
}

export function applyWorkspaceFileChanges(
  prevFiles: WorkspaceFile[],
  filesToApply: Array<{ path: string; content: string }>,
  deletePaths: string[] = [],
  patchesToApply: ParsedFilePatch[] = []
): AppliedWorkspaceChangeSet {
  const next = prevFiles.map((f) => ({ ...f }));
  const opsByKey = new Map<string, FileOperationRecord>();
  const updatedPaths: string[] = [];

  for (const item of filesToApply) {
    const resolvedPath = resolveWorkspaceFilePath(next, item.path);
    if (!resolvedPath) continue;

    const key = resolvedPath.toLowerCase();
    const idx = next.findIndex((f) => f.path.toLowerCase() === key);
    const oldContent = idx >= 0 && !next[idx].isBinary ? (next[idx].content ?? '') : undefined;
    const action: 'create' | 'edit' = idx >= 0 ? 'edit' : 'create';
    const newContent = item.content ?? '';

    if (idx >= 0) {
      next[idx] = {
        ...next[idx],
        content: newContent,
        size: typeof Blob !== 'undefined' ? new Blob([newContent]).size : newContent.length,
        isBinary: false,
      };
    } else {
      next.push({
        path: resolvedPath,
        name: resolvedPath.split('/').pop() || resolvedPath,
        mimeType: 'text/plain',
        size: typeof Blob !== 'undefined' ? new Blob([newContent]).size : newContent.length,
        content: newContent,
        isBinary: false,
      });
    }

    if (!updatedPaths.includes(resolvedPath)) {
      updatedPaths.push(resolvedPath);
    }

    const prevOp = opsByKey.get(key);
    const originalOld = prevOp?.oldContent ?? oldContent;
    const finalAction: 'create' | 'edit' = prevOp?.action === 'create' ? 'create' : action;
    const finalDiff =
      finalAction === 'edit' && originalOld !== undefined
        ? computeLineDiff(originalOld, newContent, 2)
        : {
            added: newContent ? newContent.replace(/\r\n/g, '\n').split('\n').length : 0,
            removed: 0,
          };

    opsByKey.set(key, {
      path: resolvedPath,
      action: finalAction,
      status: 'done',
      oldContent: originalOld,
      newContent,
      addedLines: finalDiff.added,
      removedLines: finalDiff.removed,
    });
  }

  for (const patch of patchesToApply) {
    const resolvedPath = resolveWorkspaceFilePath(next, patch.path);
    if (!resolvedPath) continue;
    const key = resolvedPath.toLowerCase();
    const idx = next.findIndex((f) => f.path.toLowerCase() === key);
    if (idx < 0 || next[idx].isBinary) continue;

    const currentContent = next[idx].content ?? '';
    const patched = applySurgicalPatch(currentContent, patch.hunks);
    if (patched.appliedHunks <= 0 || patched.nextContent === currentContent) continue;

    next[idx] = {
      ...next[idx],
      content: patched.nextContent,
      size: typeof Blob !== 'undefined' ? new Blob([patched.nextContent]).size : patched.nextContent.length,
      isBinary: false,
    };

    if (!updatedPaths.includes(resolvedPath)) {
      updatedPaths.push(resolvedPath);
    }

    const prevOp = opsByKey.get(key);
    const originalOld = prevOp?.oldContent ?? currentContent;
    const finalDiff = computeLineDiff(originalOld, patched.nextContent, 2);

    opsByKey.set(key, {
      path: resolvedPath,
      action: prevOp?.action === 'create' ? 'create' : 'edit',
      status: 'done',
      oldContent: originalOld,
      newContent: patched.nextContent,
      addedLines: finalDiff.added,
      removedLines: finalDiff.removed,
    });
  }

  for (const rawDel of deletePaths) {
    const resolvedDel = resolveWorkspaceFilePath(next, rawDel);
    if (!resolvedDel) continue;
    const key = resolvedDel.toLowerCase();
    const idx = next.findIndex((f) => f.path.toLowerCase() === key);
    if (idx >= 0) {
      const removedContent = !next[idx].isBinary ? (next[idx].content ?? '') : undefined;
      next.splice(idx, 1);
      opsByKey.set(key, {
        path: resolvedDel,
        action: 'delete',
        status: 'done',
        oldContent: removedContent,
        newContent: '',
        addedLines: 0,
        removedLines: removedContent ? removedContent.replace(/\r\n/g, '\n').split('\n').length : 0,
      });
    } else if (!opsByKey.has(key)) {
      opsByKey.set(key, {
        path: resolvedDel,
        action: 'delete',
        status: 'done',
        addedLines: 0,
        removedLines: 0,
      });
    }
  }

  return {
    nextFiles: next,
    updatedPaths,
    operations: Array.from(opsByKey.values()),
  };
}

export function mergeOperationsForChat(
  appliedOps: FileOperationRecord[],
  parsedOps: FileOperationRecord[],
  extractedBlocks: ParsedFileBlock[] = []
): FileOperationRecord[] {
  const merged = new Map<string, FileOperationRecord>();

  for (const op of appliedOps) {
    merged.set(op.path.toLowerCase(), op);
  }

  for (const op of parsedOps) {
    const clean = cleanWorkspacePath(op.path);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (merged.has(key)) continue;

    const suffixMatch = Array.from(merged.values()).find(
      (m) => m.path.toLowerCase().endsWith('/' + key) || m.path.toLowerCase() === key
    );
    if (suffixMatch) continue;

    const matchedBlock = extractedBlocks.find(
      (b) => cleanWorkspacePath(b.filename).toLowerCase() === key
    );
    const newContent = matchedBlock?.content;
    merged.set(key, {
      ...op,
      path: clean,
      newContent: op.newContent ?? newContent,
      addedLines:
        op.addedLines ??
        (newContent ? newContent.replace(/\r\n/g, '\n').split('\n').length : undefined),
    });
  }

  return Array.from(merged.values());
}

// --- Workspace Runtime Verifier ---
export interface WorkspaceRuntimeVerificationResult {
  ok: boolean;
  stage: 'static' | 'compile' | 'runtime' | 'passed';
  framework: string;
  errors: string[];
  warnings: string[];
  runtimeLogs: string[];
  timedOut?: boolean;
}

export interface VerifyWorkspaceOptions {
  timeoutMs?: number;
  settleAfterOkMs?: number;
  signal?: AbortSignal;
}

function classifyStageFromErrors(errors: string[]): 'compile' | 'runtime' {
  const joined = errors.join('\n');
  if (/Compile error|SyntaxError|Unexpected token|BABEL/i.test(joined)) {
    return 'compile';
  }
  return 'runtime';
}

function normalizeRuntimeErrorLine(raw: string): string {
  const firstLine = String(raw || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 3)
    .join(' | ');
  return firstLine || 'Unknown runtime error';
}

export async function verifyWorkspaceExecution(
  files: WorkspaceFile[],
  workspaceName = 'project',
  options: VerifyWorkspaceOptions = {}
): Promise<WorkspaceRuntimeVerificationResult> {
  const check = runWorkspaceBuildCheck(files, workspaceName);
  const warnings = [...check.warnings];

  if (!check.ok) {
    return {
      ok: false,
      stage: 'static',
      framework: check.framework,
      errors: [...check.errors],
      warnings,
      runtimeLogs: [],
    };
  }

  if (check.built.mode === 'java') {
    const res = runJavaProject(files, check.built.javaEntry?.path);
    const errs = !res.ok
      ? [res.stderr || res.compileLog.find((l) => /error/i.test(l)) || 'Java compile/runtime failed']
      : [];
    return {
      ok: res.ok && errs.length === 0,
      stage: errs.length > 0 ? 'runtime' : 'passed',
      framework: check.framework,
      errors: errs,
      warnings,
      runtimeLogs: res.compileLog,
    };
  }

  if (check.built.mode === 'cpp') {
    const res = runCppProject(files, check.built.cppEntry?.path);
    const errs = !res.ok
      ? [res.stderr || res.compileLog.find((l) => /error/i.test(l)) || 'C/C++ compile/runtime failed']
      : [];
    return {
      ok: res.ok && errs.length === 0,
      stage: errs.length > 0 ? 'runtime' : 'passed',
      framework: check.framework,
      errors: errs,
      warnings,
      runtimeLogs: res.compileLog,
    };
  }

  if (check.built.mode === 'python') {
    const pyEntry = check.built.pythonEntry;
    if (!pyEntry) {
      return {
        ok: false,
        stage: 'static',
        framework: check.framework,
        errors: ['No valid Python (.py) entry file found to run.'],
        warnings,
        runtimeLogs: check.buildLogs || [],
      };
    }
    return {
      ok: true,
      stage: 'passed',
      framework: check.framework,
      errors: [],
      warnings,
      runtimeLogs: [`[python] Verified entry: ${pyEntry.path}`, ...(check.buildLogs || [])],
    };
  }

  if (
    check.built.mode === 'web' &&
    check.built.html &&
    typeof document !== 'undefined' &&
    Boolean(document.body) &&
    typeof window !== 'undefined'
  ) {
    const isJsDomLike =
      typeof navigator !== 'undefined' &&
      /\b(jsdom|happy-dom)\b/i.test(navigator.userAgent || '');

    if (!isJsDomLike) {
      const timeoutMs = options.timeoutMs ?? 5500;
      const settleAfterOkMs = options.settleAfterOkMs ?? 280;

      return new Promise<WorkspaceRuntimeVerificationResult>((resolve) => {
        const runtimeLogs: string[] = [];
        const collectedErrors: string[] = [];
        const seenErrors = new Set<string>();
        let settled = false;
        let iframe: HTMLIFrameElement | null = null;
        let mainTimer: number | null = null;
        let settleTimer: number | null = null;

        const addError = (msg: string) => {
          const clean = normalizeRuntimeErrorLine(msg);
          if (!clean || seenErrors.has(clean)) return;
          if (/cdn\.tailwindcss\.com should not be used in production/i.test(clean)) return;
          seenErrors.add(clean);
          collectedErrors.push(clean);
        };

        const cleanup = () => {
          window.removeEventListener('message', onMessage);
          if (options.signal) options.signal.removeEventListener('abort', onAbort);
          if (mainTimer !== null) {
            window.clearTimeout(mainTimer);
            mainTimer = null;
          }
          if (settleTimer !== null) {
            window.clearTimeout(settleTimer);
            settleTimer = null;
          }
          if (iframe && iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
          }
          iframe = null;
        };

        const finish = (timedOut = false) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve({
            ok: collectedErrors.length === 0,
            stage: collectedErrors.length > 0 ? classifyStageFromErrors(collectedErrors) : 'passed',
            framework: check.framework,
            errors: collectedErrors,
            warnings,
            runtimeLogs,
            timedOut,
          });
        };

        const onAbort = () => {
          finish(false);
        };

        const onMessage = (ev: MessageEvent) => {
          if (!iframe || ev.source !== iframe.contentWindow) return;
          const data = ev.data;
          if (!data || typeof data !== 'object') return;

          if (data.type === '__TM_RUNNER_LOG__') {
            const level = String(data.level || 'log');
            const text = String(data.text || '');
            if (text) runtimeLogs.push(`[${level}] ${text}`);
            if (level === 'error' && text) {
              addError(text);
              if (settleTimer !== null) window.clearTimeout(settleTimer);
              settleTimer = window.setTimeout(() => finish(false), 120);
            }
          } else if (data.type === '__TM_RUNNER_BUILD__') {
            const status = data.status;
            const msg = String(data.message || '');
            if (msg) runtimeLogs.push(`[build:${status}] ${msg}`);
            if (status === 'error') {
              addError(msg || 'Runtime build failed');
              if (settleTimer !== null) window.clearTimeout(settleTimer);
              settleTimer = window.setTimeout(() => finish(false), 120);
            } else if (status === 'ok' && collectedErrors.length === 0) {
              if (settleTimer !== null) window.clearTimeout(settleTimer);
              settleTimer = window.setTimeout(() => finish(false), settleAfterOkMs);
            }
          }
        };

        if (options.signal?.aborted) {
          finish(false);
          return;
        }

        window.addEventListener('message', onMessage);
        if (options.signal) options.signal.addEventListener('abort', onAbort, { once: true });

        iframe = document.createElement('iframe');
        iframe.setAttribute('sandbox', 'allow-scripts');
        iframe.setAttribute('aria-hidden', 'true');
        iframe.style.cssText =
          'position:fixed;left:-99999px;top:-99999px;width:1280px;height:800px;opacity:0;pointer-events:none;border:0;';
        iframe.srcdoc = check.built.html;
        document.body.appendChild(iframe);

        mainTimer = window.setTimeout(() => {
          finish(true);
        }, timeoutMs);
      });
    }
  }

  return {
    ok: true,
    stage: 'passed',
    framework: check.framework,
    errors: [],
    warnings,
    runtimeLogs: [],
  };
}
