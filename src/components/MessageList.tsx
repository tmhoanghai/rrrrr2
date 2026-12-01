
import React, { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Search, MessageSquare, FileText, X, Paperclip, Brain, ChevronDown, ChevronRight, FolderCheck, Play, ArrowUpRight, Download, ImagePlus, Plus, Check, Volume2, Square, Loader2 } from 'lucide-react';
import { Attachment, Language, Message, Theme, TranslationStrings, WorkspaceFile } from '../types';
import MarkdownRenderer, { DirectoryTreeBlock, FilePatchBlock } from './MarkdownRenderer';
import { ThreeDViewer } from './ThreeDViewer';
import TypingIndicator from './TypingIndicator';
import { FileBrandIcon } from './FileBrandIcon';
import { FileOperationBox } from './FileOperationBox';
import { extractFilesFromMarkdown, extractFileOperationsFromMarkdown, downloadZipFromFiles, isDirectoryTreeText, triggerBlobDownload } from '../lib/fileGenerator';
import { stripAllMcpDirectives } from '../lib/mcpHubClient';
import { formatMediaSize, inferMediaMimeType, isAudioMedia, isVideoMedia } from '../lib/mediaUtils';
import { getUiExtras } from '../lib/i18nExtended';
import { NarratorSelection, resolveNarratorForText } from '../lib/narratorVoices';
import { inspectTextPages, insertIntoTextAtTarget } from '../lib/filePatcher';
import {
  base64ToUint8Array,
  inspectDocxPages,
  inspectPptxSlides,
  patchDocxInPlace,
  patchPptxInPlace,
} from '../lib/documentPatcher';

async function readImagePayloadFromFile(
  file: File
): Promise<{ name: string; dataUrl: string; widthPx?: number; heightPx?: number } | null> {
  const rawDataUrl = await new Promise<string>((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => resolve('');
    r.readAsDataURL(file);
  });
  if (!rawDataUrl) return null;
  const dims = await new Promise<{ widthPx?: number; heightPx?: number }>((resolve) => {
    const img = new window.Image();
    img.onload = () => resolve({ widthPx: img.naturalWidth || undefined, heightPx: img.naturalHeight || undefined });
    img.onerror = () => resolve({});
    img.src = rawDataUrl;
  });
  return { name: file.name, dataUrl: rawDataUrl, ...dims };
}

function getUniqueChatImages(attachedImages: Record<string, string>): Array<{ label: string; dataUrl: string }> {
  const seen = new Set<string>();
  const out: Array<{ label: string; dataUrl: string }> = [];
  for (const [k, v] of Object.entries(attachedImages || {})) {
    if (!v || !v.startsWith('data:image/') || seen.has(v)) continue;
    if (k.startsWith('attach://')) continue;
    seen.add(v);
    out.push({ label: k, dataUrl: v });
  }
  return out;
}

function extractModel3DLinksFromMarkdown(content: string): Array<{ url: string; filename: string; format: 'obj' | 'glb' | 'gltf' }> {
  if (!content) return [];
  // Strip fenced code blocks so we don't duplicate blocks already rendered inside MarkdownRenderer
  const stripped = content.replace(/```[\s\S]*?```/g, ' ');
  const seen = new Set<string>();
  const out: Array<{ url: string; filename: string; format: 'obj' | 'glb' | 'gltf' }> = [];

  const mdLinkRe = /\[([^\]]*)\]\(([^)\s]+?\.(?:obj|glb|gltf)(?:[?#][^)\s]*)?)\)/gi;
  let m: RegExpExecArray | null;
  while ((m = mdLinkRe.exec(stripped)) !== null) {
    const url = m[2].trim();
    if (seen.has(url)) continue;
    seen.add(url);
    const fmt = /\.glb(?:[?#]|$)/i.test(url) ? 'glb' : /\.gltf(?:[?#]|$)/i.test(url) ? 'gltf' : 'obj';
    const rawName = (m[1] || '').trim() || url.split('/').pop()?.split('?')[0] || `model.${fmt}`;
    out.push({ url, filename: rawName, format: fmt });
  }

  const bareUrlRe = /(?:^|[\s(>'"`])((?:https?:\/\/|\/asset\/|\/assets\/|\.\/|\.\.\/)[^\s)<'"`]+?\.(?:obj|glb|gltf)(?:[?#][^\s)<'"`]*)?)/gi;
  while ((m = bareUrlRe.exec(stripped)) !== null) {
    const url = m[1].trim();
    if (seen.has(url)) continue;
    seen.add(url);
    const fmt = /\.glb(?:[?#]|$)/i.test(url) ? 'glb' : /\.gltf(?:[?#]|$)/i.test(url) ? 'gltf' : 'obj';
    const rawName = url.split('/').pop()?.split('?')[0] || `model.${fmt}`;
    out.push({ url, filename: rawName, format: fmt });
  }

  return out;
}

const TextAttachmentCard: React.FC<{
  att: Attachment;
  msgId: string;
  isLight: boolean;
  language?: Language;
  attachedImages: Record<string, string>;
  onUpdateAttachment?: (msgId: string, attId: string, patch: Partial<Attachment>) => void;
}> = ({ att, msgId, isLight, language, attachedImages, onUpdateAttachment }) => {
  const uiExtras = getUiExtras(language);
  const attUi = uiExtras.attachmentCard;
  const commonUi = uiExtras.common;

  const [expanded, setExpanded] = useState(() => (att.textContent?.length || 0) <= 2000);
  const [showInsert, setShowInsert] = useState(false);
  const [targetPage, setTargetPage] = useState(1);
  const [position, setPosition] = useState<'start' | 'end' | 'after_line'>('end');
  const [targetLine, setTargetLine] = useState(1);
  const [insertText, setInsertText] = useState('');
  const [selectedImg, setSelectedImg] = useState<{ name: string; dataUrl: string } | null>(null);
  const [insertStatus, setInsertStatus] = useState<'idle' | 'done'>('idle');
  const [retryResult, setRetryResult] = useState<{
    language?: string;
    loading?: boolean;
    error?: string;
  }>({});

  const isDetecting = Boolean(att.isDetectingLanguage || retryResult.loading);
  const detectedLang = retryResult.language || att.detectedLanguage;
  const detectErr = retryResult.error ?? att.languageDetectionError;
  const rawText = att.textContent || '';
  const hasLongText = rawText.length > 4000;
  const previewText = expanded ? rawText.slice(0, 12000) : rawText.slice(0, 600);
  const pages = useMemo(() => inspectTextPages(rawText), [rawText]);
  const totalLines = useMemo(() => rawText.split('\n').length, [rawText]);
  const chatImgs = useMemo(() => getUniqueChatImages(attachedImages), [attachedImages]);

  useEffect(() => {
    if (targetPage > pages.length) setTargetPage(pages.length);
  }, [pages.length, targetPage]);

  const handleRetryDetect = async () => {
    if (!rawText.trim() || isDetecting) return;
    setRetryResult({ loading: true, error: undefined });
    try {
      const resp = await fetch('/api/v2/kernel/detect-text-language', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: rawText.slice(0, 4000),
          fileName: att.name,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(String(data?.error || `HTTP ${resp.status}`));
      }
      setRetryResult({
        language: String(data?.languageName || '').trim() || undefined,
        loading: false,
      });
    } catch (err: any) {
      setRetryResult({
        loading: false,
        error: String(err?.message || attUi.detectionFailed),
      });
    }
  };

  const handleInsertNow = () => {
    if (!onUpdateAttachment || (!insertText.trim() && !selectedImg)) return;
    const updated = insertIntoTextAtTarget(rawText, att.name, {
      targetPage,
      targetLine,
      position,
      text: insertText,
      image: selectedImg || undefined,
    });
    onUpdateAttachment(msgId, att.id, {
      textContent: updated,
      size: updated.length,
    });
    setInsertText('');
    setSelectedImg(null);
    setInsertStatus('done');
    setTimeout(() => setInsertStatus('idle'), 2600);
  };

  const handleDownloadText = () => {
    triggerBlobDownload(
      new Blob([rawText], { type: att.mimeType || 'text/plain;charset=utf-8' }),
      att.name
    );
  };

  return (
    <div
      className={`w-full max-w-xl rounded-2xl border text-left overflow-hidden ${
        isLight
          ? 'bg-white border-gray-200 text-gray-800 shadow-sm'
          : 'bg-zinc-900/75 border-white/10 text-zinc-100'
      }`}
    >
      <div
        className={`flex items-center justify-between gap-2 px-3.5 py-2 text-xs ${
          isLight ? 'bg-slate-50 border-b border-gray-200' : 'bg-white/[0.03] border-b border-white/10'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <FileText size={13} className="text-blue-400 shrink-0" />
          <span className="font-semibold truncate">{att.name}</span>
          <span className="text-[11px] text-text-secondary shrink-0">
            · {isDetecting ? attUi.detectingLanguage : detectedLang || attUi.textLabel} · {formatMediaSize(att.size)}
          </span>
        </div>

        {!isDetecting && rawText.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            {onUpdateAttachment && (
              <button
                type="button"
                onClick={() => setShowInsert(v => !v)}
                className="text-[11px] font-medium text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                title={attUi.zeroQuotaHint}
              >
                <Plus size={11} />
                <span>{attUi.insertIntoFile}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadText}
              className="text-[11px] text-text-secondary hover:text-text-primary cursor-pointer"
              title={commonUi.download}
            >
              <Download size={12} />
            </button>
            <button
              type="button"
              onClick={() => setExpanded(prev => !prev)}
              className="text-[11px] font-medium text-blue-400 hover:underline cursor-pointer"
            >
              {expanded ? attUi.collapse : attUi.viewContent}
            </button>
          </div>
        )}
      </div>

      {isDetecting ? (
        <div className="px-3.5 py-3 text-xs font-mono text-text-secondary animate-pulse">
          {attUi.detectingBanner}
        </div>
      ) : (
        <>
          {detectErr && !detectedLang && (
            <div className="px-3.5 pt-2 flex items-center justify-between gap-2 text-[11px] text-amber-400/90">
              <span className="truncate">{attUi.unknownLanguage}: {detectErr}</span>
              <button
                type="button"
                onClick={handleRetryDetect}
                className="underline underline-offset-2 shrink-0 cursor-pointer"
              >
                {attUi.retry}
              </button>
            </div>
          )}

          {showInsert && onUpdateAttachment && (
            <div
              className={`px-3.5 py-2.5 border-b space-y-2 text-[11px] ${
                isLight ? 'bg-gray-50 border-gray-200' : 'bg-black/25 border-white/10'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-text-secondary">{attUi.zeroQuotaHint}</span>
                {insertStatus === 'done' && (
                  <span className="text-emerald-400 font-medium inline-flex items-center gap-1">
                    <Check size={11} />
                    {attUi.insertedSuccess}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={position}
                  onChange={e => setPosition(e.target.value as 'start' | 'end' | 'after_line')}
                  className={`px-2 py-1 rounded-lg border outline-none ${
                    isLight ? 'bg-white border-gray-200' : 'bg-zinc-900 border-white/10'
                  }`}
                >
                  <option value="end">{attUi.posEnd}</option>
                  <option value="start">{attUi.posStart}</option>
                  <option value="after_line">{attUi.posAfterLine}</option>
                </select>

                {position === 'after_line' ? (
                  <label className="inline-flex items-center gap-1.5">
                    <span className="text-text-secondary">{attUi.targetLine}:</span>
                    <input
                      type="number"
                      min={1}
                      max={totalLines}
                      value={targetLine}
                      onChange={e => setTargetLine(Math.max(1, parseInt(e.target.value, 10) || 1))}
                      className={`w-16 px-2 py-1 rounded-lg border outline-none ${
                        isLight ? 'bg-white border-gray-200' : 'bg-zinc-900 border-white/10'
                      }`}
                    />
                  </label>
                ) : (
                  <select
                    value={targetPage}
                    onChange={e => setTargetPage(parseInt(e.target.value, 10) || 1)}
                    className={`flex-1 min-w-[140px] max-w-[260px] px-2 py-1 rounded-lg border outline-none ${
                      isLight ? 'bg-white border-gray-200' : 'bg-zinc-900 border-white/10'
                    }`}
                  >
                    {pages.map(p => (
                      <option key={p.pageNumber} value={p.pageNumber}>
                        {commonUi.page} {p.pageNumber} ({commonUi.lines} {p.startLine}–{p.endLine})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <textarea
                rows={2}
                value={insertText}
                onChange={e => setInsertText(e.target.value)}
                placeholder={attUi.textToInsertPh}
                className={`w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none resize-y ${
                  isLight ? 'bg-white border-gray-200 text-gray-900' : 'bg-zinc-950/70 border-white/10 text-zinc-100'
                }`}
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border cursor-pointer ${
                      isLight ? 'bg-white border-gray-200 hover:bg-gray-100' : 'bg-white/5 border-white/10 hover:bg-white/10'
                    }`}
                  >
                    <ImagePlus size={12} className="text-blue-400" />
                    <span>{attUi.chooseImage}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (!f) return;
                        const img = await readImagePayloadFromFile(f);
                        if (img) setSelectedImg({ name: img.name, dataUrl: img.dataUrl });
                      }}
                    />
                  </label>

                  {chatImgs.length > 0 && (
                    <select
                      value=""
                      onChange={e => {
                        const picked = chatImgs.find(ci => ci.label === e.target.value);
                        if (picked) setSelectedImg({ name: picked.label, dataUrl: picked.dataUrl });
                      }}
                      className={`px-2 py-1 rounded-lg border outline-none max-w-[140px] ${
                        isLight ? 'bg-white border-gray-200' : 'bg-zinc-900 border-white/10'
                      }`}
                    >
                      <option value="">{attUi.pickChatImage}</option>
                      {chatImgs.map(ci => (
                        <option key={ci.label} value={ci.label}>{ci.label}</option>
                      ))}
                    </select>
                  )}

                  {selectedImg && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-400">
                      <span className="truncate max-w-[110px]">{selectedImg.name}</span>
                      <button type="button" onClick={() => setSelectedImg(null)} className="cursor-pointer">
                        <X size={10} />
                      </button>
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  disabled={!insertText.trim() && !selectedImg}
                  onClick={handleInsertNow}
                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold cursor-pointer"
                >
                  {attUi.insertNow}
                </button>
              </div>
            </div>
          )}

          {expanded && rawText && (
            <pre className="px-3.5 py-2.5 max-h-56 overflow-y-auto whitespace-pre-wrap break-words font-mono text-[11.5px] leading-relaxed">
              {previewText}
              {hasLongText && rawText.length > 12000 ? `\n... ${attUi.truncatedNotice}` : ''}
            </pre>
          )}
        </>
      )}
    </div>
  );
};

const DocumentAttachmentCard: React.FC<{
  att: Attachment;
  msgId: string;
  isLight: boolean;
  language?: Language;
  attachedImages: Record<string, string>;
  onUpdateAttachment?: (msgId: string, attId: string, patch: Partial<Attachment>) => void;
}> = ({ att, msgId, isLight, language, attachedImages, onUpdateAttachment }) => {
  const uiExtras = getUiExtras(language);
  const attUi = uiExtras.attachmentCard;
  const commonUi = uiExtras.common;
  const isPptx = /\.pptx$/i.test(att.name);

  const [showInsert, setShowInsert] = useState(false);
  const [previews, setPreviews] = useState<string[]>(att.docPagePreviews || []);
  const [count, setCount] = useState<number>(att.docPageCount || att.docPagePreviews?.length || 1);
  const [targetNum, setTargetNum] = useState(1);
  const [position, setPosition] = useState<'start' | 'end'>('end');
  const [insertText, setInsertText] = useState('');
  const [selectedImg, setSelectedImg] = useState<{
    name: string;
    dataUrl: string;
    widthPx?: number;
    heightPx?: number;
  } | null>(null);
  const [isPatching, setIsPatching] = useState(false);
  const [patchDone, setPatchDone] = useState(false);
  const [patchErr, setPatchErr] = useState<string | null>(null);

  const chatImgs = useMemo(() => getUniqueChatImages(attachedImages), [attachedImages]);

  useEffect(() => {
    if (!showInsert || !att.data || previews.length > 0) return;
    let cancelled = false;
    (async () => {
      try {
        if (isPptx) {
          const info = await inspectPptxSlides(att.data);
          if (!cancelled) {
            setCount(info.slideCount || 1);
            setPreviews(info.slides.map(s => s.preview));
          }
        } else {
          const info = await inspectDocxPages(att.data);
          if (!cancelled) {
            setCount(info.pageCount || 1);
            setPreviews(info.pages.map(p => p.preview));
          }
        }
      } catch {
        // Ignore preview error; still allows targeting page/slide 1+
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showInsert, att.data, isPptx, previews.length]);

  const handlePatchDocument = async () => {
    if (!att.data || !onUpdateAttachment || (!insertText.trim() && !selectedImg)) return;
    setIsPatching(true);
    setPatchErr(null);
    setPatchDone(false);
    try {
      const res = isPptx
        ? await patchPptxInPlace(att.data, {
            targetSlide: targetNum,
            text: insertText,
            image: selectedImg || undefined,
          })
        : await patchDocxInPlace(att.data, {
            targetPage: targetNum,
            position,
            text: insertText,
            image: selectedImg || undefined,
          });
      onUpdateAttachment(msgId, att.id, {
        data: res.base64,
        size: res.uint8Array.byteLength,
        docPageCount: res.count,
      });
      setCount(res.count);
      setInsertText('');
      setSelectedImg(null);
      setPatchDone(true);
      setTimeout(() => setPatchDone(false), 3000);
    } catch (err: any) {
      setPatchErr(String(err?.message || uiExtras.common.error));
    } finally {
      setIsPatching(false);
    }
  };

  const handleDownloadDoc = () => {
    if (!att.data) return;
    const bytes = base64ToUint8Array(att.data);
    const mime =
      att.mimeType ||
      (isPptx
        ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
        : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    triggerBlobDownload(new Blob([bytes], { type: mime }), att.name);
  };

  const totalItems = Math.max(1, previews.length || count);

  return (
    <div
      className={`w-full max-w-xl rounded-2xl border text-left overflow-hidden ${
        isLight
          ? 'bg-white border-gray-200 text-gray-800 shadow-sm'
          : 'bg-zinc-900/75 border-white/10 text-zinc-100'
      }`}
    >
      <div
        className={`flex items-center justify-between gap-2 px-3.5 py-2 text-xs ${
          isLight ? 'bg-slate-50 border-b border-gray-200' : 'bg-white/[0.03] border-b border-white/10'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <FileBrandIcon type={isPptx ? 'pptx' : 'docx'} size={15} />
          <span className="font-semibold truncate">{att.name}</span>
          <span className="text-[11px] text-text-secondary shrink-0">
            · {totalItems} {isPptx ? commonUi.slides : commonUi.pages} · {formatMediaSize(att.size)}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onUpdateAttachment && (
            <button
              type="button"
              onClick={() => setShowInsert(v => !v)}
              className="text-[11px] font-medium text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
              title={attUi.zeroQuotaHint}
            >
              <Plus size={11} />
              <span>{attUi.insertIntoFile}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleDownloadDoc}
            className="text-[11px] font-medium text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
            title={attUi.downloadUpdated}
          >
            <Download size={12} />
            <span className="hidden sm:inline">{commonUi.download}</span>
          </button>
        </div>
      </div>

      {showInsert && onUpdateAttachment && (
        <div
          className={`px-3.5 py-2.5 space-y-2 text-[11px] ${
            isLight ? 'bg-gray-50' : 'bg-black/25'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-text-secondary">
              {attUi.zeroQuotaHint} · {attUi.originalPreserved}
            </span>
            {patchDone && (
              <span className="text-emerald-400 font-medium inline-flex items-center gap-1">
                <Check size={11} />
                {attUi.insertedSuccess}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="text-text-secondary shrink-0">
              {isPptx ? attUi.targetSlide : attUi.targetPage}:
            </label>
            <select
              value={targetNum}
              onChange={e => setTargetNum(parseInt(e.target.value, 10) || 1)}
              className={`flex-1 min-w-[160px] px-2 py-1 rounded-lg border outline-none ${
                isLight ? 'bg-white border-gray-200' : 'bg-zinc-900 border-white/10'
              }`}
            >
              {Array.from({ length: totalItems }, (_, i) => i + 1).map(n => (
                <option key={n} value={n}>
                  {isPptx ? commonUi.slide : commonUi.page} {n}
                  {previews[n - 1] ? ` — ${previews[n - 1].slice(0, 48)}` : ''}
                </option>
              ))}
            </select>

            {!isPptx && (
              <select
                value={position}
                onChange={e => setPosition(e.target.value as 'start' | 'end')}
                className={`px-2 py-1 rounded-lg border outline-none ${
                  isLight ? 'bg-white border-gray-200' : 'bg-zinc-900 border-white/10'
                }`}
              >
                <option value="end">{attUi.posEnd}</option>
                <option value="start">{attUi.posStart}</option>
              </select>
            )}
          </div>

          <textarea
            rows={2}
            value={insertText}
            onChange={e => setInsertText(e.target.value)}
            placeholder={attUi.textToInsertPh}
            className={`w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none resize-y ${
              isLight ? 'bg-white border-gray-200 text-gray-900' : 'bg-zinc-950/70 border-white/10 text-zinc-100'
            }`}
          />

          {patchErr && <div className="text-red-400">{patchErr}</div>}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <label
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border cursor-pointer ${
                  isLight ? 'bg-white border-gray-200 hover:bg-gray-100' : 'bg-white/5 border-white/10 hover:bg-white/10'
                }`}
              >
                <ImagePlus size={12} className="text-blue-400" />
                <span>{attUi.chooseImage}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    const img = await readImagePayloadFromFile(f);
                    if (img) setSelectedImg(img);
                  }}
                />
              </label>

              {chatImgs.length > 0 && (
                <select
                  value=""
                  onChange={e => {
                    const picked = chatImgs.find(ci => ci.label === e.target.value);
                    if (picked) setSelectedImg({ name: picked.label, dataUrl: picked.dataUrl });
                  }}
                  className={`px-2 py-1 rounded-lg border outline-none max-w-[140px] ${
                    isLight ? 'bg-white border-gray-200' : 'bg-zinc-900 border-white/10'
                  }`}
                >
                  <option value="">{attUi.pickChatImage}</option>
                  {chatImgs.map(ci => (
                    <option key={ci.label} value={ci.label}>{ci.label}</option>
                  ))}
                </select>
              )}

              {selectedImg && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-400">
                  <span className="truncate max-w-[110px]">{selectedImg.name}</span>
                  <button type="button" onClick={() => setSelectedImg(null)} className="cursor-pointer">
                    <X size={10} />
                  </button>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadDoc}
                className={`px-2.5 py-1 rounded-lg border font-medium cursor-pointer ${
                  isLight ? 'bg-white border-gray-200 hover:bg-gray-100' : 'bg-white/5 border-white/10 hover:bg-white/10'
                }`}
              >
                {attUi.downloadUpdated}
              </button>
              <button
                type="button"
                disabled={isPatching || (!insertText.trim() && !selectedImg)}
                onClick={handlePatchDocument}
                className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold cursor-pointer"
              >
                {isPatching ? attUi.inserting : attUi.insertNow}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface MessageListProps {
  messages: Message[];
  isThinking: boolean;
  theme: Theme;
  language?: Language;
  t: TranslationStrings;
  selection: { text: string, x: number, y: number } | null;
  workspaceFiles?: WorkspaceFile[];
  onApplyFile?: (path: string, content: string) => void;
  onApplyPatch?: (patch: FilePatchBlock) => void;
  onApplyAllFiles?: (files: { path: string; content: string }[]) => void;
  onOpenWorkspaceRunner?: () => void;
  onOpenWorkspaceFile?: (path: string) => void;
  onUpdateAttachment?: (msgId: string, attId: string, patch: Partial<Attachment>) => void;
  onOpenSafeWeb?: (url: string) => void;
  onSelectSuggestion?: (prompt: string) => void;
  onRetryChart?: (msgId: string, brokenConfig: string) => void;
  onVote: (id: string) => void;
  onCopy: (text: string) => void;
  onQuote: (text: string) => void;
  onCloseSelection: () => void;
  scrollRef: React.RefObject<HTMLDivElement>;
  onScroll: (e: React.UIEvent<HTMLDivElement>) => void;
  narratorVoice?: NarratorSelection;
  speakingMessageId?: string | null;
  loadingSpeechMessageId?: string | null;
  onSpeakMessage?: (text: string, msgId: string) => void;
  onStopSpeaking?: () => void;
}

interface MessageItemProps {
  msg: Message;
  isLastMsg: boolean;
  isThinking: boolean;
  theme: Theme;
  isLight: boolean;
  language?: Language;
  t: TranslationStrings;
  attachedImages: Record<string, string>;
  workspaceFiles: WorkspaceFile[];
  isThoughtOpen: boolean;
  isAppliedAll: boolean;
  onToggleThought: (id: string, currentlyOpen: boolean) => void;
  onApplyFile?: (path: string, content: string) => void;
  onApplyPatch?: (patch: FilePatchBlock) => void;
  onApplyAllFiles?: (msgId: string, files: { path: string; content: string }[]) => void;
  onOpenWorkspaceRunner?: () => void;
  onOpenWorkspaceFile?: (path: string) => void;
  onUpdateAttachment?: (msgId: string, attId: string, patch: Partial<Attachment>) => void;
  onOpenSafeWeb?: (url: string) => void;
  onSelectSuggestion?: (prompt: string) => void;
  onRetryChart?: (msgId: string, brokenConfig: string) => void;
  narratorVoice?: NarratorSelection;
  speakingMessageId?: string | null;
  loadingSpeechMessageId?: string | null;
  onSpeakMessage?: (text: string, msgId: string) => void;
  onStopSpeaking?: () => void;
}

const MessageItem: React.FC<MessageItemProps> = React.memo(({
  msg,
  isLastMsg,
  isThinking,
  theme,
  isLight,
  language,
  t,
  attachedImages,
  workspaceFiles,
  isThoughtOpen,
  isAppliedAll,
  onToggleThought,
  onApplyFile,
  onApplyPatch,
  onApplyAllFiles,
  onOpenWorkspaceRunner,
  onOpenWorkspaceFile,
  onUpdateAttachment,
  onOpenSafeWeb,
  onSelectSuggestion,
  onRetryChart,
  narratorVoice = 'auto',
  speakingMessageId = null,
  loadingSpeechMessageId = null,
  onSpeakMessage,
  onStopSpeaking,
}) => {
  const uiExtras = getUiExtras(language);
  const isCurrentlyStreamingThought = isLastMsg && isThinking && !msg.content;
  const isStreamingReply = isLastMsg && isThinking && msg.role === 'assistant';
  const hasThought = Boolean(msg.thought && msg.thought.trim().length > 0);
  const isMsgSpeaking = speakingMessageId === msg.id;
  const isMsgLoadingSpeech = loadingSpeechMessageId === msg.id;
  const activeNarrator = useMemo(
    () => resolveNarratorForText(narratorVoice, msg.content || '', language),
    [narratorVoice, msg.content, language]
  );

  const extractedFiles = useMemo(
    () => (msg.role === 'assistant' ? extractFilesFromMarkdown(msg.content) : []),
    [msg.role, msg.content]
  );

  const fileOps = useMemo(() => {
    if (msg.role !== 'assistant') return [];
    if (!isStreamingReply && msg.fileOps && msg.fileOps.length > 0) {
      return msg.fileOps;
    }
    return extractFileOperationsFromMarkdown(
      msg.content,
      workspaceFiles.map((wf) => wf.path),
      isStreamingReply
    );
  }, [msg.role, msg.content, msg.fileOps, workspaceFiles, isStreamingReply]);

  const codeFilesForZip = useMemo(
    () => extractedFiles.filter(f => !f.filename.endsWith('.docx') && !f.filename.endsWith('.pptx') && !f.filename.endsWith('.pdf')),
    [extractedFiles]
  );

  const fallbackCodeByPath = useMemo(() => {
    const map: Record<string, string> = {};
    for (const f of codeFilesForZip) {
      map[f.filename.toLowerCase()] = f.content;
    }
    return map;
  }, [codeFilesForZip]);

  const is3DModelAttachment = (att: Attachment) => /\.(obj|glb|gltf)$/i.test(att.name || '');

  const modelAttachments = useMemo(
    () => (msg.attachments ? msg.attachments.filter((att) => is3DModelAttachment(att) && Boolean(att.data || att.textContent)) : []),
    [msg.attachments]
  );

  const assistantModelLinks = useMemo(
    () => (msg.role === 'assistant' ? extractModel3DLinksFromMarkdown(msg.content) : []),
    [msg.role, msg.content]
  );

  const treeAttachments = useMemo(
    () => (msg.role === 'user' && msg.attachments ? msg.attachments.filter(att => att.textContent && isDirectoryTreeText(att.textContent) && !is3DModelAttachment(att)) : []),
    [msg.role, msg.attachments]
  );

  const textFileAttachments = useMemo(
    () =>
      msg.role === 'user' && msg.attachments
        ? msg.attachments.filter(att => typeof att.textContent === 'string' && !isDirectoryTreeText(att.textContent) && !is3DModelAttachment(att))
        : [],
    [msg.role, msg.attachments]
  );

  const docAttachments = useMemo(
    () =>
      msg.role === 'user' && msg.attachments
        ? msg.attachments.filter(att => /\.(docx|pptx)$/i.test(att.name) && Boolean(att.data))
        : [],
    [msg.role, msg.attachments]
  );

  const nonTextBadgeAttachments = useMemo(
    () =>
      msg.role === 'user' && msg.attachments
        ? msg.attachments.filter(
            att =>
              !is3DModelAttachment(att) &&
              !( /\.(docx|pptx)$/i.test(att.name) && Boolean(att.data) ) &&
              (typeof att.textContent !== 'string' || isDirectoryTreeText(att.textContent))
          )
        : [],
    [msg.role, msg.attachments]
  );

  return (
    <div className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} group`}>
      <div className={`relative max-w-[88%] md:max-w-[78%] ${msg.role === 'assistant' ? 'w-full' : ''}`}>
        {msg.role === 'assistant' && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2.5 mb-1 px-1">
              <div className="w-7 h-7 rounded-xl overflow-hidden bg-black/20 border border-white/10 flex items-center justify-center shadow-sm shrink-0">
                <img
                  src="/asset/TMlogo.png"
                  alt="TheMaster"
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              </div>
              <span className="text-xs font-bold text-text-primary">TheMaster</span>
              {onSpeakMessage && !isStreamingReply && msg.content.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (isMsgSpeaking || isMsgLoadingSpeech) {
                      onStopSpeaking?.();
                    } else {
                      onSpeakMessage(msg.content, msg.id);
                    }
                  }}
                  title={`${isMsgSpeaking ? uiExtras.chatInput.narratorStopBtn : uiExtras.chatInput.narratorSpeakBtn} (${activeNarrator.name})`}
                  className={`ml-auto inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                    isMsgSpeaking
                      ? isLight
                        ? 'text-blue-600 bg-blue-50'
                        : 'text-blue-300 bg-blue-500/15'
                      : isMsgLoadingSpeech
                      ? isLight
                        ? 'text-slate-600 bg-slate-100'
                        : 'text-zinc-300 bg-white/[0.06]'
                      : isLight
                      ? 'text-slate-500 hover:text-slate-800 hover:bg-slate-100 opacity-80 group-hover:opacity-100'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] opacity-75 group-hover:opacity-100'
                  }`}
                >
                  {isMsgLoadingSpeech ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : isMsgSpeaking ? (
                    <Square size={11} className="fill-current" />
                  ) : (
                    <Volume2 size={13} />
                  )}
                  <span className="hidden sm:inline">
                    {isMsgLoadingSpeech
                      ? uiExtras.chatInput.narratorLoading
                      : isMsgSpeaking
                      ? uiExtras.chatInput.narratorStopBtn
                      : activeNarrator.shortLabel}
                  </span>
                </button>
              )}
            </div>

            {hasThought && (
              <div className={`rounded-2xl border overflow-hidden ${
                isLight
                  ? 'bg-slate-50 border-slate-200 text-slate-700'
                  : theme === Theme.MATRIX
                  ? 'bg-emerald-950/20 border-emerald-500/20 text-emerald-200/80'
                  : 'bg-white/[0.025] border-white/10 text-text-secondary'
              }`}>
                <button
                  type="button"
                  onClick={() => onToggleThought(msg.id, isThoughtOpen)}
                  className={`w-full flex items-center justify-between px-4 py-2.5 text-left text-xs font-semibold transition-colors ${
                    isLight ? 'hover:bg-slate-100' : 'hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Brain size={14} className={isCurrentlyStreamingThought ? 'text-blue-400 animate-pulse' : 'text-blue-400'} />
                    <span>{t.thoughtProcess}</span>
                    {isCurrentlyStreamingThought && (
                      <span className="inline-block w-1.5 h-1.5 rounded-full bg-blue-400 animate-ping ml-1" />
                    )}
                  </div>
                  {isThoughtOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>

                {isThoughtOpen && (
                  <div
                    className={`px-4 pb-3.5 pt-2 border-t text-xs leading-relaxed whitespace-pre-wrap font-mono max-h-64 overflow-y-auto ${
                      isLight ? 'border-slate-200 text-slate-600' : 'border-white/5 text-text-secondary/85'
                    }`}
                  >
                    {msg.thought}
                  </div>
                )}
              </div>
            )}

            {fileOps.length > 0 && (
              <FileOperationBox
                operations={fileOps}
                theme={theme}
                language={language}
                onSelectFile={onOpenWorkspaceFile}
                fallbackCodeByPath={fallbackCodeByPath}
              />
            )}

            {msg.content && (
              <div className="markdown-body">
                <div className={`p-4 sm:p-5 md:p-6 rounded-2xl sm:rounded-3xl rounded-tl-sm border shadow-sm relative ${
                  theme === Theme.MATRIX
                    ? 'bg-black/90 border-emerald-500/25'
                    : theme === Theme.CYBERPUNK
                    ? 'bg-slate-950/90 border-fuchsia-500/25'
                    : isLight
                    ? 'bg-white border-gray-200 shadow-gray-200/40 text-gray-900'
                    : 'bg-zinc-900/90 border-white/10 shadow-black/25'
                }`}>
                  {msg.content.includes("MODERATION_BLOCKED") ? (
                    <div className="flex items-start gap-4 text-left p-1">
                      <div className="p-2.5 bg-red-500/10 rounded-xl text-red-500 shrink-0 border border-red-500/20">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                        </svg>
                      </div>
                      <div className="flex flex-col gap-1">
                        <h3 className="text-xs font-bold uppercase text-red-500 tracking-wider">
                          {t.blockedTitle}
                        </h3>
                        <p className="text-xs text-red-400 font-medium leading-relaxed">
                          {msg.content.replace("🔒 [MODERATION_BLOCKED]", "").replace("MODERATION_BLOCKED", "").trim() || t.blockedDefault}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <>
                      <MarkdownRenderer
                        content={stripAllMcpDirectives(msg.content)}
                        theme={theme}
                        language={language}
                        t={t}
                        attachedImages={attachedImages}
                        workspaceFiles={workspaceFiles}
                        isStreaming={isStreamingReply}
                        onApplyFile={onApplyFile}
                        onApplyPatch={onApplyPatch}
                        onOpenSafeWeb={onOpenSafeWeb}
                        onRetryChart={onRetryChart ? (broken) => onRetryChart(msg.id, broken) : undefined}
                      />
                      {assistantModelLinks.map((ref, idx) => (
                        <ThreeDViewer
                          key={`${ref.url}-${idx}`}
                          fileUrl={ref.url}
                          filename={ref.filename}
                          format={ref.format}
                          theme={isLight ? 'light' : 'dark'}
                          language={language}
                        />
                      ))}
                      {modelAttachments.map((att) => {
                        const isObj = /\.obj$/i.test(att.name);
                        const fmt: 'obj' | 'glb' | 'gltf' = /\.glb$/i.test(att.name)
                          ? 'glb'
                          : /\.gltf$/i.test(att.name)
                          ? 'gltf'
                          : 'obj';
                        const dataUri =
                          att.data && att.data.startsWith('data:')
                            ? att.data
                            : att.data
                            ? `data:${fmt === 'glb' ? 'model/gltf-binary' : fmt === 'gltf' ? 'model/gltf+json' : 'text/plain'};base64,${att.data}`
                            : undefined;
                        return (
                          <ThreeDViewer
                            key={att.id}
                            fileUrl={isObj && att.textContent ? undefined : dataUri}
                            objText={isObj ? att.textContent : undefined}
                            filename={att.name}
                            format={fmt}
                            theme={isLight ? 'light' : 'dark'}
                            language={language}
                          />
                        );
                      })}
                    </>
                  )}
                </div>
              </div>
            )}

            {!isStreamingReply && codeFilesForZip.length >= 1 && (
              <div className="flex flex-wrap items-center gap-2 px-1">
                <button
                  type="button"
                  onClick={() =>
                    downloadZipFromFiles(
                      `project_${msg.id.slice(-4)}.zip`,
                      codeFilesForZip.map(f => ({ path: f.filename, content: f.content }))
                    )
                  }
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors ${
                    isLight
                      ? 'bg-amber-50 hover:bg-amber-100 border-amber-200 text-amber-800'
                      : 'bg-amber-500/10 hover:bg-amber-500/20 border-amber-500/30 text-amber-300'
                  }`}
                >
                  <FileBrandIcon type="zip" size={16} />
                  <span>{t.downloadZipPrefix} ({codeFilesForZip.length} {t.filesUnit})</span>
                </button>

                {onApplyAllFiles && (
                  <button
                    type="button"
                    onClick={() =>
                      onApplyAllFiles(
                        msg.id,
                        codeFilesForZip.map(f => ({ path: f.filename, content: f.content }))
                      )
                    }
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors ${
                      isAppliedAll || (msg.appliedFiles && msg.appliedFiles.length > 0)
                        ? 'bg-emerald-600 border-emerald-500 text-white'
                        : isLight
                        ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-700'
                        : 'bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/30 text-emerald-400'
                    }`}
                  >
                    <FolderCheck size={14} />
                    <span>
                      {isAppliedAll || (msg.appliedFiles && msg.appliedFiles.length > 0)
                        ? t.workspaceApplied
                        : t.workspaceApplyAll}
                    </span>
                  </button>
                )}

                {onOpenWorkspaceRunner && (
                  <button
                    type="button"
                    onClick={onOpenWorkspaceRunner}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-colors ${
                      isLight
                        ? 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-800'
                        : 'bg-white/5 hover:bg-white/10 border-white/10 text-text-primary'
                    }`}
                  >
                    <Play size={13} className="text-emerald-500" />
                    <span>{t.workspaceRunApp}</span>
                  </button>
                )}

                {msg.appliedFiles && msg.appliedFiles.length > 0 && (
                  <span className="text-[11px] font-mono text-emerald-400">
                    {uiExtras.attachmentCard.autoSaved} {msg.appliedFiles.join(', ')}
                  </span>
                )}
              </div>
            )}

            {/* Next-step follow-up suggestions under latest completed assistant reply */}
            {!isThinking && isLastMsg && onSelectSuggestion && msg.suggestedQuestions && msg.suggestedQuestions.length > 0 && (
              <div className="pt-1.5 px-1 space-y-1.5">
                <div className="text-[11px] font-semibold text-text-secondary/75">
                  {t.nextStepSuggestionsTitle}
                </div>
                <div className="flex flex-wrap gap-2">
                  {msg.suggestedQuestions.map((sq, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => onSelectSuggestion(sq)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors text-left ${
                        isLight
                          ? 'bg-gray-50 hover:bg-blue-50 border-gray-200 hover:border-blue-300 text-gray-800 hover:text-blue-700'
                          : 'bg-white/[0.03] hover:bg-white/[0.08] border-white/10 hover:border-blue-500/40 text-text-primary'
                      }`}
                    >
                      <span>{sq}</span>
                      <ArrowUpRight size={12} className="text-blue-400 shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {msg.role === 'user' && (() => {
          const trimmedUserContent = msg.content.trim();
          const fencedTreeMatch = trimmedUserContent.match(/^```(?:tree|dir|dirtree|filetree|ascii-tree)(?:\s+([^\n]*))?\n([\s\S]*?)```$/i);
          const plainUserTree = !trimmedUserContent.includes('```') && isDirectoryTreeText(trimmedUserContent);
          const imageAttachments = (msg.attachments || []).filter(att => att.mimeType?.startsWith('image/') && att.data);
          const audioAttachments = (msg.attachments || []).filter(att => isAudioMedia(att.mimeType, att.name) && att.data);
          const videoAttachments = (msg.attachments || []).filter(att => isVideoMedia(att.mimeType, att.name) && att.data);

          return (
            <div className="flex flex-col items-end gap-2">
              {nonTextBadgeAttachments.length > 0 && (
                <div className="flex flex-wrap justify-end gap-1.5">
                  {nonTextBadgeAttachments.map(att => (
                    <span
                      key={att.id}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-medium ${
                        isLight
                          ? 'bg-white border-gray-200 text-gray-700'
                          : 'bg-white/5 border-white/10 text-text-secondary'
                      }`}
                    >
                      <Paperclip size={11} />
                      {att.name}
                    </span>
                  ))}
                </div>
              )}

              {docAttachments.length > 0 && (
                <div className="flex flex-col items-end gap-2 w-full">
                  {docAttachments.map(att => (
                    <DocumentAttachmentCard
                      key={att.id}
                      att={att}
                      msgId={msg.id}
                      isLight={isLight}
                      language={language}
                      attachedImages={attachedImages}
                      onUpdateAttachment={onUpdateAttachment}
                    />
                  ))}
                </div>
              )}

              {textFileAttachments.length > 0 && (
                <div className="flex flex-col items-end gap-2 w-full">
                  {textFileAttachments.map(att => (
                    <TextAttachmentCard
                      key={att.id}
                      att={att}
                      msgId={msg.id}
                      isLight={isLight}
                      language={language}
                      attachedImages={attachedImages}
                      onUpdateAttachment={onUpdateAttachment}
                    />
                  ))}
                </div>
              )}

              {modelAttachments.length > 0 && (
                <div className="w-full max-w-xl text-left flex flex-col gap-2">
                  {modelAttachments.map((att) => {
                    const isObj = /\.obj$/i.test(att.name);
                    const fmt: 'obj' | 'glb' | 'gltf' = /\.glb$/i.test(att.name)
                      ? 'glb'
                      : /\.gltf$/i.test(att.name)
                      ? 'gltf'
                      : 'obj';
                    const dataUri =
                      att.data && att.data.startsWith('data:')
                        ? att.data
                        : att.data
                        ? `data:${fmt === 'glb' ? 'model/gltf-binary' : fmt === 'gltf' ? 'model/gltf+json' : 'text/plain'};base64,${att.data}`
                        : undefined;
                    return (
                      <ThreeDViewer
                        key={att.id}
                        fileUrl={isObj && att.textContent ? undefined : dataUri}
                        objText={isObj ? att.textContent : undefined}
                        filename={att.name}
                        format={fmt}
                        theme={isLight ? 'light' : 'dark'}
                        language={language}
                        height={320}
                      />
                    );
                  })}
                </div>
              )}

              {imageAttachments.length > 0 && (
                <div className="flex flex-wrap justify-end gap-2">
                  {imageAttachments.map(att => (
                    <img
                      key={att.id}
                      src={att.data.startsWith('data:') ? att.data : `data:${att.mimeType};base64,${att.data}`}
                      alt={att.name}
                      className="max-h-40 max-w-[220px] rounded-2xl border border-white/15 object-cover shadow-md"
                    />
                  ))}
                </div>
              )}

              {audioAttachments.length > 0 && (
                <div className="flex flex-col items-end gap-1.5 w-full max-w-xs">
                  {audioAttachments.map(att => {
                    const mime = inferMediaMimeType(att.name, att.mimeType);
                    const src = att.data.startsWith('data:') ? att.data : `data:${mime};base64,${att.data}`;
                    return (
                      <div key={att.id} className={`w-full p-2 rounded-xl border ${isLight ? 'bg-white border-gray-200' : 'bg-white/5 border-white/10'}`}>
                        <div className="text-[10px] font-mono text-text-secondary truncate mb-1">{att.name}</div>
                        <audio controls preload="metadata" className="w-full h-8" src={src} />
                      </div>
                    );
                  })}
                </div>
              )}

              {videoAttachments.length > 0 && (
                <div className="flex flex-col items-end gap-2 w-full max-w-sm">
                  {videoAttachments.map(att => {
                    const mime = inferMediaMimeType(att.name, att.mimeType);
                    const src = att.data.startsWith('data:') ? att.data : `data:${mime};base64,${att.data}`;
                    return (
                      <video
                        key={att.id}
                        controls
                        preload="metadata"
                        src={src}
                        className="w-full max-h-56 rounded-2xl border border-white/15 bg-black object-contain shadow-md"
                      />
                    );
                  })}
                </div>
              )}

              {fencedTreeMatch ? (
                <div className="w-full max-w-xl text-left">
                  <DirectoryTreeBlock
                    treeText={fencedTreeMatch[2].trim()}
                    title={fencedTreeMatch[1]?.trim() || t.treeTitle}
                    appTheme={theme}
                    t={t}
                  />
                </div>
              ) : plainUserTree ? (
                <div className="w-full max-w-xl text-left">
                  <DirectoryTreeBlock
                    treeText={trimmedUserContent}
                    appTheme={theme}
                    t={t}
                  />
                </div>
              ) : (
                <div className={`px-5 py-3.5 text-white rounded-3xl rounded-tr-sm shadow-md font-medium leading-relaxed whitespace-pre-wrap ${
                  theme === Theme.MATRIX
                    ? 'bg-gradient-to-br from-emerald-600 to-teal-800'
                    : theme === Theme.CYBERPUNK
                    ? 'bg-gradient-to-br from-fuchsia-600 to-pink-700'
                    : 'bg-gradient-to-br from-blue-600 to-indigo-700'
                }`}>
                  {msg.content}
                </div>
              )}

              {treeAttachments.map(att => (
                <div key={att.id} className="w-full max-w-xl text-left">
                  <DirectoryTreeBlock
                    treeText={att.textContent || ''}
                    title={att.name}
                    appTheme={theme}
                    t={t}
                  />
                </div>
              ))}
            </div>
          );
        })()}
      </div>
    </div>
  );
});

const MessageList: React.FC<MessageListProps> = ({ 
  messages, 
  isThinking, 
  theme, 
  language,
  t,
  selection,
  workspaceFiles = [],
  onApplyFile,
  onApplyPatch,
  onApplyAllFiles,
  onOpenWorkspaceRunner,
  onOpenWorkspaceFile,
  onUpdateAttachment,
  onOpenSafeWeb,
  onSelectSuggestion,
  onRetryChart,
  onCopy, 
  onQuote,
  onCloseSelection,
  scrollRef,
  onScroll,
  narratorVoice = 'auto',
  speakingMessageId = null,
  loadingSpeechMessageId = null,
  onSpeakMessage,
  onStopSpeaking,
}) => {
  const isLight = theme === Theme.LIGHT;
  const [thoughtToggles, setThoughtToggles] = useState<Record<string, boolean>>({});
  const [appliedAllMsgId, setAppliedAllMsgId] = useState<string | null>(null);

  const attachedImages = useMemo(() => {
    const map: Record<string, string> = {};
    for (const wf of workspaceFiles) {
      if (wf.dataUrl) {
        map[wf.path] = wf.dataUrl;
        map[wf.name] = wf.dataUrl;
        map[`asset/${wf.name}`] = wf.dataUrl;
        map[`attach://${wf.path}`] = wf.dataUrl;
        map[`attach://${wf.name}`] = wf.dataUrl;
      }
    }
    let imgIdx = 1;
    for (const m of messages) {
      for (const att of m.attachments || []) {
        if (att.mimeType?.startsWith('image/') && att.data) {
          const dataUri = att.data.startsWith('data:')
            ? att.data
            : `data:${att.mimeType};base64,${att.data}`;
          map[att.id] = dataUri;
          map[`attach://${att.id}`] = dataUri;
          if (att.name) {
            map[att.name] = dataUri;
            map[`attach://${att.name}`] = dataUri;
          }
          map[`attach://${imgIdx}`] = dataUri;
          imgIdx++;
        }
      }
    }
    return map;
  }, [messages, workspaceFiles]);

  const toggleThought = React.useCallback((id: string, currentlyOpen: boolean) => {
    setThoughtToggles(prev => ({ ...prev, [id]: !currentlyOpen }));
  }, []);

  const handleApplyAll = React.useCallback((msgId: string, files: { path: string; content: string }[]) => {
    if (!onApplyAllFiles) return;
    onApplyAllFiles(files);
    setAppliedAllMsgId(msgId);
    setTimeout(() => setAppliedAllMsgId(null), 2400);
  }, [onApplyAllFiles]);

  return (
    <div 
      ref={scrollRef}
      onScroll={onScroll}
      className="flex-1 overflow-y-auto overscroll-contain pt-4 pb-6 sm:pt-6 sm:pb-8 px-2.5 sm:px-4 lg:px-0 no-scrollbar relative z-10"
      style={{ WebkitOverflowScrolling: 'touch' }}
    >
      <div className="max-w-4xl mx-auto space-y-6 sm:space-y-8">
        {messages.length === 0 && !isThinking && (
          <div className="min-h-[55vh] flex items-center justify-center pointer-events-none">
            <motion.div 
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              className="flex flex-col items-center justify-center text-center select-none relative z-10"
            >
              <div className={`w-20 h-20 rounded-3xl overflow-hidden flex items-center justify-center border shadow-xl ${
                theme === Theme.MATRIX 
                  ? 'bg-black/80 border-emerald-500/30 shadow-emerald-950/40' 
                  : theme === Theme.CYBERPUNK 
                  ? 'bg-slate-950/80 border-fuchsia-500/30' 
                  : isLight
                  ? 'bg-white border-gray-200 shadow-gray-200/60'
                  : 'bg-white/[0.04] border-white/10 shadow-black/50'
              }`}>
                <img
                  src="/asset/TMlogo.png"
                  alt="TheMaster"
                  className="w-full h-full object-cover select-none"
                  referrerPolicy="no-referrer"
                />
              </div>

              <h2 className={`mt-4 text-xs font-bold uppercase tracking-[0.3em] ${
                theme === Theme.MATRIX 
                  ? 'text-emerald-400/80' 
                  : theme === Theme.CYBERPUNK 
                  ? 'text-fuchsia-300' 
                  : isLight
                  ? 'text-slate-600'
                  : 'text-white/70'
              }`}>
                TheMaster
              </h2>
            </motion.div>
          </div>
        )}

        {messages.map((msg, msgIdx) => {
          const isLastMsg = msgIdx === messages.length - 1;
          const isCurrentlyStreamingThought = isLastMsg && isThinking && !msg.content;
          if (msg.role === 'assistant' && isLastMsg && isThinking && !msg.content && !msg.thought) {
            return null;
          }

          const isThoughtOpen = thoughtToggles[msg.id] !== undefined
            ? thoughtToggles[msg.id]
            : isCurrentlyStreamingThought;

          return (
            <MessageItem
              key={msg.id}
              msg={msg}
              isLastMsg={isLastMsg}
              isThinking={isThinking}
              theme={theme}
              isLight={isLight}
              language={language}
              t={t}
              attachedImages={attachedImages}
              workspaceFiles={workspaceFiles}
              isThoughtOpen={isThoughtOpen}
              isAppliedAll={appliedAllMsgId === msg.id}
              onToggleThought={toggleThought}
              onApplyFile={onApplyFile}
              onApplyPatch={onApplyPatch}
              onApplyAllFiles={onApplyAllFiles ? handleApplyAll : undefined}
              onOpenWorkspaceRunner={onOpenWorkspaceRunner}
              onOpenWorkspaceFile={onOpenWorkspaceFile}
              onUpdateAttachment={onUpdateAttachment}
              onOpenSafeWeb={onOpenSafeWeb}
              onSelectSuggestion={onSelectSuggestion}
              onRetryChart={onRetryChart}
              narratorVoice={narratorVoice}
              speakingMessageId={speakingMessageId}
              loadingSpeechMessageId={loadingSpeechMessageId}
              onSpeakMessage={onSpeakMessage}
              onStopSpeaking={onStopSpeaking}
            />
          );
        })}

        {isThinking && !(messages.length > 0 && messages[messages.length - 1].role === 'assistant' && messages[messages.length - 1].content) && (
          <div className="flex justify-start">
            <TypingIndicator t={t} />
          </div>
        )}
      </div>

      <AnimatePresence>
        {selection && (
          <motion.div 
            initial={{ opacity: 0, scale: 0.9, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 8 }}
            style={{ left: selection.x, top: selection.y }}
            className={`fixed z-50 -translate-x-1/2 flex items-center gap-1 p-1 rounded-2xl shadow-2xl backdrop-blur-md scale-90 lg:scale-100 border ${
              isLight ? 'bg-white border-gray-200' : 'bg-secondary border-white/10'
            }`}
          >
            <button 
              onClick={() => onQuote(selection.text)}
              className="p-2 hover:bg-white/5 rounded-xl text-[10px] font-bold uppercase tracking-wider text-text-secondary hover:text-text-primary transition-colors flex items-center gap-2"
            >
              <MessageSquare size={12} />
              {t.quoteAction}
            </button>
            <div className="w-[1px] h-4 bg-white/10" />
            <button 
               onClick={() => onCopy(selection.text)}
               className="p-2 hover:bg-white/5 rounded-xl text-[10px] font-bold uppercase tracking-wider text-text-secondary hover:text-text-primary transition-colors flex items-center gap-2"
            >
              <FileText size={12} />
              {t.copyAction}
            </button>
            <div className="w-[1px] h-4 bg-white/10" />
            <button 
               onClick={onCloseSelection}
               className="p-2 hover:bg-white/5 rounded-xl text-text-secondary hover:text-red-500 transition-colors"
            >
              <X size={12} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default React.memo(MessageList);
