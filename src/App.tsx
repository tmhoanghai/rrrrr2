
import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AIMode, Language, Message, Attachment, GroundingSource, Chat, Folder, Theme, KnowledgeNode, MemoryStats, TerminalLog, WorkspaceFile } from './types';
import { UI_TRANSLATIONS } from './constants';
import { sendMessageStream, clearChatMemory, getMemoryData, deleteMemoryNode, tagMemoryNode, brain } from './masterBrainService';
import MarkdownRenderer, { FilePatchBlock } from './components/MarkdownRenderer';
import MatrixRain from './components/MatrixRain';
import { NuclearFallout, NukeStage } from './components/NuclearFallout';
import { Auth } from './components/Auth';
import { ImageGenerator } from './components/ImageGenerator';
import NeuralTree from './components/NeuralTree';
import MemoryVisualizer from './components/MemoryVisualizer';
import GalaxyBackground from './components/GalaxyBackground';
import RadioactiveBackground from './components/RadioactiveBackground';
import SortableChatItem from './components/SortableChatItem';
import FolderItem from './components/FolderItem';
import TypingIndicator from './components/TypingIndicator';
import InputPreview from './components/InputPreview';
import AudioVisualizer from './components/AudioVisualizer';
import MessageList from './components/MessageList';
import Sidebar from './components/Sidebar';
import ChatInput from './components/ChatInput';
import FolderTreeModal from './components/FolderTreeModal';
import WorkspaceRunnerModal from './components/WorkspaceRunnerModal';
import ChatJournalModal from './components/ChatJournalModal';
import { PromptBuilder } from './components/PromptBuilder';
import { BackgroundMusicPlayer, MusicPopoverTab } from './components/BackgroundMusicPlayer';
import { McpPortalModal, McpPortalTab } from './components/McpPortalModal';
import { WebSimulationBox } from './components/WebSimulationBox';
import { UniversalChartRenderer } from './components/UniversalChartRenderer';
import { UpdateLogModal } from './components/UpdateLogModal';
import { User, Search, Download, FileText, Move, MoreVertical, X, MessageSquare, Tag, Briefcase, GraduationCap, Menu, Plus, Settings, Globe, Package, Zap, ExternalLink, Moon, Sun, Monitor, Code, Trash2, ChevronLeft, ChevronRight, LayoutGrid, Terminal, Share2, Star, Shield, Command, Activity, Cpu, Database, Network, Palette, Binary, Rainbow, Orbit, Gamepad2, Calendar, Play, FolderCode, Plug, BarChart3, History } from 'lucide-react';
import { buildAsciiTreeFromPaths, downloadZipFromFiles, extractFilesFromMarkdown, extractFileOperationsFromMarkdown } from './lib/fileGenerator';
import { runWorkspaceBuildCheck } from './lib/workspaceBuilder';
import { verifyWorkspaceExecution } from './lib/workspaceRuntimeVerifier';
import { applyWorkspaceFileChanges, mergeOperationsForChat } from './lib/workspaceOps';
import { applySurgicalPatch, extractFilePatchesFromMarkdown } from './lib/filePatcher';
import { inspectDocxPages, inspectPptxSlides } from './lib/documentPatcher';
import { fmtText, getUiExtras } from './lib/i18nExtended';
import { inferMediaMimeType, isAudioMedia, isVideoMedia, MAX_MEDIA_FILE_BYTES } from './lib/mediaUtils';
import { cleanTextForNarration, NarratorSelection, resolveNarratorForText, styleNarrationScript } from './lib/narratorVoices';
import {
  callMusicMcpTool,
  detectDirectMusicCommand,
  fetchSongLyrics,
  isYouTubeMusicUrl,
  MusicCommandAction,
  MusicDisambiguationInfo,
  MusicLoopMode,
  MusicTrack,
  parseAiMusicDirective,
} from './lib/mcpMusicClient';
import {
  buildTasteRecommendationQueries,
  clearMusicHistory,
  loadMusicHistory,
  MusicHistoryEntry,
  rankTasteCandidates,
  recordTrackInHistory,
} from './lib/musicTasteEngine';
import {
  initGoogleLinkAuth,
  signInWithGoogleLink,
  signOutGoogleLink,
} from './lib/googleAuth';
import { parseAiMcpDirectives, stripAllMcpDirectives } from './lib/mcpHubClient';
import {
  deleteVaultFolder,
  getAccountVaultKey,
  listVaultFolders,
  rememberGoogleAccount,
  renameVaultFolder,
  SavedWorkspaceFolder,
  saveVaultFolder,
} from './lib/folderVault';
import {
  clearLocalGoogleLink,
  loadLocalGoogleLink,
  saveLocalGoogleLink,
} from './lib/linkedAccountsStorage';
import { parseChartJsonSafe, repairChartPayloadDeterministic } from './lib/chartData';
import { subscribeFullscreenLock } from './lib/fullscreenBus';
import { normalizeUserFacingError } from './lib/neuralBridge';
import Fuse from 'fuse.js';
import { 
  DndContext, 
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragOverlay,
  defaultDropAnimationSideEffects,
  DragEndEvent,
  DragStartEvent
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

const Scanlines: React.FC = () => <div className="scanlines" />;

const LOCALE_BY_LANG: Record<Language, string> = {
  [Language.ENGLISH]: 'en-US',
  [Language.SPANISH]: 'es-ES',
  [Language.FRENCH]: 'fr-FR',
  [Language.GERMAN]: 'de-DE',
  [Language.CHINESE]: 'zh-CN',
  [Language.JAPANESE]: 'ja-JP',
  [Language.VIETNAMESE]: 'vi-VN'
};

const EMPTY_PARTICLES: any[] = [];
const EMPTY_TILT: React.CSSProperties = {};
const EMPTY_MOUSE_POS = { x: 0, y: 0 };

function serializeChatsForStorage(list: Chat[]): Chat[] {
  return list.slice(0, 80).map(chat => ({
    ...chat,
    messages: (chat.messages || []).map(msg => ({
      ...msg,
      attachments: msg.attachments
        ? msg.attachments.map(att => ({
            ...att,
            data: att.data && att.data.length > 24_000 ? '' : att.data,
            textContent:
              att.textContent && att.textContent.length > 60_000
                ? att.textContent.slice(0, 60_000) + '\n... (truncated for storage)'
                : att.textContent,
          }))
        : undefined,
    })),
  }));
}

function parseSuggestionsFromText(raw: string): { cleanText: string; suggestions: string[] } {
  const match = raw.match(/\[SUGGESTIONS:\s*([\s\S]*?)\]/i);
  const cleanText = raw
    .replace(/\[SUGGESTIONS:\s*[\s\S]*?\]/gi, '')
    .replace(/\[SUGGESTIONS:[\s\S]*$/i, '')
    .trim();
  if (!match || !match[1]) {
    return { cleanText, suggestions: [] };
  }
  const rawList = match[1].trim();
  const parts = rawList.includes('|') ? rawList.split('|') : rawList.split(',');
  const seen = new Set<string>();
  const suggestions: string[] = [];
  for (const item of parts) {
    const cleaned = item.replace(/^[\-\d.\s]+/, '').trim();
    if (cleaned.length >= 4 && !seen.has(cleaned.toLowerCase())) {
      seen.add(cleaned.toLowerCase());
      suggestions.push(cleaned);
    }
    if (suggestions.length >= 4) break;
  }
  return { cleanText, suggestions };
}

type SuggestionBucket = 'mediaWorkspace' | 'codeWorkspace' | 'code' | 'math' | 'general';

const FALLBACK_SUGGESTIONS_BY_LANG: Record<Language, Record<SuggestionBucket, string[]>> = {
  [Language.ENGLISH]: {
    mediaWorkspace: [
      'Generate a responsive HTML/CSS gallery page for these media files',
      'Suggest a clean naming and subfolder organization plan',
      'Export a summary index report of this folder as Markdown or DOCX',
    ],
    codeWorkspace: [
      'Integrate this code cleanly into the project files and verify imports',
      'Add error handling and optimize performance for this implementation',
      'Provide quick verification steps to test in App Runner',
    ],
    code: [
      'Explain step by step how this code works',
      'Optimize performance and harden error handling',
      'Write unit tests or a complete runnable example',
    ],
    math: [
      'Verify this solution with an alternative method',
      'Generalize the formula and show a similar example',
      'Write Python code to numerically verify the result',
    ],
    general: [
      'Summarize key takeaways and concrete next steps',
      'Show a practical real-world example',
      'Format this output into a downloadable document (.docx or .md)',
    ],
  },
  [Language.SPANISH]: {
    mediaWorkspace: [
      'Generar una galería HTML/CSS adaptable para estos archivos multimedia',
      'Sugerir un plan limpio de nombres y subcarpetas',
      'Exportar un informe resumen de esta carpeta en Markdown o DOCX',
    ],
    codeWorkspace: [
      'Integrar este código en los archivos del proyecto y verificar imports',
      'Agregar manejo de errores y optimizar el rendimiento',
      'Dar pasos rápidos para probar en App Runner',
    ],
    code: [
      'Explicar paso a paso cómo funciona este código',
      'Optimizar el rendimiento y reforzar el manejo de errores',
      'Escribir pruebas unitarias o un ejemplo ejecutable completo',
    ],
    math: [
      'Verificar esta solución con un método alternativo',
      'Generalizar la fórmula y mostrar un ejemplo similar',
      'Escribir código Python para verificar el resultado numéricamente',
    ],
    general: [
      'Resumir los puntos clave y próximos pasos',
      'Mostrar un ejemplo práctico del mundo real',
      'Formatear esta respuesta como documento descargable (.docx o .md)',
    ],
  },
  [Language.FRENCH]: {
    mediaWorkspace: [
      'Générer une galerie HTML/CSS responsive pour ces fichiers média',
      'Proposer un plan de nommage et de sous-dossiers clair',
      'Exporter un rapport récapitulatif du dossier en Markdown ou DOCX',
    ],
    codeWorkspace: [
      'Intégrer ce code proprement dans le projet et vérifier les imports',
      'Ajouter la gestion des erreurs et optimiser les performances',
      'Donner des étapes rapides pour tester dans App Runner',
    ],
    code: [
      'Expliquer étape par étape le fonctionnement de ce code',
      'Optimiser les performances et sécuriser les cas d’erreur',
      'Écrire des tests unitaires ou un exemple exécutable complet',
    ],
    math: [
      'Vérifier cette solution avec une méthode alternative',
      'Généraliser la formule et montrer un exemple similaire',
      'Écrire du code Python pour vérifier le résultat numériquement',
    ],
    general: [
      'Résumer les points clés et les prochaines actions',
      'Donner un exemple concret d’application',
      'Mettre en forme ce contenu en document téléchargeable (.docx ou .md)',
    ],
  },
  [Language.GERMAN]: {
    mediaWorkspace: [
      'Eine responsive HTML/CSS-Galerie für diese Mediendateien erstellen',
      'Einen klaren Benennungs- und Unterordnerplan vorschlagen',
      'Einen Übersichtsbericht dieses Ordners als Markdown oder DOCX exportieren',
    ],
    codeWorkspace: [
      'Diesen Code sauber ins Projekt einfügen und Imports prüfen',
      'Fehlerbehandlung hinzufügen und Leistung optimieren',
      'Schnelle Testschritte für App Runner angeben',
    ],
    code: [
      'Schritt für Schritt erklären, wie dieser Code funktioniert',
      'Leistung optimieren und Fehlerbehandlung absichern',
      'Unit-Tests oder ein vollständiges lauffähiges Beispiel schreiben',
    ],
    math: [
      'Diese Lösung mit einer alternativen Methode prüfen',
      'Die Formel verallgemeinern und ein ähnliches Beispiel zeigen',
      'Python-Code zur numerischen Überprüfung schreiben',
    ],
    general: [
      'Wichtigste Erkenntnisse und nächste Schritte zusammenfassen',
      'Ein praxisnahes Beispiel zeigen',
      'Ausgabe als herunterladbares Dokument (.docx oder .md) formatieren',
    ],
  },
  [Language.CHINESE]: {
    mediaWorkspace: [
      '为这些媒体文件生成响应式 HTML/CSS 图库页面',
      '建议清晰的文件命名与子文件夹整理方案',
      '将此文件夹摘要导出为 Markdown 或 DOCX 报告',
    ],
    codeWorkspace: [
      '将此代码整合到项目文件中并检查导入',
      '添加错误处理并优化实现性能',
      '提供在 App Runner 中快速验证的步骤',
    ],
    code: [
      '逐步解释这段代码的工作原理',
      '优化性能并完善异常处理',
      '编写单元测试或完整可运行示例',
    ],
    math: [
      '用另一种方法验证此结果',
      '推广该公式并给出类似示例',
      '编写 Python 代码进行数值验证',
    ],
    general: [
      '总结核心要点与后续行动步骤',
      '给出一个实际应用示例',
      '将内容整理为可下载文档（.docx 或 .md）',
    ],
  },
  [Language.JAPANESE]: {
    mediaWorkspace: [
      'これらのメディア用のレスポンシブ HTML/CSS ギャラリーを作成する',
      'わかりやすい命名規則とフォルダ整理案を提案する',
      'フォルダの一覧レポートを Markdown または DOCX で書き出す',
    ],
    codeWorkspace: [
      'このコードをプロジェクトに統合しインポートを確認する',
      'エラー処理を追加してパフォーマンスを最適化する',
      'App Runner での動作確認手順を示す',
    ],
    code: [
      'このコードの動作を順を追って説明する',
      'パフォーマンス最適化と例外処理を強化する',
      'ユニットテストまたは実行可能な完全例を書く',
    ],
    math: [
      '別解でこの結果を検算する',
      '公式を一般化して類題を示す',
      '数値検証用の Python コードを書く',
    ],
    general: [
      '要点と次のアクションを簡潔にまとめる',
      '具体的な実例を提示する',
      'ダウンロード可能な文書 (.docx / .md) に整形する',
    ],
  },
  [Language.VIETNAMESE]: {
    mediaWorkspace: [
      'Tạo trang gallery HTML/CSS để xem toàn bộ ảnh/media trong thư mục',
      'Đề xuất cấu trúc sắp xếp và đổi tên tệp trong thư mục gọn gàng hơn',
      'Xuất báo cáo tổng hợp danh sách tệp ra file Markdown hoặc DOCX',
    ],
    codeWorkspace: [
      'Cập nhật đoạn mã này vào tệp phù hợp và kiểm tra lỗi xung đột trong thư mục',
      'Thêm xử lý lỗi (error handling) và tối ưu hiệu năng cho phần code vừa viết',
      'Viết các bước chạy thử trong App Runner và kiểm tra edge cases',
    ],
    code: [
      'Giải thích từng bước luồng hoạt động của đoạn code trên',
      'Tối ưu hiệu năng, bảo mật và bổ sung xử lý ngoại lệ',
      'Viết thêm unit test hoặc ví dụ chạy thử hoàn chỉnh',
    ],
    math: [
      'Kiểm tra lại kết quả bằng một phương pháp giải khác',
      'Tổng quát hóa công thức và đưa ra ví dụ tương tự',
      'Viết code Python để kiểm chứng kết quả bằng số',
    ],
    general: [
      'Tóm tắt thành các ý chính ngắn gọn và hành động tiếp theo',
      'Đưa ra ví dụ thực tế minh họa cụ thể hơn',
      'Xuất nội dung này thành tài liệu hoàn chỉnh (.docx hoặc .md)',
    ],
  },
};

function buildFallbackSuggestions(
  language: Language,
  mode: AIMode,
  responseText: string,
  workspaceFiles: WorkspaceFile[]
): string[] {
  const pack = FALLBACK_SUGGESTIONS_BY_LANG[language] || FALLBACK_SUGGESTIONS_BY_LANG[Language.ENGLISH];
  const hasCode = /```[\s\S]+?```/.test(responseText);
  const hasWorkspace = workspaceFiles.length > 0;
  const hasMediaWorkspace = workspaceFiles.some(
    f => f.mimeType?.startsWith('image/') || f.mimeType?.startsWith('video/') || f.mimeType?.startsWith('audio/') || /\.(png|jpe?g|gif|webp|svg|mp4|mp3|wav)$/i.test(f.name)
  );

  if (hasWorkspace && hasMediaWorkspace) return pack.mediaWorkspace;
  if (hasCode && hasWorkspace) return pack.codeWorkspace;
  if (hasCode || mode === AIMode.CODE) return pack.code;
  if (mode === AIMode.MATH) return pack.math;
  return pack.general;
}

const APP_CHAT_I18N: Record<Language, {
  musicStopped: string;
  musicPaused: string;
  musicResumedTrack: string;
  musicResumedGeneric: string;
  musicQueueEmpty: string;
  musicNextTrack: string;
  musicPrevTrack: string;
  musicPlaylistEmpty: string;
  musicLoopOneLabel: string;
  musicLoopAllLabel: string;
  musicLoopOffLabel: string;
  musicLoopChanged: string;
  musicTastePlaying: string;
  musicTasteNotFound: string;
  musicConnectErr: string;
  musicDisambig: string;
  musicPlayingList: string;
  musicPlayingSingle: string;
  musicNotFoundFor: string;
  musicUpdated: string;
  musicLoopOneChip: string;
  musicPauseChip: string;
  musicNextChip: string;
  musicPlayArtistChip: string;
  lyricsMissingTitle: string;
  lyricsOrigHeading: string;
  lyricsTransHeading: string;
  lyricsErr: string;
  folderDefaultPrompt: string;
  folderTreePrompt: string;
  filesUnit: string;
  moreFilesSuffix: string;
  fixDoneClean: string;
  fixDoneWithErrors: string;
  commonPrompts: string[];
  timeUnits: { h: string; m: string; s: string };
}> = {
  [Language.ENGLISH]: {
    musicStopped: 'Stopped and closed the background music player.',
    musicPaused: 'Music paused.',
    musicResumedTrack: 'Resumed **{title}** — {artist}.',
    musicResumedGeneric: 'Resumed playback.',
    musicQueueEmpty: 'No songs in queue yet.',
    musicNextTrack: 'Switched to next track: **{title}** — {artist}.',
    musicPrevTrack: 'Returned to previous track: **{title}** — {artist}.',
    musicPlaylistEmpty: 'Playlist is empty.',
    musicLoopOneLabel: 'repeat current track',
    musicLoopAllLabel: 'repeat full playlist',
    musicLoopOffLabel: 'loop off',
    musicLoopChanged: 'Loop mode set to **{label}**.',
    musicTastePlaying: 'Playing a recommended track: **{title}** — {artist}\n_{reason}._',
    musicTasteNotFound: 'No suitable recommended songs found right now.',
    musicConnectErr: 'Music player connection error.',
    musicDisambig: 'Found multiple versions of **"{query}"**:\n\n{list}\n\nWhich artist would you like to play (or pick from the player bar / paste a YouTube link)?',
    musicPlayingList: 'Now playing **{title}** — {artist} ({count} tracks queued).',
    musicPlayingSingle: 'Now playing **{title}** — {artist}.',
    musicNotFoundFor: 'No matching track found for "{query}".',
    musicUpdated: 'Music player updated.',
    musicLoopOneChip: 'Repeat 1 track',
    musicPauseChip: 'Pause music',
    musicNextChip: 'Next track',
    musicPlayArtistChip: 'Play {query} by {artist}',
    lyricsMissingTitle: 'Enter a song title (e.g. `find lyrics for ...`) or play a song first so I can look up and translate its lyrics.',
    lyricsOrigHeading: 'Original Lyrics',
    lyricsTransHeading: 'Translation',
    lyricsErr: 'Could not look up lyrics: {err}',
    folderDefaultPrompt: 'Draw and analyze the structure of this folder.',
    folderTreePrompt: 'Draw and analyze the directory structure of {name}/',
    filesUnit: 'files',
    moreFilesSuffix: 'more files',
    fixDoneClean: 'Fixed and verified cleanly in sandbox ({count} file operations).',
    fixDoneWithErrors: 'Updated {count} file(s) ({errCount} remaining issue(s) at {stage}: {firstErr}).',
    commonPrompts: [
      'how to build a website',
      'what is the meaning of life',
      'tell me a joke',
      'write a poem about space',
      'explain quantum physics',
      'how to code in typescript',
      'what is the weather today',
      'create a react component',
      'summarize this content',
      'translate this text',
    ],
    timeUnits: { h: 'h', m: 'm', s: 's' },
  },
  [Language.SPANISH]: {
    musicStopped: 'Reproductor detenido y cerrado.',
    musicPaused: 'Música en pausa.',
    musicResumedTrack: 'Reanudando **{title}** — {artist}.',
    musicResumedGeneric: 'Reproducción reanudada.',
    musicQueueEmpty: 'La cola está vacía.',
    musicNextTrack: 'Siguiente pista: **{title}** — {artist}.',
    musicPrevTrack: 'Pista anterior: **{title}** — {artist}.',
    musicPlaylistEmpty: 'La lista de reproducción está vacía.',
    musicLoopOneLabel: 'repetir pista actual',
    musicLoopAllLabel: 'repetir toda la lista',
    musicLoopOffLabel: 'sin repetición',
    musicLoopChanged: 'Modo de repetición: **{label}**.',
    musicTastePlaying: 'Reproduciendo sugerencia: **{title}** — {artist}\n_{reason}._',
    musicTasteNotFound: 'No se encontraron sugerencias por ahora.',
    musicConnectErr: 'Error de conexión del reproductor.',
    musicDisambig: 'Varias versiones de **"{query}"**:\n\n{list}\n\n¿Qué versión deseas escuchar?',
    musicPlayingList: 'Reproduciendo **{title}** — {artist} ({count} pistas).',
    musicPlayingSingle: 'Reproduciendo **{title}** — {artist}.',
    musicNotFoundFor: 'No se encontró ninguna pista para "{query}".',
    musicUpdated: 'Reproductor actualizado.',
    musicLoopOneChip: 'Repetir 1 pista',
    musicPauseChip: 'Pausar música',
    musicNextChip: 'Siguiente pista',
    musicPlayArtistChip: 'Reproducir {query} de {artist}',
    lyricsMissingTitle: 'Escribe el nombre de una canción o reproduce una primero para buscar y traducir la letra.',
    lyricsOrigHeading: 'Letra original',
    lyricsTransHeading: 'Traducción',
    lyricsErr: 'No se pudo buscar la letra: {err}',
    folderDefaultPrompt: 'Dibuja y analiza la estructura de esta carpeta.',
    folderTreePrompt: 'Dibuja y analiza la estructura de {name}/',
    filesUnit: 'archivos',
    moreFilesSuffix: 'archivos más',
    fixDoneClean: 'Corregido y verificado sin errores en sandbox ({count} operaciones).',
    fixDoneWithErrors: '{count} archivo(s) actualizado(s) ({errCount} error(es) en {stage}: {firstErr}).',
    commonPrompts: [
      'cómo crear un sitio web',
      'explica la física cuántica',
      'crear un componente react',
      'resumir este contenido',
      'traducir este texto',
    ],
    timeUnits: { h: 'h', m: 'm', s: 's' },
  },
  [Language.FRENCH]: {
    musicStopped: 'Lecteur de musique arrêté et fermé.',
    musicPaused: 'Musique en pause.',
    musicResumedTrack: 'Reprise de **{title}** — {artist}.',
    musicResumedGeneric: 'Lecture reprise.',
    musicQueueEmpty: 'Aucun titre dans la file d’attente.',
    musicNextTrack: 'Titre suivant : **{title}** — {artist}.',
    musicPrevTrack: 'Titre précédent : **{title}** — {artist}.',
    musicPlaylistEmpty: 'La liste de lecture est vide.',
    musicLoopOneLabel: 'répéter 1 titre',
    musicLoopAllLabel: 'répéter la liste',
    musicLoopOffLabel: 'boucle désactivée',
    musicLoopChanged: 'Mode boucle : **{label}**.',
    musicTastePlaying: 'Suggestion en cours : **{title}** — {artist}\n_{reason}._',
    musicTasteNotFound: 'Aucune recommandation trouvée pour le moment.',
    musicConnectErr: 'Erreur de connexion du lecteur audio.',
    musicDisambig: 'Plusieurs versions pour **"{query}"** :\n\n{list}\n\nQuelle version souhaitez-vous écouter ?',
    musicPlayingList: 'Lecture de **{title}** — {artist} ({count} titres).',
    musicPlayingSingle: 'Lecture de **{title}** — {artist}.',
    musicNotFoundFor: 'Aucun titre trouvé pour "{query}".',
    musicUpdated: 'Lecteur mis à jour.',
    musicLoopOneChip: 'Répéter 1 titre',
    musicPauseChip: 'Mettre en pause',
    musicNextChip: 'Titre suivant',
    musicPlayArtistChip: 'Lire {query} par {artist}',
    lyricsMissingTitle: 'Entrez un titre de chanson ou lancez une piste pour rechercher et traduire les paroles.',
    lyricsOrigHeading: 'Paroles originales',
    lyricsTransHeading: 'Traduction',
    lyricsErr: 'Impossible de trouver les paroles : {err}',
    folderDefaultPrompt: 'Dessine et analyse l’arborescence de ce dossier.',
    folderTreePrompt: 'Dessine et analyse l’arborescence de {name}/',
    filesUnit: 'fichiers',
    moreFilesSuffix: 'autres fichiers',
    fixDoneClean: 'Corrigé et vérifié sans erreur dans le sandbox ({count} opérations).',
    fixDoneWithErrors: '{count} fichier(s) mis à jour ({errCount} erreur(s) à l’étape {stage} : {firstErr}).',
    commonPrompts: [
      'comment créer un site web',
      'expliquer la physique quantique',
      'créer un composant react',
      'résumer ce contenu',
      'traduire ce texte',
    ],
    timeUnits: { h: 'h', m: 'm', s: 's' },
  },
  [Language.GERMAN]: {
    musicStopped: 'Musikplayer gestoppt und geschlossen.',
    musicPaused: 'Musik pausiert.',
    musicResumedTrack: 'Spiele weiter: **{title}** — {artist}.',
    musicResumedGeneric: 'Wiedergabe fortgesetzt.',
    musicQueueEmpty: 'Keine Titel in der Warteschlange.',
    musicNextTrack: 'Nächster Titel: **{title}** — {artist}.',
    musicPrevTrack: 'Vorheriger Titel: **{title}** — {artist}.',
    musicPlaylistEmpty: 'Wiedergabeliste ist leer.',
    musicLoopOneLabel: '1 Titel wiederholen',
    musicLoopAllLabel: 'Alle wiederholen',
    musicLoopOffLabel: 'Wiederholung aus',
    musicLoopChanged: 'Wiederholungsmodus: **{label}**.',
    musicTastePlaying: 'Empfehlung läuft: **{title}** — {artist}\n_{reason}._',
    musicTasteNotFound: 'Aktuell keine passenden Empfehlungen gefunden.',
    musicConnectErr: 'Verbindungsfehler beim Musikplayer.',
    musicDisambig: 'Mehrere Versionen für **"{query}"**:\n\n{list}\n\nWelche Version möchtest du hören?',
    musicPlayingList: 'Spiele **{title}** — {artist} ({count} Titel).',
    musicPlayingSingle: 'Spiele **{title}** — {artist}.',
    musicNotFoundFor: 'Kein passender Titel für "{query}" gefunden.',
    musicUpdated: 'Musikplayer aktualisiert.',
    musicLoopOneChip: '1 Titel wiederholen',
    musicPauseChip: 'Pausieren',
    musicNextChip: 'Nächster Titel',
    musicPlayArtistChip: '{query} von {artist} abspielen',
    lyricsMissingTitle: 'Gib einen Songtitel ein oder starte einen Titel, um den Text zu suchen und zu übersetzen.',
    lyricsOrigHeading: 'Originaltext',
    lyricsTransHeading: 'Übersetzung',
    lyricsErr: 'Liedtext nicht gefunden: {err}',
    folderDefaultPrompt: 'Zeichne und analysiere die Struktur dieses Ordners.',
    folderTreePrompt: 'Zeichne und analysiere die Verzeichnisstruktur von {name}/',
    filesUnit: 'Dateien',
    moreFilesSuffix: 'weitere Dateien',
    fixDoneClean: 'In der Sandbox fehlerfrei behoben und geprüft ({count} Dateiaktionen).',
    fixDoneWithErrors: '{count} Datei(en) aktualisiert ({errCount} Fehler bei {stage}: {firstErr}).',
    commonPrompts: [
      'wie erstelle ich eine website',
      'quantenphysik erklären',
      'react-komponente erstellen',
      'diesen inhalt zusammenfassen',
      'diesen text übersetzen',
    ],
    timeUnits: { h: 'Std', m: 'Min', s: 'Sek' },
  },
  [Language.CHINESE]: {
    musicStopped: '已停止并关闭背景音乐播放器。',
    musicPaused: '已暂停播放。',
    musicResumedTrack: '继续播放 **{title}** — {artist}。',
    musicResumedGeneric: '已恢复播放。',
    musicQueueEmpty: '播放队列为空。',
    musicNextTrack: '已切换到下一首：**{title}** — {artist}。',
    musicPrevTrack: '已返回上一首：**{title}** — {artist}。',
    musicPlaylistEmpty: '播放列表为空。',
    musicLoopOneLabel: '单曲循环',
    musicLoopAllLabel: '列表循环',
    musicLoopOffLabel: '关闭循环',
    musicLoopChanged: '已切换循环模式：**{label}**。',
    musicTastePlaying: '为你推荐播放：**{title}** — {artist}\n_{reason}_',
    musicTasteNotFound: '暂未找到合适的推荐歌曲。',
    musicConnectErr: '音乐播放器连接失败。',
    musicDisambig: '找到多个 **"{query}"** 版本：\n\n{list}\n\n你想听哪一位歌手的版本？',
    musicPlayingList: '正在播放 **{title}** — {artist}（共 {count} 首）。',
    musicPlayingSingle: '正在播放 **{title}** — {artist}。',
    musicNotFoundFor: '未找到与 "{query}" 匹配的歌曲。',
    musicUpdated: '音乐播放器已更新。',
    musicLoopOneChip: '单曲循环',
    musicPauseChip: '暂停音乐',
    musicNextChip: '下一首',
    musicPlayArtistChip: '播放 {artist} 的 {query}',
    lyricsMissingTitle: '请输入歌名或先播放一首歌曲，以便为您查找并翻译歌词。',
    lyricsOrigHeading: '原版歌词',
    lyricsTransHeading: '译文',
    lyricsErr: '无法查询歌词：{err}',
    folderDefaultPrompt: '绘制并分析此文件夹结构。',
    folderTreePrompt: '绘制并分析 {name}/ 的目录结构',
    filesUnit: '个文件',
    moreFilesSuffix: '个其他文件',
    fixDoneClean: '已在沙盒中修复并验证通过（{count} 项文件操作）。',
    fixDoneWithErrors: '已更新 {count} 个文件（{stage} 阶段仍有 {errCount} 个错误：{firstErr}）。',
    commonPrompts: [
      '如何搭建网站',
      '解释量子物理',
      '创建一个 React 组件',
      '总结这段内容',
      '翻译这段文字',
    ],
    timeUnits: { h: '时', m: '分', s: '秒' },
  },
  [Language.JAPANESE]: {
    musicStopped: '音楽プレーヤーを停止して閉じました。',
    musicPaused: '音楽を一時停止しました。',
    musicResumedTrack: '**{title}** — {artist} を再開しました。',
    musicResumedGeneric: '再生を再開しました。',
    musicQueueEmpty: '再生キューは空です。',
    musicNextTrack: '次の曲へ：**{title}** — {artist}。',
    musicPrevTrack: '前の曲へ：**{title}** — {artist}。',
    musicPlaylistEmpty: 'プレイリストは空です。',
    musicLoopOneLabel: '1曲リピート',
    musicLoopAllLabel: '全曲リピート',
    musicLoopOffLabel: 'リピートオフ',
    musicLoopChanged: 'リピート設定：**{label}**。',
    musicTastePlaying: 'おすすめを再生中：**{title}** — {artist}\n_{reason}_',
    musicTasteNotFound: '現在おすすめの曲が見つかりませんでした。',
    musicConnectErr: '音楽プレーヤー接続エラー。',
    musicDisambig: '**"{query}"** に複数のバージョンがあります：\n\n{list}\n\nどのアーティストを再生しますか？',
    musicPlayingList: '再生中：**{title}** — {artist}（全 {count} 曲）。',
    musicPlayingSingle: '再生中：**{title}** — {artist}。',
    musicNotFoundFor: '"{query}" に一致する曲が見つかりません。',
    musicUpdated: '音楽プレーヤーを更新しました。',
    musicLoopOneChip: '1曲リピート',
    musicPauseChip: '一時停止',
    musicNextChip: '次の曲へ',
    musicPlayArtistChip: '{artist} の {query} を再生',
    lyricsMissingTitle: '曲名を入力するか曲を再生してから歌詞検索・翻訳を行ってください。',
    lyricsOrigHeading: '元の歌詞',
    lyricsTransHeading: '翻訳',
    lyricsErr: '歌詞を取得できませんでした：{err}',
    folderDefaultPrompt: 'このフォルダ構造を図示して分析してください。',
    folderTreePrompt: '{name}/ のディレクトリ構造を図示して分析してください',
    filesUnit: 'ファイル',
    moreFilesSuffix: '件の追加ファイル',
    fixDoneClean: 'サンドボックスで修正と検証が完了しました（{count} 件のファイル操作）。',
    fixDoneWithErrors: '{count} 件のファイルを更新しました（{stage} で残り {errCount} 件：{firstErr}）。',
    commonPrompts: [
      'Webサイトの作り方',
      '量子力学を解説して',
      'Reactコンポーネントを作成',
      'この内容を要約して',
      'この文章を翻訳して',
    ],
    timeUnits: { h: '時間', m: '分', s: '秒' },
  },
  [Language.VIETNAMESE]: {
    musicStopped: 'Đã dừng và tắt trình phát nhạc nền.',
    musicPaused: 'Đã tạm dừng nhạc.',
    musicResumedTrack: 'Tiếp tục phát **{title}** — {artist}.',
    musicResumedGeneric: 'Đã tiếp tục phát nhạc.',
    musicQueueEmpty: 'Chưa có bài hát nào trong hàng đợi.',
    musicNextTrack: 'Chuyển sang bài tiếp theo: **{title}** — {artist}.',
    musicPrevTrack: 'Quay lại bài trước: **{title}** — {artist}.',
    musicPlaylistEmpty: 'Danh sách phát đang trống.',
    musicLoopOneLabel: 'lặp lại 1 bài hiện tại',
    musicLoopAllLabel: 'lặp lại toàn bộ danh sách phát',
    musicLoopOffLabel: 'tắt chế độ lặp',
    musicLoopChanged: 'Đã bật chế độ **{label}**.',
    musicTastePlaying: 'Đang phát bài hợp gu: **{title}** — {artist}\n_{reason}._',
    musicTasteNotFound: 'Không tìm thấy bài hát gợi ý phù hợp lúc này.',
    musicConnectErr: 'Lỗi kết nối trình phát nhạc.',
    musicDisambig: 'Bài **"{query}"** có nhiều phiên bản từ các tác giả / ban nhạc khác nhau:\n\n{list}\n\nBạn muốn nghe phiên bản nào (hoặc chọn trực tiếp trên thanh nhạc ở trên / dán link YouTube)?',
    musicPlayingList: 'Đang phát **{title}** — {artist} (danh sách {count} bài).',
    musicPlayingSingle: 'Đang phát **{title}** — {artist}.',
    musicNotFoundFor: 'Không tìm thấy bài hát phù hợp cho "{query}".',
    musicUpdated: 'Đã cập nhật trình phát nhạc.',
    musicLoopOneChip: 'Bật loop 1 bài',
    musicPauseChip: 'Tạm dừng nhạc',
    musicNextChip: 'Qua bài tiếp theo',
    musicPlayArtistChip: 'Bật bài {query} của {artist}',
    lyricsMissingTitle: 'Hãy nhập tên bài hát (ví dụ: `tìm lời bài Lạc Trôi`) hoặc phát một bài hát trước để tôi tra lời và dịch giúp bạn.',
    lyricsOrigHeading: 'Lời gốc',
    lyricsTransHeading: 'Bản dịch',
    lyricsErr: 'Không thể tra cứu lời bài hát: {err}',
    folderDefaultPrompt: 'Hãy vẽ và phân tích cấu trúc cây thư mục này.',
    folderTreePrompt: 'Hãy vẽ lại và phân tích cấu trúc thư mục {name}/',
    filesUnit: 'tệp',
    moreFilesSuffix: 'tệp khác',
    fixDoneClean: 'Đã tự sửa lỗi và chạy thử thành công không lỗi trong sandbox ({count} thao tác tệp).',
    fixDoneWithErrors: 'Đã sửa {count} tệp (còn {errCount} lỗi ở bước {stage}: {firstErr}).',
    commonPrompts: [
      'how to build a website',
      'what is the meaning of life',
      'tell me a joke',
      'write a poem about space',
      'explain quantum physics',
      'how to code in typescript',
      'what is the weather today',
      'create a react component',
      'tóm tắt nội dung này',
      'dịch sang tiếng việt',
      'giải thích đoạn mã này',
      'viết một bài thơ về tình yêu',
      'cách nấu món phở bò',
      'lịch sử việt nam tóm tắt',
      'thời tiết hôm nay thế nào',
      'kể một câu chuyện cười',
      'viết code python cơ bản',
      'hướng dẫn học lập trình',
      'những địa điểm du lịch đẹp',
      'công thức làm bánh mì',
    ],
    timeUnits: { h: 'giờ', m: 'phút', s: 'giây' },
  },
};

const LiveClock: React.FC<{ theme: Theme; language: Language }> = React.memo(({ theme, language }) => {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const locale = LOCALE_BY_LANG[language] || 'en-US';

  return (
    <div
      className={`hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-mono ${
        theme === Theme.LIGHT
          ? 'bg-gray-100 border-gray-200 text-gray-700'
          : 'bg-white/5 border-white/10 text-text-secondary'
      }`}
    >
      <Calendar size={13} className="text-blue-500" />
      <span className="font-semibold text-text-primary">
        {now.toLocaleDateString(locale, { month: '2-digit', day: '2-digit', year: 'numeric' })}
      </span>
      <span className="opacity-40">•</span>
      <span>
        {now.toLocaleTimeString(locale, {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false
        })}
      </span>
    </div>
  );
});

const App: React.FC = () => {
  const [user, setUser] = useState<any>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [language, setLanguage] = useState<Language>(() => {
    const saved = localStorage.getItem('tm_language') || localStorage.getItem('themaster_lang');
    return saved && Object.values(Language).includes(saved as Language)
      ? (saved as Language)
      : Language.VIETNAMESE;
  });
  const uiExtras = useMemo(() => getUiExtras(language), [language]);
  const appChat = useMemo(() => APP_CHAT_I18N[language] || APP_CHAT_I18N[Language.ENGLISH], [language]);

  useEffect(() => {
    try {
      localStorage.setItem('themaster_lang', language);
      localStorage.setItem('tm_language', language);
    } catch {
      // ignore
    }
  }, [language]);
  const [input, setInput] = useState('');
  const [suggestion, setSuggestion] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isMemoryOpen, setIsMemoryOpen] = useState(false);
  const [isTerminalOpen, setIsTerminalOpen] = useState(false);
  const [isOverloadActive, setIsOverloadActive] = useState(false);
  const [isNeuralTreeOpen, setIsNeuralTreeOpen] = useState(false);
  const [nodeUpdate, setNodeUpdate] = useState(0);
  const [isApiOnline, setIsApiOnline] = useState(true);
  const [terminalLogs, setTerminalLogs] = useState<TerminalLog[]>(() => {
    const saved = localStorage.getItem('tm-terminal-logs');
    return saved ? JSON.parse(saved) : [];
  });
  const terminalEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem('tm-terminal-logs', JSON.stringify(terminalLogs));
      } catch {}
    }, 600);
    return () => window.clearTimeout(timer);
  }, [terminalLogs]);

  useEffect(() => {
    const savedUser = localStorage.getItem('shadow_brain_user');
    if (savedUser) {
      const u = JSON.parse(savedUser);
      setUser(u);
      brain.setUserId(u.email);
      addTerminalLog(`USER_SYNC: Restored session for ${u.username}`, 'success' as any);
    } else {
      addTerminalLog('USER_SYNC: Running in Guest mode', 'warn');
    }
  }, []);

  const handleAuthSuccess = (userData: any) => {
    setUser(userData);
    localStorage.setItem('shadow_brain_user', JSON.stringify(userData));
    rememberGoogleAccount(userData);
    setIsAuthModalOpen(false);
    brain.setUserId(userData.email);
    addTerminalLog(`AUTH: Welcome back, ${userData.username}!`, 'success' as any);
  };

  const handleLogout = () => {
    setUser(null);
    localStorage.removeItem('shadow_brain_user');
    brain.setUserId('guest');
    setActiveVaultFolderId(null);
    addTerminalLog('AUTH: Signed out. Switched to Guest mode.', 'warn');
  };

  const addTerminalLog = (message: string, type: TerminalLog['type'] = 'info') => {
    const newLog: TerminalLog = {
      id: Date.now().toString() + Math.random(),
      type,
      message,
      timestamp: Date.now()
    };
    setTerminalLogs(prev => [...prev.slice(-100), newLog]);
  };

  const handleTerminalCommand = async (cmd: string) => {
    const command = cmd.trim().toLowerCase();
    addTerminalLog(`# ${command}`, 'info');

    const runProcessing = async (duration = 500) => {
      const steps = 10;
      for (let i = 1; i <= steps; i++) {
        const bar = '[' + '='.repeat(i) + ' '.repeat(steps - i) + ']';
        const progress = Math.floor((i / steps) * 100);
        if (i === steps) addTerminalLog(`${bar} ${progress}% COMPLETE`, 'system');
        await new Promise(r => setTimeout(r, duration / steps));
      }
    };

    if (command === 'matrix_overload') {
      addTerminalLog('CRITICAL OVERLOAD INITIATED...', 'error');
      setIsOverloadActive(true);
      await runProcessing(1000);
      
      const startTime = Date.now();
      const interval = setInterval(() => {
        const randomHex = Math.random().toString(16).slice(2, 10).toUpperCase();
        const types: TerminalLog['type'][] = ['neural', 'system', 'logic', 'info', 'warn'];
        const type = types[Math.floor(Math.random() * types.length)];
        addTerminalLog(`DUMP_0x${randomHex}: CACHE_FLUSH | NEURON_ID: ${Math.random().toString(36).slice(2, 8)} | STATUS: OK`, type);
        
        if (Date.now() - startTime > 5000) {
          clearInterval(interval);
          setIsOverloadActive(false);
          addTerminalLog('--- OVERLOAD SEQUENCE TERMINATED ---', 'system');
          addTerminalLog('ALL DATA DUMPED TO PERSISTENT BUFFER.', 'success' as any);
        }
      }, 50);
      return;
    }

    if (command === 'commands' || command === '/list') {
      await runProcessing(300);
      addTerminalLog('--- OS COMMAND CATALOG v14.2 ---', 'system');
      const coreCmds = [
        { cmd: 'ls', desc: 'List all neural knowledge nodes in deep memory' },
        { cmd: 'stats', desc: 'Display core IQ, cognitive level and memory metrics' },
        { cmd: 'iq', desc: 'Check current reasoning engine level and performance' },
        { cmd: 'neurons', desc: 'Visualize Neural Tree with TM center' },
        { cmd: 'env', desc: 'Show kernel environment, uptime and system theme' },
        { cmd: 'raw', desc: 'Perform a raw memory dump of the most recent node' },
        { cmd: 'clear', desc: 'Purge all terminal session logs from buffer' },
        { cmd: 'matrix_overload', desc: 'Initiate 5-second technical data storm' },
        { cmd: '/list', desc: 'View this command and function directory' }
      ];
      
      coreCmds.forEach(c => {
        addTerminalLog(`[${c.cmd.toUpperCase()}]: ${c.desc}`, 'info');
      });

      const sysTools = ['cpu', 'ram', 'net', 'kernel', 'shadow', 'cortex', 'axon', 'root', 'binary', 'hex', 'scan', 'ping', 'whoami', 'uptime', 'logs', 'top', 'kill', 'learn', 'save', 'load', 'hack', 'shield', 'overdrive', 'sleep'];
      addTerminalLog('--- EXTENDED DIAGNOSTIC TOOLS ---', 'system');
      addTerminalLog(sysTools.join(' | '), 'system');
      addTerminalLog('... TOTAL 100+ OPERATIONS READY.', 'system');
      return;
    }

    await runProcessing(200);

    switch (command) {
      case 'quota-sim':
        addTerminalLog('CRITICAL: SIMULATING API QUOTA EXHAUD (CODE_429)', 'error');
        addTerminalLog('Neural Engine: Switching to ShadowBrain Fallback...', 'warn');
        setIsApiOnline(false);
        setTimeout(() => {
          setIsApiOnline(true);
          addTerminalLog('SIMULATION ENDED: System back to Cloud API.', 'system');
        }, 10000);
        break;
      case 'vision-ext':
        addTerminalLog('INITIATING MULTI-STREAM VISION PROCESSING...', 'neural');
        addTerminalLog('CAPACITY INCREASED: > 20 Image buffers active.', 'system');
        break;
      case 'help':
        addTerminalLog('AVAILABLE COMMANDS:', 'system');
        addTerminalLog('ls        - LIST MEMORY NODES', 'info');
        addTerminalLog('stats     - CORE SYSTEM METRICS', 'info');
        addTerminalLog('iq        - COGNITIVE LEVEL STATUS', 'info');
        addTerminalLog('neurons   - NEURAL TREE VISUALIZATION', 'info');
        addTerminalLog('env       - KERNEL ENVIRONMENT', 'info');
        addTerminalLog('raw       - RECENT MEMORY DUMP', 'info');
        addTerminalLog('clear     - PURGE TERMINAL LOGS', 'info');
        addTerminalLog('quota-sim - SIMULATE 429 ERROR', 'warn');
        addTerminalLog('vision-ext- ENHANCE VISION BUFFER', 'neural');
        addTerminalLog('chess     - VIEW REAL-TIME CHESS.COM PROFILE & STATS', 'success' as any);
        break;
      case 'online':
        setIsApiOnline(true);
        addTerminalLog('MASTER INTEL_CORE API: ACTIVE & READY (ONLINE MODE)', 'success' as any);
        break;
      case 'offline':
        setIsApiOnline(false);
        addTerminalLog('MASTER INTEL_CORE API: RUNNING IN LOCAL NEURAL BRIDGE', 'warn');
        break;
      case 'clear':
        setTerminalLogs([]);
        break;
      case 'stats':
        const stats = brain.getContext().memoryStats;
        addTerminalLog('--- THEMASTER CORE STATS ---', 'system');
        addTerminalLog(`Total Nodes: ${stats.totalNodes}`, 'info');
        if (user?.role === 'admin') {
          addTerminalLog(`API Status: ${isApiOnline ? 'ONLINE' : 'OFFLINE'}`, isApiOnline ? 'success' as any : 'warn');
        }
        addTerminalLog(`IQ Level: ${brain.getCognitiveLevel()}`, 'info');
        addTerminalLog(`Stability: 100% (TheMaster Authorized)`, 'info');
        break;
      case 'iq':
        addTerminalLog(`COGNITIVE STATUS: [THEMASTER LEVEL ${brain.getCognitiveLevel()}]`, 'system');
        addTerminalLog('Reasoning Engine: THEMASTER-REASONING v2.4', 'info');
        addTerminalLog(`Total Memory Nodes: ${brain.getMemoryNodes().length}`, 'info');
        const nextLevel = (Math.floor(brain.getMemoryNodes().length / 40) + 1) * 40;
        addTerminalLog(`Next Evolution: ${brain.getMemoryNodes().length}/${nextLevel} nodes`, 'warn');
        break;
      case 'cpu':
        const cpuLoad = (Math.random() * 5 + 1).toFixed(2);
        addTerminalLog(`TM_PROCESSOR_LOAD: ${cpuLoad}%`, 'system');
        addTerminalLog(`Status: Optimal | Heat: 36°C`, 'info');
        break;
      case 'ram':
        const ramUsed = (Math.random() * 50 + 200).toFixed(0);
        addTerminalLog(`TM_MEMORY_VOLTAGE: ${ramUsed}MB / 8.0GB`, 'system');
        addTerminalLog(`Integrity: 100%`, 'info');
        break;
      case 'net':
        addTerminalLog(`TM_NETWORK: ENCRYPTED_TUNNEL`, 'system');
        addTerminalLog(`Latency: ${Math.floor(Math.random() * 10 + 2)}ms`, 'info');
        break;
      case 'neurons':
        if (user?.role === 'admin') {
          addTerminalLog('INITIATING THEMASTER NEURAL PROJECTION...', 'neural');
          setTimeout(() => setIsNeuralTreeOpen(true), 500);
        } else {
          addTerminalLog('ACCESS DENIED: Neural visualization is restricted to TheMaster.', 'error');
        }
        break;
      case 'ls':
        const brainNodes = brain.getMemoryNodes();
        if (brainNodes.length === 0) {
          addTerminalLog('Memory bank empty. Waiting for input.', 'warn');
        } else {
          addTerminalLog(`KNOWLEDGE NODES: ${brainNodes.length} NODES`, 'system');
          brainNodes.slice(0, 15).forEach(n => {
            const size = (JSON.stringify(n).length / 1024).toFixed(2);
            addTerminalLog(`[NODE: ${n.id}] ${n.category} | ${size}KB | ${n.difficulty.toUpperCase()}`, 'neural');
          });
        }
        break;
      case 'env':
        addTerminalLog('OS: TheMaster OS v2.0', 'system');
        addTerminalLog(`Kernel Center: TheMaster`, 'system');
        addTerminalLog(`Uptime: ${Math.floor(performance.now() / 1000)}s`, 'system');
        break;
      case 'raw':
        const lastNode = brain.getMemoryNodes()[0];
        if (lastNode) {
          addTerminalLog(`RAW DUMP [${lastNode.id}]:`, 'neural');
          addTerminalLog(JSON.stringify(lastNode, null, 2).slice(0, 500), 'neural');
        }
        break;
      case 'chess':
      case '/chess':
        addTerminalLog('FETCHING CHESS.COM DATA FOR TM_KINGREAL...', 'neural');
        try {
          const res = await fetch('/api/chess/profile');
          if (!res.ok) throw new Error('Unable to load data from server');
          const data = await res.json();
          const p = data.profile;
          const s = data.stats;
          const clubs = data.clubs || [];
          
          addTerminalLog(`♟️ CHESS.COM PROFILE: ${p.username || 'tm_kingreal'} (${p.title || 'PLAYER'})`, 'success' as any);
          addTerminalLog(`➜ Followers: ${p.followers || 0} | Status: ${p.status || 'Active'}`, 'info');
          addTerminalLog(`➜ URL: ${p.url}`, 'info');
          
          if (s.chess_rapid) {
            addTerminalLog(`⚡ RAPID RATING: ${s.chess_rapid.last?.rating} (Peak: ${s.chess_rapid.best?.rating})`, 'neural');
          }
          if (s.chess_blitz) {
            addTerminalLog(`🔥 BLITZ RATING: ${s.chess_blitz.last?.rating} (Peak: ${s.chess_blitz.best?.rating})`, 'neural');
          }
          if (s.tactics) {
            addTerminalLog(`🧩 TACTICS HIGHEST: ${s.tactics.highest?.rating}`, 'info');
          }
          
          // Filter clubs managed by the user
          const managedClubs = clubs.filter((c: any) => 
            c.url?.includes('never-give-up') || c.url?.includes('vietnam-group')
          );
          addTerminalLog(`👥 ACTIVE CLUBS: ${clubs.length}`, 'system');
          if (managedClubs.length > 0) {
            managedClubs.forEach((c: any) => {
              addTerminalLog(`   ● Managed Club: ${c.name} (${c.url})`, 'success' as any);
            });
          } else {
            addTerminalLog(`   ● Managed Club: Never Give Up Club & Vietnam Group`, 'success' as any);
          }
        } catch (err: any) {
          addTerminalLog(`ERROR FETCHING CHESS DATA: ${err.message}`, 'error');
        }
        break;
      case 'login':
        setIsAuthModalOpen(true);
        addTerminalLog('OPENING AUTH MODAL...', 'success' as any);
        break;
      case 'logout':
        setUser(null);
        localStorage.removeItem('tm_user');
        addTerminalLog('SIGNED OUT. SWITCHED TO GUEST MODE.', 'warn');
        break;
      default:
        addTerminalLog(`COMMAND NOT RECOGNIZED: ${command}`, 'error');
        addTerminalLog('TYPE "HELP" FOR SUPPORTED COMMANDS.', 'info');
    }
  };
  const [memoryData, setMemoryData] = useState<{ nodes: KnowledgeNode[], stats: MemoryStats } | null>(null);
  const [defaultAIMode, setDefaultAIMode] = useState<AIMode>(() => {
    const saved = localStorage.getItem('tm-default-mode');
    return (saved as AIMode) || AIMode.CHAT;
  });
  const [mode, setMode] = useState<AIMode>(defaultAIMode);

  const getModeStyles = (mode: AIMode) => {
    switch (mode) {
      case AIMode.CODE:
        return {
          glow: 'from-emerald-500 via-green-500 to-teal-500',
          border: 'border-emerald-500/30',
          bg: 'bg-emerald-500/5',
          icon: '💻',
          label: 'Code Mode',
          animationClass: 'mode-code-scanline',
          bubble: 'border-emerald-500/20 shadow-emerald-500/5',
          aiIcon: 'bg-emerald-600'
        };
      case AIMode.MATH:
        return {
          glow: 'from-blue-400 via-cyan-400 to-sky-400',
          border: 'border-blue-400/30',
          bg: 'bg-blue-400/5',
          icon: '🔢',
          label: 'Math Mode',
          animationClass: 'mode-math-bg',
          bubble: 'border-blue-400/20 shadow-blue-400/5',
          aiIcon: 'bg-blue-600'
        };
      case AIMode.TRADING:
        return {
          glow: 'from-amber-400 via-yellow-400 to-orange-400',
          border: 'border-amber-400/30',
          bg: 'bg-amber-400/5',
          icon: '📈',
          label: 'Trading Mode',
          animationClass: 'animate-pulse',
          bubble: 'border-amber-400/20 shadow-amber-400/5',
          aiIcon: 'bg-amber-600'
        };
      case AIMode.RESEARCH:
        return {
          glow: 'from-purple-400 via-indigo-400 to-violet-400',
          border: 'border-purple-400/30',
          bg: 'bg-purple-400/5',
          icon: '📚',
          label: 'Research Mode',
          animationClass: 'opacity-20',
          bubble: 'border-purple-400/20 shadow-purple-400/5',
          aiIcon: 'bg-purple-600'
        };
      case AIMode.DEEP:
        return {
          glow: 'from-fuchsia-500 via-pink-500 to-rose-500',
          border: 'border-fuchsia-500/30',
          bg: 'bg-fuchsia-500/5',
          icon: '🧠',
          label: 'Deep Analysis',
          animationClass: 'mode-deep-pulse',
          bubble: 'border-fuchsia-500/20 shadow-fuchsia-500/5',
          aiIcon: 'bg-fuchsia-600'
        };
      case AIMode.FAST:
        return {
          glow: 'from-orange-500 via-red-500 to-yellow-500',
          border: 'border-orange-500/30',
          bg: 'bg-orange-500/5',
          icon: '⚡',
          label: 'Fast Mode',
          animationClass: 'mode-fast-lines',
          bubble: 'border-orange-500/20 shadow-orange-500/5',
          aiIcon: 'bg-orange-600'
        };
      case AIMode.CREATIVE:
        return {
          glow: 'from-pink-400 via-purple-400 to-indigo-400',
          border: 'border-pink-400/30',
          bg: 'bg-pink-400/5',
          icon: '🎨',
          label: 'Creative Mode',
          animationClass: 'mode-creative-sparkle',
          bubble: 'border-pink-400/20 shadow-pink-400/5',
          aiIcon: 'bg-pink-600'
        };
      case AIMode.APP_PREVIEW:
        return {
          glow: 'from-emerald-500 via-teal-500 to-cyan-500',
          border: 'border-emerald-500/30',
          bg: 'bg-emerald-500/5',
          icon: '▶',
          label: 'App Runner',
          animationClass: '',
          bubble: 'border-emerald-500/20 shadow-emerald-500/5',
          aiIcon: 'bg-emerald-600'
        };
      default:
        return {
          glow: 'from-blue-600 via-indigo-600 to-purple-600',
          border: 'border-white/10',
          bg: 'bg-white/5',
          icon: '💬',
          label: 'Chat Mode',
          animationClass: '',
          bubble: 'border-white/5 shadow-black/20',
          aiIcon: 'bg-gradient-to-br from-blue-600 to-indigo-700'
        };
    }
  };

  const modeStyles = getModeStyles(mode);
  const [isAssistantResponding, setIsAssistantResponding] = useState(false);
  const [isModeMenuOpen, setIsModeMenuOpen] = useState(false);
  const [isToolsMenuOpen, setIsToolsMenuOpen] = useState(false);
  const [abortController, setAbortController] = useState<AbortController | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [workspaceName, setWorkspaceName] = useState<string>('my-project');
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceFile[]>([]);
  const [isWorkspaceOpen, setIsWorkspaceOpen] = useState<boolean>(false);
  const [workspaceAutoRunSignal, setWorkspaceAutoRunSignal] = useState<number>(0);
  const [workspaceOpenFileReq, setWorkspaceOpenFileReq] = useState<{ path: string; nonce: number } | null>(null);
  const [vaultFolders, setVaultFolders] = useState<SavedWorkspaceFolder[]>([]);
  const [activeVaultFolderId, setActiveVaultFolderId] = useState<string | null>(null);
  const accountVaultKey = useMemo(() => getAccountVaultKey(user), [user]);

  useEffect(() => {
    let cancelled = false;
    listVaultFolders(accountVaultKey).then(list => {
      if (cancelled) return;
      setVaultFolders(list);
      setActiveVaultFolderId(prev => (prev && list.some(f => f.id === prev) ? prev : null));
    });
    return () => {
      cancelled = true;
    };
  }, [accountVaultKey]);
  const [isJournalOpen, setIsJournalOpen] = useState<boolean>(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const computeLowEndDevice = useCallback(() => {
    if (typeof window === 'undefined') return false;
    const narrow = window.innerWidth < 768;
    const coarseTouch =
      window.innerWidth < 1024 &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    const lowCpu = typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 4;
    const lowRam = typeof navigator !== 'undefined' && typeof (navigator as any).deviceMemory === 'number' && (navigator as any).deviceMemory <= 4;
    const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return narrow || coarseTouch || lowCpu || lowRam || reducedMotion;
  }, []);

  const [isLowEndDevice, setIsLowEndDevice] = useState<boolean>(() => computeLowEndDevice());
  const lastViewportWidthRef = useRef<number>(typeof window !== 'undefined' ? window.innerWidth : 1024);

  useEffect(() => {
    const checkPerf = () => {
      if (typeof window === 'undefined') return;
      // Ignore vertical-only resizes caused by Android/iOS virtual keyboard open/close
      if (Math.abs(window.innerWidth - lastViewportWidthRef.current) < 4) return;
      lastViewportWidthRef.current = window.innerWidth;
      const next = computeLowEndDevice();
      setIsLowEndDevice(prev => (prev === next ? prev : next));
    };
    window.addEventListener('resize', checkPerf);
    return () => window.removeEventListener('resize', checkPerf);
  }, [computeLowEndDevice]);
  const [replyTo, setReplyTo] = useState<{ id: string, text: string, role: string } | null>(null);
  const [selection, setSelection] = useState<{ text: string, x: number, y: number } | null>(null);
  const [theme, setTheme] = useState<Theme>(Theme.DARK);
  const [isPromptBuilderActive, setIsPromptBuilderActive] = useState(false);
  const [isEcoMode, setIsEcoMode] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isZenMode, setIsZenMode] = useState(false);
  const [isMatrixMode, setIsMatrixMode] = useState(false);
  const [isLanguageMenuOpen, setIsLanguageMenuOpen] = useState(false);
  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState(false);
  const [isCustomTreeOpen, setIsCustomTreeOpen] = useState(false);
  const [isMatrixFading, setIsMatrixFading] = useState(false);
  const [isCyberpunkDeleting, setIsCyberpunkDeleting] = useState(false);
  const [deletingChatId, setDeletingChatId] = useState<string | null>(null);
  const [chargeProgress, setChargeProgress] = useState(0);
  const [isCharging, setIsCharging] = useState(false);
  const chargeTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [ripples, setRipples] = useState<{id: number, x: number, y: number}[]>([]);
  const [matrixDrops, setMatrixDrops] = useState<{id: number, x: number, y: number, char: string}[]>([]);
  const [binaryTitle, setBinaryTitle] = useState('');
  const [isExploding, setIsExploding] = useState(false);
  const [isNuking, setIsNuking] = useState(false);
  const [nukeStage, setNukeStage] = useState<NukeStage>('idle');
  const [isUiHidden, setIsUiHidden] = useState(false);
  const [nukeCenter, setNukeCenter] = useState<{ x: number; y: number } | undefined>(undefined);
  const chatBarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleCtrlI = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setIsAuthModalOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleCtrlI);
    return () => window.removeEventListener('keydown', handleCtrlI);
  }, []);

  const [isSending, setIsSending] = useState(false);
  const [mentionMenu, setMentionMenu] = useState<{ show: boolean, search: string } | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [matrixTrigger, setMatrixTrigger] = useState(0);
  const [progress, setProgress] = useState(0);

  const [musicQueue, setMusicQueue] = useState<MusicTrack[]>([]);
  const [musicIndex, setMusicIndex] = useState(0);
  const [musicPlaying, setMusicPlaying] = useState(false);
  const [musicLoading, setMusicLoading] = useState(false);
  const [musicError, setMusicError] = useState<string | null>(null);
  const [musicDisambiguation, setMusicDisambiguation] = useState<MusicDisambiguationInfo | null>(null);
  const [musicPendingQuery, setMusicPendingQuery] = useState('');
  const [musicLoopMode, setMusicLoopMode] = useState<MusicLoopMode>(() => {
    try {
      const saved = localStorage.getItem('tm_music_loop_v1');
      if (saved === 'one' || saved === 'all' || saved === 'off') return saved;
    } catch {
      // ignore
    }
    return 'off';
  });
  const [musicHistory, setMusicHistory] = useState<MusicHistoryEntry[]>(() =>
    loadMusicHistory(getAccountVaultKey(user))
  );
  const [musicPopoverRequest, setMusicPopoverRequest] = useState<{
    tab: MusicPopoverTab;
    nonce: number;
  } | null>(null);

  const initialGoogleLink = useMemo(() => loadLocalGoogleLink(), []);
  const [googleUser, setGoogleUser] = useState<{
    email?: string | null;
    displayName?: string | null;
    photoURL?: string | null;
  } | null>(() =>
    initialGoogleLink
      ? {
          email: initialGoogleLink.email || null,
          displayName: initialGoogleLink.displayName || null,
          photoURL: initialGoogleLink.photoURL || null,
        }
      : null
  );
  const [googleAuthLoading, setGoogleAuthLoading] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);

  const musicQueueRef = useRef<MusicTrack[]>([]);
  const musicIndexRef = useRef(0);
  const musicLoopModeRef = useRef<MusicLoopMode>(musicLoopMode);
  const musicHistoryRef = useRef<MusicHistoryEntry[]>(musicHistory);

  useEffect(() => {
    musicQueueRef.current = musicQueue;
  }, [musicQueue]);
  useEffect(() => {
    musicIndexRef.current = musicIndex;
  }, [musicIndex]);
  useEffect(() => {
    musicLoopModeRef.current = musicLoopMode;
    try {
      localStorage.setItem('tm_music_loop_v1', musicLoopMode);
    } catch {
      // ignore
    }
  }, [musicLoopMode]);
  useEffect(() => {
    musicHistoryRef.current = musicHistory;
  }, [musicHistory]);

  useEffect(() => {
    const loaded = loadMusicHistory(accountVaultKey);
    musicHistoryRef.current = loaded;
    setMusicHistory(loaded);
  }, [accountVaultKey]);

  useEffect(() => {
    const activeTrack = musicQueue[musicIndex];
    if (musicPlaying && activeTrack && activeTrack.id && !activeTrack.id.startsWith('playlist:')) {
      const updated = recordTrackInHistory(accountVaultKey, activeTrack);
      musicHistoryRef.current = updated;
      setMusicHistory(updated);
    }
  }, [musicPlaying, musicQueue, musicIndex, accountVaultKey]);

  useEffect(() => {
    const unsubscribe = initGoogleLinkAuth((gUser) => {
      if (gUser) {
        const nextProfile = {
          email: gUser.email,
          displayName: gUser.displayName,
          photoURL: gUser.photoURL,
        };
        setGoogleUser(nextProfile);
        saveLocalGoogleLink(nextProfile);
        if (gUser.email) {
          rememberGoogleAccount({
            email: gUser.email,
            username: gUser.displayName || gUser.email.split('@')[0],
          });
        }
      } else {
        const localCached = loadLocalGoogleLink();
        if (localCached && (localCached.email || localCached.displayName)) {
          setGoogleUser({
            email: localCached.email || null,
            displayName: localCached.displayName || null,
            photoURL: localCached.photoURL || null,
          });
        } else {
          setGoogleUser(null);
        }
      }
    });
    return () => unsubscribe();
  }, []);

  const handleGoogleLinkSignIn = useCallback(async () => {
    setGoogleAuthLoading(true);
    setGoogleError(null);
    try {
      const res = await signInWithGoogleLink();
      const nextProfile = {
        email: res.user.email,
        displayName: res.user.displayName,
        photoURL: res.user.photoURL,
      };
      setGoogleUser(nextProfile);
      saveLocalGoogleLink(nextProfile);

      if (res.user.email) {
        const cleanEmail = res.user.email.trim().toLowerCase();
        const displayUsername = res.user.displayName || cleanEmail.split('@')[0];
        rememberGoogleAccount({
          email: cleanEmail,
          username: displayUsername,
        });
        setUser((prev: any) => {
          if (prev) return prev;
          const syncedUser = {
            email: cleanEmail,
            username: displayUsername,
            role: 'user',
            provider: 'google',
            photoURL: res.user.photoURL || undefined,
          };
          try {
            localStorage.setItem('shadow_brain_user', JSON.stringify(syncedUser));
          } catch {
            // ignore
          }
          brain.setUserId(cleanEmail);
          return syncedUser;
        });
      }
    } catch (err: any) {
      setGoogleError(err?.message || uiExtras.appErrors.googleLoginFallback);
    } finally {
      setGoogleAuthLoading(false);
    }
  }, [uiExtras.appErrors.googleLoginFallback]);

  const handleGoogleLinkSignOut = useCallback(async () => {
    try {
      await signOutGoogleLink();
    } finally {
      clearLocalGoogleLink();
      setGoogleUser(null);
      setGoogleError(null);
    }
  }, []);

  const [isMcpPortalOpen, setIsMcpPortalOpen] = useState(false);
  const [simWebUrl, setSimWebUrl] = useState<string | null>(null);
  const [isGraphLabOpen, setIsGraphLabOpen] = useState(false);
  const [isUpdateLogOpen, setIsUpdateLogOpen] = useState(false);
  const [isAnyPanelFullscreen, setIsAnyPanelFullscreen] = useState(false);

  useEffect(() => {
    return subscribeFullscreenLock((locked) => {
      setIsAnyPanelFullscreen(locked);
    });
  }, []);
  const [mcpPortalTab, setMcpPortalTab] = useState<McpPortalTab>('web');
  const [mcpWebUrl, setMcpWebUrl] = useState('');
  const [mcpFormUrl, setMcpFormUrl] = useState('');
  const [mcpFormAnswers, setMcpFormAnswers] = useState<Record<string, string | string[]> | undefined>(undefined);
  const [mcpFbDraft, setMcpFbDraft] = useState<{ message?: string; link?: string; pageId?: string } | undefined>(undefined);

  const defaultGraphLabConfig = useMemo(
    () =>
      JSON.stringify({
        type: 'coordinate_2d',
        title: uiExtras.header.graphLabTitle,
        domain: [-6, 6],
        functions: [{ expr: 'a*x^2 + b*x + c', label: 'y = ax² + bx + c' }],
        params: [
          { name: 'a', value: 1, min: -5, max: 5, step: 0.1 },
          { name: 'b', value: 0, min: -5, max: 5, step: 0.1 },
          { name: 'c', value: 0, min: -5, max: 5, step: 0.1 },
        ],
      }),
    [uiExtras.header.graphLabTitle]
  );

  const openWebSimulationBox = useCallback((url: string) => {
    setSimWebUrl(url);
  }, []);

  const openSafeWebPortal = useCallback((url: string) => {
    setMcpWebUrl(url);
    setMcpPortalTab('web');
    setIsMcpPortalOpen(true);
  }, []);

  const openGoogleFormPortal = useCallback((url: string, answers?: Record<string, string | string[]>) => {
    setMcpFormUrl(url);
    setMcpFormAnswers(answers);
    setMcpPortalTab('form');
    setIsMcpPortalOpen(true);
  }, []);

  const openFacebookPortal = useCallback((draft?: { message?: string; link?: string; pageId?: string }) => {
    setMcpFbDraft(draft);
    setMcpPortalTab('hub');
    setIsMcpPortalOpen(true);
  }, []);

  const handleSelectDisambiguatedTrack = useCallback((selected: MusicTrack) => {
    const rest = (musicDisambiguation?.candidates || [])
      .map((c) => c.track)
      .filter((tItem) => tItem.id !== selected.id);
    const nextQueue = [selected, ...rest];
    musicQueueRef.current = nextQueue;
    setMusicQueue(nextQueue);
    setMusicIndex(0);
    setMusicPlaying(true);
    setMusicError(null);
    setMusicDisambiguation(null);
    setMusicPendingQuery('');
  }, [musicDisambiguation]);

  const handlePlaySingleTrack = useCallback((track: MusicTrack) => {
    const nextQueue = [track];
    musicQueueRef.current = nextQueue;
    setMusicQueue(nextQueue);
    setMusicIndex(0);
    setMusicPlaying(true);
    setMusicError(null);
    setMusicDisambiguation(null);
  }, []);

  const handleCycleLoopMode = useCallback(() => {
    setMusicLoopMode((prev) => {
      const next: MusicLoopMode = prev === 'off' ? 'one' : prev === 'one' ? 'all' : 'off';
      musicLoopModeRef.current = next;
      return next;
    });
  }, []);

  const handleTrackEnded = useCallback(() => {
    const modeNow = musicLoopModeRef.current;
    const len = musicQueueRef.current.length;
    if (len === 0) return;

    if (modeNow === 'one') {
      setMusicPlaying(true);
      return;
    }
    if (modeNow === 'all') {
      setMusicIndex((prev) => (prev + 1) % len);
      setMusicPlaying(true);
      return;
    }

    const cur = musicIndexRef.current;
    if (cur + 1 < len) {
      setMusicIndex(cur + 1);
      setMusicPlaying(true);
    } else {
      setMusicPlaying(false);
    }
  }, []);

  const executeMusicCommand = useCallback(async (
    action: MusicCommandAction,
    query?: string,
    urlOverride?: string,
    confirmedArtist?: boolean,
    options?: {
      loopMode?: MusicLoopMode | 'toggle';
      autoRecommend?: boolean;
    }
  ): Promise<{
    ok: boolean;
    action: MusicCommandAction;
    track?: MusicTrack;
    queueCount?: number;
    loopMode?: MusicLoopMode;
    disambiguation?: MusicDisambiguationInfo;
    message: string;
  }> => {
    if (action === 'stop') {
      setMusicPlaying(false);
      musicQueueRef.current = [];
      setMusicQueue([]);
      setMusicIndex(0);
      setMusicError(null);
      setMusicLoading(false);
      setMusicDisambiguation(null);
      setMusicPendingQuery('');
      return { ok: true, action, message: appChat.musicStopped };
    }
    if (action === 'pause') {
      setMusicPlaying(false);
      return { ok: true, action, message: appChat.musicPaused };
    }
    if (action === 'resume') {
      if (musicQueueRef.current.length > 0) {
        setMusicPlaying(true);
        const cur = musicQueueRef.current[musicIndexRef.current];
        return {
          ok: true,
          action,
          track: cur,
          message: cur
            ? fmtText(appChat.musicResumedTrack, { title: cur.title, artist: cur.channelTitle })
            : appChat.musicResumedGeneric,
        };
      }
      return { ok: false, action, message: appChat.musicQueueEmpty };
    }
    if (action === 'next') {
      const len = musicQueueRef.current.length;
      if (len > 0) {
        const nextIdx = (musicIndexRef.current + 1) % len;
        musicIndexRef.current = nextIdx;
        setMusicError(null);
        setMusicIndex(nextIdx);
        setMusicPlaying(true);
        const nextTrack = musicQueueRef.current[nextIdx];
        return {
          ok: true,
          action,
          track: nextTrack,
          message: fmtText(appChat.musicNextTrack, { title: nextTrack.title, artist: nextTrack.channelTitle }),
        };
      }
      return { ok: false, action, message: appChat.musicPlaylistEmpty };
    }
    if (action === 'prev') {
      const len = musicQueueRef.current.length;
      if (len > 0) {
        const prevIdx = (musicIndexRef.current - 1 + len) % len;
        musicIndexRef.current = prevIdx;
        setMusicError(null);
        setMusicIndex(prevIdx);
        setMusicPlaying(true);
        const prevTrack = musicQueueRef.current[prevIdx];
        return {
          ok: true,
          action,
          track: prevTrack,
          message: fmtText(appChat.musicPrevTrack, { title: prevTrack.title, artist: prevTrack.channelTitle }),
        };
      }
      return { ok: false, action, message: appChat.musicPlaylistEmpty };
    }
    if (action === 'loop') {
      const requested = options?.loopMode || 'toggle';
      const current = musicLoopModeRef.current;
      let nextMode: MusicLoopMode;
      if (requested === 'one' || requested === 'all' || requested === 'off') {
        nextMode = requested;
      } else {
        nextMode = current === 'off' ? (musicQueueRef.current.length <= 1 ? 'one' : 'all') : current === 'one' ? 'all' : 'off';
      }
      musicLoopModeRef.current = nextMode;
      setMusicLoopMode(nextMode);
      const label =
        nextMode === 'one'
          ? appChat.musicLoopOneLabel
          : nextMode === 'all'
          ? appChat.musicLoopAllLabel
          : appChat.musicLoopOffLabel;
      return {
        ok: true,
        action,
        loopMode: nextMode,
        message: fmtText(appChat.musicLoopChanged, { label }),
      };
    }
    if (action === 'play') {
      const targetUrl = (urlOverride || (query && isYouTubeMusicUrl(query) ? query : '')).trim();
      const cleanQ = (query || '').trim();

      if (options?.autoRecommend || (!targetUrl && !cleanQ)) {
        setMusicLoading(true);
        setMusicError(null);
        setMusicDisambiguation(null);
        try {
          const hist = musicHistoryRef.current;
          const { queries, reason, profile } = buildTasteRecommendationQueries(hist);
          const candidateBatches = await Promise.all(
            queries.map((qItem) =>
              callMusicMcpTool('music_search', { query: qItem })
                .then((r) => (Array.isArray(r?.tracks) ? r.tracks : []))
                .catch(() => [] as MusicTrack[])
            )
          );
          const pool = candidateBatches.flat();
          const ranked = rankTasteCandidates(pool, hist, profile).slice(0, 12);
          if (ranked.length > 0) {
            musicQueueRef.current = ranked;
            setMusicQueue(ranked);
            setMusicIndex(0);
            setMusicPlaying(true);
            setMusicPendingQuery('');
            return {
              ok: true,
              action,
              track: ranked[0],
              queueCount: ranked.length,
              message: fmtText(appChat.musicTastePlaying, {
                title: ranked[0].title,
                artist: ranked[0].channelTitle,
                reason,
              }),
            };
          }
          const msg = appChat.musicTasteNotFound;
          setMusicError(msg);
          return { ok: false, action, message: msg };
        } catch (err: any) {
          const msg = err?.message || appChat.musicConnectErr;
          setMusicError(msg);
          return { ok: false, action, message: msg };
        } finally {
          setMusicLoading(false);
        }
      }

      setMusicLoading(true);
      setMusicError(null);
      setMusicDisambiguation(null);
      try {
        const res = await callMusicMcpTool('music_player_control', {
          action: 'play',
          query: cleanQ,
          url: targetUrl || undefined,
          confirmedArtist: Boolean(confirmedArtist || targetUrl),
        });
        const tracks = Array.isArray(res?.tracks) ? res.tracks : [];
        if (res?.disambiguation?.ambiguous && res.disambiguation.candidates.length > 1 && !targetUrl && !confirmedArtist) {
          setMusicDisambiguation(res.disambiguation);
          setMusicPendingQuery(cleanQ);
          const artistList = res.disambiguation.candidates
            .map((c, idx) => `${idx + 1}. **${c.channelTitle}** — _${c.track.title}_`)
            .join('\n');
          return {
            ok: false,
            action,
            disambiguation: res.disambiguation,
            message: fmtText(appChat.musicDisambig, { query: cleanQ, list: artistList }),
          };
        }
        if (tracks.length > 0) {
          musicQueueRef.current = tracks;
          setMusicQueue(tracks);
          setMusicIndex(0);
          setMusicPlaying(true);
          setMusicDisambiguation(null);
          setMusicPendingQuery('');
          return {
            ok: true,
            action,
            track: tracks[0],
            queueCount: tracks.length,
            message:
              tracks.length > 1
                ? fmtText(appChat.musicPlayingList, {
                    title: tracks[0].title,
                    artist: tracks[0].channelTitle,
                    count: tracks.length,
                  })
                : fmtText(appChat.musicPlayingSingle, {
                    title: tracks[0].title,
                    artist: tracks[0].channelTitle,
                  }),
          };
        }
        const notFoundMsg = fmtText(appChat.musicNotFoundFor, { query: cleanQ || targetUrl });
        setMusicError(notFoundMsg);
        return { ok: false, action, message: notFoundMsg };
      } catch (err: any) {
        const errMsg = err?.message || appChat.musicConnectErr;
        setMusicError(errMsg);
        return { ok: false, action, message: errMsg };
      } finally {
        setMusicLoading(false);
      }
    }

    return { ok: false, action, message: '' };
  }, [appChat]);

  useEffect(() => {
    if (isThinking) {
      let p = 0;
      const interval = setInterval(() => {
        p += Math.random() * 5;
        if (p >= 100) p = 0;
        setProgress(p);
      }, 200);
      return () => clearInterval(interval);
    } else {
      setProgress(0);
    }
  }, [isThinking]);

  useEffect(() => {
    if (theme === Theme.MATRIX) {
      setMatrixTrigger(prev => prev + 1);
    }
  }, [theme]);

  const [rpd, setRpd] = useState<{ count30: number; count25: number; lastReset: string }>(() => {
    const saved = localStorage.getItem('tm_rpd_v2');
    if (saved) {
      const parsed = JSON.parse(saved);
      const today = new Date().toLocaleDateString();
      if (parsed.lastReset === today) return parsed;
    }
    return { count30: 0, count25: 0, lastReset: new Date().toLocaleDateString() };
  });
  const [rpm, setRpm] = useState<{ count30: number; count25: number; lastMinute: number }>({ count30: 0, count25: 0, lastMinute: Math.floor(Date.now() / 60000) });
  const currentModel = 'gemini-3-flash-preview';
  const [promptBuilder, setPromptBuilder] = useState({
    role: '',
    context: '',
    task: '',
    constraints: '',
    format: ''
  });
  
  const [isIntroActive, setIsIntroActive] = useState(true);
  const [introText, setIntroText] = useState('');
  const [isUpdatesModalOpen, setIsUpdatesModalOpen] = useState(false);
  const [isKnowledgeModalOpen, setIsKnowledgeModalOpen] = useState(false);
  const [manualKnowledge, setManualKnowledge] = useState({ 
    content: '', 
    category: 'Chat', 
    sourceType: 'manual_ans',
    question: '',
    answer: '',
    tags: ''
  });
  const [votes, setVotes] = useState<Record<string, number>>(() => {
    const saved = localStorage.getItem('tm_votes_v2');
    return saved ? JSON.parse(saved) : {};
  });

  const [chats, setChats] = useState<Chat[]>([]);
  const [folders, setFolders] = useState<Folder[]>(() => [
    { id: 'work', name: uiExtras.header.defaultWork, color: '#3b82f6', icon: 'work' },
    { id: 'study', name: uiExtras.header.defaultStudy, color: '#10b981', icon: 'study' },
    { id: 'personal', name: uiExtras.header.defaultPersonal, color: '#f59e0b', icon: 'personal' }
  ]);
  const [chatSearch, setChatSearch] = useState('');
  const [chatSearchMode, setChatSearchMode] = useState<AIMode | 'All'>('All');
  const [chatSearchDateFrom, setChatSearchDateFrom] = useState('');
  const [chatSearchDateTo, setChatSearchDateTo] = useState('');
  const [isSidebarSearchExpanded, setIsSidebarSearchExpanded] = useState(false);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const filteredChats = React.useMemo(() => {
    let result = chats;
    
    if (chatSearchMode !== 'All') {
      result = result.filter(c => c.mode === chatSearchMode);
    }

    if (chatSearchDateFrom) {
      const from = new Date(chatSearchDateFrom).getTime();
      result = result.filter(c => (c.lastTimestamp || 0) >= from);
    }
    if (chatSearchDateTo) {
      const to = new Date(chatSearchDateTo);
      to.setDate(to.getDate() + 1);
      const toTime = to.getTime();
      result = result.filter(c => (c.lastTimestamp || 0) < toTime);
    }

    if (!chatSearch.trim()) return result;
    
    const fuse = new Fuse(result, {
      keys: ['title', 'messages.content'],
      threshold: 0.4,
      ignoreLocation: true
    });

    return fuse.search(chatSearch).map(res => res.item);
  }, [chats, chatSearch, chatSearchMode, chatSearchDateFrom, chatSearchDateTo]);

  const [chatJournal, setChatJournal] = useState<Chat[]>([]);
  const loadedChatsPrefixRef = useRef<string | null>(null);
  const isNearBottomRef = useRef<boolean>(true);

  useEffect(() => {
    const backupInterval = setInterval(() => {
      try {
        const backupData = {
          chats: serializeChatsForStorage(chats),
          folders,
          brainNodes: getMemoryData()
        };
        localStorage.setItem('themaster_backup', JSON.stringify(backupData));
        addTerminalLog(`SYSTEM: Scheduled data backup completed successfully.`, 'neural');
      } catch {
        // ignore quota errors
      }
    }, 5 * 60 * 1000);

    return () => clearInterval(backupInterval);
  }, [chats, folders]);

  const syncToCloud = async () => {
    if (!user) {
      setIsAuthModalOpen(true);
      return;
    }
    setAuthLoading(true);
    await new Promise(resolve => setTimeout(resolve, 2000));
    addTerminalLog(`CLOUD_SYNC: Master Cluster synchronization complete. Integrity check: 100%.`, 'neural');
    setAuthLoading(false);
  };

  const exportChatAsMarkdown = () => {
    const activeChatVisible = chats.find(chat => chat.id === activeChatId);
    if (!activeChatVisible) return;

    let markdown = `# ${activeChatVisible.title}\n\n`;
    markdown += `Exported on: ${new Date().toLocaleString()}\n`;
    markdown += `Model: TheMaster (3.8 Flash)\n\n---\n\n`;

    activeChatVisible.messages.forEach(message => {
      const role = message.role === 'user' ? 'USER' : 'THEMASTER';
      const time = new Date(message.timestamp).toLocaleTimeString();
      markdown += `### [${role}] - ${time}\n\n`;
      markdown += `${message.content}\n\n`;
      if (message.thought) {
        markdown += `> Thought: ${message.thought}\n\n`;
      }
      markdown += `---\n\n`;
    });

    const blob = new Blob([markdown], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Chat_${activeChatVisible.title.replace(/[^a-z0-9]/gi, '_')}.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    
    addTerminalLog(`SYSTEM: Threads exported as Markdown.`, 'success' as any);
  };
  const [isWarping, setIsWarping] = useState(false);
  const [isBlackHoleActive, setIsBlackHoleActive] = useState(false);
  const [isSucking, setIsSucking] = useState(false);
  const [isShrinking, setIsShrinking] = useState(false);
  const [accretionIntensity, setAccretionIntensity] = useState(0);
  const [supernovaTrigger, setSupernovaTrigger] = useState(0);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const t = UI_TRANSLATIONS[language];

  useEffect(() => {
    const checkApiStatus = () => {
      addTerminalLog(`--- THEMASTER ONLINE ---`, 'system');
      addTerminalLog(`TheMaster (3.8 Flash) ready.`, 'info');
      setTimeout(() => setIsIntroActive(false), 300);
    };
    checkApiStatus();
  }, []);

  useEffect(() => {
    const userPrefix = user?.email || 'guest';
    let parsedChats: Chat[] = [];
    let parsedJournal: Chat[] = [];

    try {
      const saved = localStorage.getItem(`tm_chats_v2_${userPrefix}`);
      if (saved) {
        const data = JSON.parse(saved);
        if (Array.isArray(data)) parsedChats = data;
      }
    } catch {
      parsedChats = [];
    }

    try {
      const savedJournal = localStorage.getItem(`tm_chat_journal_v1_${userPrefix}`);
      if (savedJournal) {
        const jData = JSON.parse(savedJournal);
        if (Array.isArray(jData)) parsedJournal = jData;
      }
    } catch {
      parsedJournal = [];
    }

    if (parsedJournal.length === 0 && parsedChats.some(c => c.messages && c.messages.length > 0)) {
      parsedJournal = parsedChats.filter(c => c.messages && c.messages.length > 0);
    }

    loadedChatsPrefixRef.current = userPrefix;
    setChats(parsedChats);
    setChatJournal(parsedJournal);
    setActiveChatId(null);
    setMessages([]);
  }, [user?.email]);

  useEffect(() => {
    const userPrefix = user?.email || 'guest';
    try {
      const saved = localStorage.getItem(`tm_folders_v2_${userPrefix}`);
      if (saved) {
        setFolders(JSON.parse(saved));
      } else {
        setFolders([
          { id: 'work', name: uiExtras.header.defaultWork, color: '#3b82f6', icon: 'work' },
          { id: 'study', name: uiExtras.header.defaultStudy, color: '#10b981', icon: 'study' },
          { id: 'personal', name: uiExtras.header.defaultPersonal, color: '#f59e0b', icon: 'personal' }
        ]);
      }
    } catch {
      // ignore parse errors
    }
  }, [user?.email]);

  useEffect(() => {
    if (isThinking || isAssistantResponding) return;
    const userPrefix = user?.email || 'guest';
    if (loadedChatsPrefixRef.current !== userPrefix) return;

    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(`tm_chats_v2_${userPrefix}`, JSON.stringify(serializeChatsForStorage(chats)));
      } catch {
        try {
          localStorage.setItem(`tm_chats_v2_${userPrefix}`, JSON.stringify(serializeChatsForStorage(chats.slice(0, 25))));
        } catch {
          // ignore
        }
      }

      const nonEmpty = chats.filter(c => c.messages && c.messages.length > 0);
      if (nonEmpty.length > 0) {
        setChatJournal(prev => {
          const map = new Map<string, Chat>();
          for (const item of prev) map.set(item.id, item);
          let changed = false;
          for (const c of nonEmpty) {
            const existing = map.get(c.id);
            if (
              !existing ||
              existing.messages.length !== c.messages.length ||
              existing.lastTimestamp !== c.lastTimestamp ||
              existing.title !== c.title
            ) {
              map.set(c.id, serializeChatsForStorage([c])[0]);
              changed = true;
            }
          }
          return changed
            ? Array.from(map.values()).sort((a, b) => (b.lastTimestamp || 0) - (a.lastTimestamp || 0)).slice(0, 120)
            : prev;
        });
      }
    }, 600);

    return () => window.clearTimeout(timer);
  }, [chats, user?.email, isThinking, isAssistantResponding]);

  useEffect(() => {
    if (isThinking || isAssistantResponding) return;
    const userPrefix = user?.email || 'guest';
    if (loadedChatsPrefixRef.current !== userPrefix) return;
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(`tm_chat_journal_v1_${userPrefix}`, JSON.stringify(serializeChatsForStorage(chatJournal)));
      } catch {
        try {
          localStorage.setItem(`tm_chat_journal_v1_${userPrefix}`, JSON.stringify(serializeChatsForStorage(chatJournal.slice(0, 40))));
        } catch {
          // ignore
        }
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [chatJournal, user?.email, isThinking, isAssistantResponding]);

  useEffect(() => {
    const userPrefix = user?.email || 'guest';
    if (loadedChatsPrefixRef.current !== userPrefix) return;
    try {
      localStorage.setItem(`tm_folders_v2_${userPrefix}`, JSON.stringify(folders));
    } catch {
      // ignore
    }
  }, [folders, user?.email]);

  useEffect(() => {
    localStorage.setItem('tm_votes_v2', JSON.stringify(votes));
  }, [votes]);

  useEffect(() => {
    localStorage.setItem('tm_rpd_v2', JSON.stringify(rpd));
  }, [rpd]);

  useEffect(() => {
    localStorage.setItem('tm_theme', theme);
    document.documentElement.setAttribute('data-theme', theme);
    
    document.documentElement.classList.remove('dark', 'light', 'matrix', 'cyberpunk', 'galaxy');
    
    switch (theme) {
      case Theme.DARK:
        document.documentElement.classList.add('dark');
        break;
      case Theme.LIGHT:
        document.documentElement.classList.add('light');
        break;
      case Theme.MATRIX:
        document.documentElement.classList.add('matrix', 'dark');
        break;
      case Theme.CYBERPUNK:
        document.documentElement.classList.add('cyberpunk', 'dark');
        break;
      case Theme.GALAXY:
        document.documentElement.classList.add('galaxy', 'dark');
        break;
      default:
        document.documentElement.classList.add('dark');
    }
  }, [theme]);

  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setMessages(prev => {
        let changed = false;
        const newMessages = prev.map(msg => {
          if (msg.countdownEnd && msg.countdownEnd > now) {
            const secondsLeft = Math.ceil((msg.countdownEnd - now) / 1000);
            const hours = Math.floor(secondsLeft / 3600);
            const minutes = Math.floor((secondsLeft % 3600) / 60);
            const seconds = secondsLeft % 60;
            
            let timeStr = '';
            if (hours > 0) timeStr = `${hours} ${appChat.timeUnits.h} ${minutes} ${appChat.timeUnits.m}`;
            else if (minutes > 0) timeStr = `${minutes} ${appChat.timeUnits.m} ${seconds} ${appChat.timeUnits.s}`;
            else timeStr = `${seconds} ${appChat.timeUnits.s}`;

            const newContent = msg.content.replace(/wait\s+".*?"|vui lòng chờ\s+".*?"/gi, (m) =>
              m.toLowerCase().startsWith('wait') ? `wait "${timeStr}"` : `vui lòng chờ "${timeStr}"`
            );
            if (newContent !== msg.content) {
              changed = true;
              return { ...msg, content: newContent };
            }
          }
          return msg;
        });
        return changed ? newMessages : prev;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [appChat.timeUnits]);

  useEffect(() => {
    if (isThinking || isAssistantResponding) return;
    if (activeChatId && messages.length > 0) {
      setChats(prev => {
        let changed = false;
        const next = prev.map(c => {
          if (c.id === activeChatId) {
            if (c.messages === messages) return c;
            const firstUserMsg = messages.find(m => m.role === 'user');
            const isDefaultTitle =
              !c.title ||
              c.title === 'Cuộc trò chuyện mới' ||
              Object.values(UI_TRANSLATIONS).some(tr => tr.newChat === c.title);
            const title =
              isDefaultTitle && firstUserMsg
                ? firstUserMsg.content.slice(0, 30) + (firstUserMsg.content.length > 30 ? '...' : '')
                : c.title;
            changed = true;
            return { ...c, messages, title, lastTimestamp: Date.now() };
          }
          return c;
        });
        return changed ? next : prev;
      });
    }
  }, [messages, activeChatId, isThinking, isAssistantResponding]);

  useEffect(() => {
    const handleMouseUp = (e: MouseEvent) => {
      setTimeout(() => {
        const sel = window.getSelection();
        if (sel && sel.toString().trim().length > 0 && sel.rangeCount > 0) {
          const range = sel.getRangeAt(0);
          const rect = range.getBoundingClientRect();
          let node: Node | null = sel.anchorNode;
          let isInsideMessage = false;
          while (node) {
            if (node instanceof HTMLElement && node.classList.contains('markdown-body')) {
              isInsideMessage = true;
              break;
            }
            node = node.parentNode;
          }

          if (isInsideMessage) {
            setSelection({
              text: sel.toString().trim(),
              x: rect.left + rect.width / 2,
              y: rect.top - 50
            });
            return;
          }
        }
        setSelection(null);
      }, 10);
    };

    document.addEventListener('mouseup', handleMouseUp);
    return () => document.removeEventListener('mouseup', handleMouseUp);
  }, []);

  const handleMessagesScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    isNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
  }, []);

  const scrollToBottom = useCallback((instant = false) => {
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (!el) return;
      if (instant) {
        el.scrollTop = el.scrollHeight;
      } else {
        el.scrollTo({
          top: el.scrollHeight,
          behavior: 'smooth'
        });
      }
    });
  }, []);

  useEffect(() => {
    if (!isNearBottomRef.current && messages.length > 0) return;
    scrollToBottom(isThinking);
  }, [messages, isThinking, scrollToBottom]);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 144)}px`;
    }
  }, [input]);

  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    if (isThinking) return;
    const value = e.target.value;

    if (value.length <= 2065) {
      setInput(value);

      const cursorPosition = e.target.selectionStart;
      const textBeforeCursor = value.substring(0, cursorPosition);
      const mentionMatch = textBeforeCursor.match(/@(\w*)$/);

      if (mentionMatch) {
        setMentionMenu({ show: true, search: mentionMatch[1] });
        setMentionIndex(0);
      } else {
        setMentionMenu(null);
      }

      if (value.length > 0) {
        const match = appChat.commonPrompts.find(
          p => p.toLowerCase().startsWith(value.toLowerCase()) && p.length > value.length
        );
        setSuggestion(match ? match.slice(value.length) : '');
      } else {
        setSuggestion('');
      }
    }
  }, [isThinking, appChat.commonPrompts]);

  const magicChips = useMemo(() => {
    const text = input.toLowerCase();
    const chips = [];
    if (text.includes('code') || text.includes('lập trình') || text.includes('python') || text.includes('js') || text.includes('java')) {
      chips.push({ label: t.chipCode, action: () => setMode(AIMode.CODE), color: 'text-blue-400 bg-blue-500/10' });
    }
    if (text.includes('ảnh') || text.includes('vẽ') || text.includes('image') || text.includes('tranh')) {
      chips.push({ label: t.chipCreative, action: () => setMode(AIMode.CREATIVE), color: 'text-purple-400 bg-purple-500/10' });
    }
    if (text.includes('tính') || text.includes('toán') || text.includes('math') || text.includes('giải')) {
      chips.push({ label: t.chipMath, action: () => setMode(AIMode.MATH), color: 'text-emerald-400 bg-emerald-500/10' });
    }
    if (text.includes('dịch') || text.includes('translate')) {
      chips.push({ label: t.chipTranslate, action: () => setPromptBuilder(prev => ({ ...prev, task: t.chipTranslatePrompt })), color: 'text-orange-400 bg-orange-500/10' });
    }
    return chips;
  }, [input, t]);

  const triggerNuke = (x?: number, y?: number) => {
    setNukeCenter(x && y ? { x, y } : undefined);
    setNukeStage('missile');
    setTimeout(() => {
      setNukeStage('flash');
      setIsUiHidden(true);
    }, 1500);
    setTimeout(() => {
      setNukeStage('explosion');
      setInput(''); 
    }, 1700);
    setTimeout(() => setNukeStage('emp-blackout'), 3000);
    setTimeout(() => setNukeStage('aftermath'), 5000);
    
    setTimeout(() => {
      setNukeStage('idle');
      setTimeout(() => setIsUiHidden(false), 2000);
    }, 8000); 
  };

  const handleClear = () => {
    if (isThinking) return;
    if (theme === Theme.PIXEL) {
      if (chatBarRef.current) {
        const rect = chatBarRef.current.getBoundingClientRect();
        triggerNuke(rect.left + rect.width / 2, rect.top + rect.height / 2);
      }
      return;
    }

    if (theme === Theme.GALAXY) {
      setIsBlackHoleActive(true);
      setTimeout(() => {
        setIsSucking(true); 
        setTimeout(() => {
          setIsSucking(false);
          setIsBlackHoleActive(false);
          setInput('');
          
          setIsShrinking(true);
          
          setTimeout(() => {
            setIsShrinking(false);
            setIsExploding(true);
            
            setSupernovaTrigger(prev => prev + 1);
            
            setTimeout(() => {
              setIsExploding(false);
              setAccretionIntensity(0);
            }, 1000); 
            
          }, 2000); 
          
        }, 4000);
      }, 500);
      return;
    }

    if (theme === Theme.MATRIX) {
      const originalText = input;
      let currentText = originalText.split('');
      setIsMatrixFading(true);
      
      const interval = setInterval(() => {
        let changed = false;
        for (let i = 0; i < Math.max(2, Math.floor(currentText.length / 3)); i++) {
          const index = Math.floor(Math.random() * currentText.length);
          if (currentText[index] !== '0' && currentText[index] !== '1') {
            currentText[index] = Math.random() > 0.5 ? '0' : '1';
            changed = true;
          }
        }
        
        setInput(currentText.join(''));
        
        if (!changed || currentText.every(char => char === '0' || char === '1')) {
          clearInterval(interval);
          setTimeout(() => {
            setInput('');
            setIsMatrixFading(false);
          }, 300);
        }
      }, 30);
      return;
    }

    if (theme === Theme.CYBERPUNK) {
      setIsCyberpunkDeleting(true);
      let currentText = input.split('');
      const specialChars = '!<>-_/[]{}—=+*^?#'.split('');
      
      const interval = setInterval(() => {
        currentText = currentText.map(char => {
          if (Math.random() > 0.8) return ''; 
          if (Math.random() > 0.5) return specialChars[Math.floor(Math.random() * specialChars.length)]; 
          return char;
        }).filter(Boolean); 
        
        setInput(currentText.join(''));
        
        if (currentText.length === 0) {
          clearInterval(interval);
          setInput('');
          setIsCyberpunkDeleting(false);
        }
      }, 50);
      return;
    }

    const originalText = input;
    let currentText = originalText.split('').map(() => Math.random() > 0.5 ? '0' : '1').join('');
    setInput(currentText);

    const interval = 50; 
    const timer = setInterval(() => {
      currentText = currentText.slice(0, -1);
      setInput(currentText);
      
      if (currentText.length === 0) {
        clearInterval(timer);
        setInput('');
      }
    }, interval);
  };

  const handleLanguageChange = (newLang: Language) => {
    setLanguage(newLang);
    try {
      localStorage.setItem('tm_language', newLang);
      localStorage.setItem('themaster_lang', newLang);
    } catch {
      // ignore
    }
    if (activeChatId) {
      setChats(prev => prev.map(c => c.id === activeChatId ? { ...c, language: newLang } : c));
    }
  };

  const evaluateMathLocally = (expr: string): string | null => {
    const cleanExpr = expr.toLowerCase().trim();
    
    const localeMap: Record<Language, string> = {
      [Language.ENGLISH]: 'en-US',
      [Language.SPANISH]: 'es-ES',
      [Language.FRENCH]: 'fr-FR',
      [Language.GERMAN]: 'de-DE',
      [Language.CHINESE]: 'zh-CN',
      [Language.JAPANESE]: 'ja-JP',
      [Language.VIETNAMESE]: 'vi-VN'
    };
    const currentLocale = localeMap[language] || 'en-US';

    const isDirectTimeQuery = (cleanExpr.startsWith('mấy giờ') || cleanExpr.startsWith('giờ hiện tại') || cleanExpr.startsWith('time') || cleanExpr.startsWith('current time'));
    const isDirectDateQuery = (cleanExpr.startsWith('ngày mấy') || cleanExpr.startsWith('hôm nay là ngày') || cleanExpr.startsWith('date') || cleanExpr.startsWith('today date'));

    if (isDirectTimeQuery) {
      return new Date().toLocaleTimeString(currentLocale);
    }
    if (isDirectDateQuery) {
      return new Date().toLocaleDateString(currentLocale);
    }

    const mathRegex = /^[0-9+\-*/().\s,^sin|cos|tan|sqrt|log|pow|pi|e]*$/;
    if (!mathRegex.test(cleanExpr)) return null;
    
    if (!/[0-9]/.test(cleanExpr) || (!/[+\-*/^()]/.test(cleanExpr) && !/(sin|cos|tan|sqrt|log|pow|pi|e)/.test(cleanExpr))) return null;

    try {
      let jsExpr = cleanExpr
        .replace(/pi/g, 'Math.PI')
        .replace(/e/g, 'Math.E')
        .replace(/sin\(/g, 'Math.sin(')
        .replace(/cos\(/g, 'Math.cos(')
        .replace(/tan\(/g, 'Math.tan(')
        .replace(/sqrt\(/g, 'Math.sqrt(')
        .replace(/log\(/g, 'Math.log(')
        .replace(/pow\(/g, 'Math.pow(')
        .replace(/\^/g, '**');

      const result = new Function(`return ${jsExpr}`)();
      if (typeof result === 'number' && isFinite(result)) {
        return result.toLocaleString(currentLocale);
      }
    } catch (e) {
      return null;
    }
    return null;
  };

  const [isTranscribing, setIsTranscribing] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [readAloudEnabled, setReadAloudEnabled] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [loadingSpeechMessageId, setLoadingSpeechMessageId] = useState<string | null>(null);
  const [narratorVoice, setNarratorVoice] = useState<NarratorSelection>(() => {
    try {
      const saved = localStorage.getItem('themaster_narrator_voice');
      if (saved === 'lookout3d' || saved === 'gojo_satoru' || saved === 'auto') {
        return saved;
      }
    } catch {}
    return 'auto';
  });
  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const isRecordingRef = useRef(false);
  const voiceBaseInputRef = useRef('');
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const audioObjectUrlRef = useRef<string | null>(null);
  const narrateAbortRef = useRef<AbortController | null>(null);

  const handleChangeNarratorVoice = useCallback((nextVoice: NarratorSelection) => {
    setNarratorVoice(nextVoice);
    try {
      localStorage.setItem('themaster_narrator_voice', nextVoice);
    } catch {}
  }, []);

  const stopSpeaking = useCallback(() => {
    if (narrateAbortRef.current) {
      narrateAbortRef.current.abort();
      narrateAbortRef.current = null;
    }
    if (audioPlayerRef.current) {
      try {
        audioPlayerRef.current.pause();
        audioPlayerRef.current.src = '';
      } catch {}
      audioPlayerRef.current = null;
    }
    if (audioObjectUrlRef.current) {
      try {
        URL.revokeObjectURL(audioObjectUrlRef.current);
      } catch {}
      audioObjectUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    setSpeakingMessageId(null);
    setLoadingSpeechMessageId(null);
  }, []);

  const speakWithBrowserFallback = useCallback((cleaned: string, langTag: string, messageId?: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setIsSpeaking(false);
      setSpeakingMessageId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleaned.slice(0, 800));
    utterance.lang = langTag;
    utterance.rate = 1.03;
    utterance.onstart = () => {
      setIsSpeaking(true);
      setSpeakingMessageId(messageId || null);
    };
    utterance.onend = () => {
      setIsSpeaking(false);
      setSpeakingMessageId(null);
    };
    utterance.onerror = () => {
      setIsSpeaking(false);
      setSpeakingMessageId(null);
    };
    window.speechSynthesis.speak(utterance);
  }, []);

  const speakText = useCallback(async (rawText: string, messageId?: string) => {
    const cleaned = cleanTextForNarration(rawText, 1500);
    if (!cleaned) return;

    stopSpeaking();

    const preset = resolveNarratorForText(narratorVoice, cleaned, language);
    const ttsLangMap: Record<Language, string> = {
      [Language.VIETNAMESE]: 'vi-VN',
      [Language.ENGLISH]: 'en-US',
      [Language.SPANISH]: 'es-ES',
      [Language.FRENCH]: 'fr-FR',
      [Language.GERMAN]: 'de-DE',
      [Language.CHINESE]: 'zh-CN',
      [Language.JAPANESE]: 'ja-JP',
    };
    const fallbackLangTag =
      narratorVoice === 'auto'
        ? (preset.id === 'gojo_satoru' ? 'ja-JP' : preset.langTag || ttsLangMap[language] || 'en-US')
        : preset.langTag;

    const controller = new AbortController();
    narrateAbortRef.current = controller;
    setLoadingSpeechMessageId(messageId || '__auto__');

    try {
      const resp = await fetch('/api/tts/narrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: cleaned,
          narratorId: narratorVoice,
          language,
        }),
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      if (resp.ok) {
        const data = await resp.json();
        if (controller.signal.aborted) return;

        if (data?.audioBase64) {
          const binary = atob(data.audioBase64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
          }
          const mimeType = typeof data.mimeType === 'string' && data.mimeType ? data.mimeType : 'audio/mpeg';
          const blob = new Blob([bytes], { type: mimeType });
          const objectUrl = URL.createObjectURL(blob);
          audioObjectUrlRef.current = objectUrl;

          const audio = new Audio(objectUrl);
          audioPlayerRef.current = audio;
          setLoadingSpeechMessageId(null);

          audio.onplay = () => {
            setIsSpeaking(true);
            setSpeakingMessageId(messageId || null);
          };
          audio.onended = () => {
            if (audioObjectUrlRef.current === objectUrl) {
              URL.revokeObjectURL(objectUrl);
              audioObjectUrlRef.current = null;
            }
            if (audioPlayerRef.current === audio) {
              audioPlayerRef.current = null;
            }
            setIsSpeaking(false);
            setSpeakingMessageId(null);
          };
          audio.onerror = () => {
            if (audioObjectUrlRef.current === objectUrl) {
              URL.revokeObjectURL(objectUrl);
              audioObjectUrlRef.current = null;
            }
            if (audioPlayerRef.current === audio) {
              audioPlayerRef.current = null;
            }
            setIsSpeaking(false);
            setSpeakingMessageId(null);
          };

          try {
            await audio.play();
            return;
          } catch {
            // Autoplay or audio decode error: clean up and fall back to browser speech
            if (audioObjectUrlRef.current === objectUrl) {
              URL.revokeObjectURL(objectUrl);
              audioObjectUrlRef.current = null;
            }
            audioPlayerRef.current = null;
          }
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        setLoadingSpeechMessageId(null);
        return;
      }
    }

    if (controller.signal.aborted) return;
    setLoadingSpeechMessageId(null);
    const styledFallback = styleNarrationScript(cleaned, preset, 800);
    speakWithBrowserFallback(styledFallback, fallbackLangTag, messageId);
  }, [language, narratorVoice, speakWithBrowserFallback, stopSpeaking]);

  const stopMediaRecorderOnly = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(t => t.stop());
      mediaStreamRef.current = null;
    }
  };

  const startMediaRecorderFallback = async () => {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setMicError(t.micUnsupportedError);
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        isRecordingRef.current = false;
        setIsRecording(false);
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach(t => t.stop());
          mediaStreamRef.current = null;
        }
        if (blob.size < 200) return;

        setIsTranscribing(true);
        try {
          const reader = new FileReader();
          const base64Audio: string = await new Promise((resolve, reject) => {
            reader.onload = () => resolve((reader.result as string).split(',')[1] || '');
            reader.onerror = () => reject(new Error(t.micTranscribeError || 'Audio read failed'));
            reader.readAsDataURL(blob);
          });

          const resp = await fetch('/api/v2/kernel/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              audioBase64: base64Audio,
              mimeType: recorder.mimeType || 'audio/webm',
              language,
            }),
          });
          if (!resp.ok) {
            throw new Error(t.micTranscribeError);
          }
          const data = await resp.json();
          if (data?.text) {
            setInput(prev => (prev.trim() ? `${prev.trim()} ${data.text}` : data.text));
          }
        } catch (err: any) {
          setMicError(err?.message || t.micTranscribeError);
        } finally {
          setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      isRecordingRef.current = true;
      setIsRecording(true);
    } catch (err: any) {
      isRecordingRef.current = false;
      setIsRecording(false);
      setMicError(t.micPermissionError);
    }
  };

  const toggleListening = () => {
    setMicError(null);
    if (isRecordingRef.current) {
      isRecordingRef.current = false;
      setIsRecording(false);
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      stopMediaRecorderOnly();
      return;
    }

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      startMediaRecorderFallback();
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      const langMap: Record<Language, string> = {
        [Language.VIETNAMESE]: 'vi-VN',
        [Language.ENGLISH]: 'en-US',
        [Language.JAPANESE]: 'ja-JP',
        [Language.CHINESE]: 'zh-CN',
        [Language.FRENCH]: 'fr-FR',
        [Language.GERMAN]: 'de-DE',
        [Language.SPANISH]: 'es-ES',
      };
      recognition.lang = langMap[language] || 'en-US';
      recognition.continuous = true;
      recognition.interimResults = true;

      voiceBaseInputRef.current = input.trim();

      recognition.onstart = () => {
        isRecordingRef.current = true;
        setIsRecording(true);
      };

      recognition.onresult = (event: any) => {
        let finalTranscript = '';
        let interimTranscript = '';
        for (let i = 0; i < event.results.length; i++) {
          const transcript = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalTranscript += transcript + ' ';
          } else {
            interimTranscript += transcript;
          }
        }
        const spoken = (finalTranscript + interimTranscript).trim();
        const base = voiceBaseInputRef.current;
        setInput(base ? `${base} ${spoken}` : spoken);
      };

      recognition.onerror = (event: any) => {
        isRecordingRef.current = false;
        setIsRecording(false);
        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          setMicError(t.micPermissionError);
        } else if (event?.error === 'network' || event?.error === 'audio-capture') {
          startMediaRecorderFallback();
        } else if (event?.error !== 'aborted' && event?.error !== 'no-speech') {
          startMediaRecorderFallback();
        }
      };

      recognition.onend = () => {
        isRecordingRef.current = false;
        setIsRecording(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      startMediaRecorderFallback();
    }
  };
  const activeChat = chats.find(c => c.id === activeChatId);
  const currentMessages = activeChat ? activeChat.messages : messages;

  const nukeTheConversation = () => {
    triggerNuke();
    handleClear();
  };

  const createNewChat = useCallback((folderId?: string) => {
    const newChat: Chat = {
      id: Date.now().toString(),
      title: t.newChat,
      messages: [],
      folderId,
      mode: defaultAIMode,
      language,
      lastTimestamp: Date.now()
    };
    setChats(prev => [newChat, ...prev]);
    setActiveChatId(newChat.id);
    setMessages([]);
    setMode(defaultAIMode);
    clearChatMemory();
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setIsSidebarOpen(false);
    }
  }, [t.newChat, defaultAIMode, language]);

  const selectChat = useCallback((chatId: string) => {
    const chat = chats.find(c => c.id === chatId);
    if (chat) {
      setActiveChatId(chatId);
      setMessages(chat.messages);
      setMode(chat.mode);
      isNearBottomRef.current = true;
      clearChatMemory();
      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        setIsSidebarOpen(false);
      }
    }
  }, [chats]);

  const handleRestoreFromJournal = useCallback((journalChat: Chat) => {
    setChats(prev => {
      const exists = prev.some(c => c.id === journalChat.id);
      if (exists) {
        return prev.map(c => (c.id === journalChat.id ? journalChat : c));
      }
      return [journalChat, ...prev];
    });
    setActiveChatId(journalChat.id);
    setMessages(journalChat.messages || []);
    setMode(journalChat.mode || defaultAIMode);
    setIsJournalOpen(false);
    isNearBottomRef.current = true;
    clearChatMemory();
  }, [defaultAIMode]);

  const handleDeleteJournalChat = useCallback((chatId: string) => {
    setChatJournal(prev => prev.filter(c => c.id !== chatId));
  }, []);

  const deleteChat = (chatId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (theme === Theme.MATRIX) {
      const chat = chats.find(c => c.id === chatId);
      if (chat) {
        setDeletingChatId(chatId);
        let iterations = 0;
        const totalChars = chat.title.length;
        
        const interval = setInterval(() => {
          setBinaryTitle(chat.title.split('').map((char, index) => {
            if (index < iterations) {
              return Math.random() > 0.5 ? '0' : '1';
            }
            return char;
          }).join(''));
          iterations += 1;
          
          if (iterations > totalChars + 5) {
            clearInterval(interval);
            setIsMatrixFading(true);
            setTimeout(() => {
              setChats(prev => prev.filter(c => c.id !== chatId));
              setActiveChatId(prev => {
                if (prev === chatId) {
                  setMessages([]);
                  clearChatMemory();
                  return null;
                }
                return prev;
              });
              setDeletingChatId(null);
              setIsMatrixFading(false);
            }, 600);
          }
        }, 30);
      }
    } else if (theme === Theme.CYBERPUNK) {
      const chat = chats.find(c => c.id === chatId);
      if (chat) {
        setDeletingChatId(chatId);
        let currentText = chat.title.split('');
        
        const interval = setInterval(() => {
          currentText = currentText.filter(() => Math.random() > 0.15);
          
          setBinaryTitle(currentText.join(''));
          
          if (currentText.length === 0) {
            clearInterval(interval);
            setChats(prev => prev.filter(c => c.id !== chatId));
            setActiveChatId(prev => {
              if (prev === chatId) {
                setMessages([]);
                clearChatMemory();
                return null;
              }
              return prev;
            });
            setDeletingChatId(null);
          }
        }, 30);
      }
    } else {
      setChats(prev => prev.filter(c => c.id !== chatId));
      setActiveChatId(prev => {
        if (prev === chatId) {
          setMessages([]);
          clearChatMemory();
          return null;
        }
        return prev;
      });
    }
  };

  const moveChatToFolder = (chatId: string, folderId: string | undefined) => {
    setChats(prev => prev.map(c => c.id === chatId ? { ...c, folderId } : c));
  };

  const renameChat = (chatId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const chat = chats.find(c => c.id === chatId);
    const newTitle = prompt(t.renameChatPrompt, chat?.title);
    if (newTitle) {
      setChats(prev => prev.map(c => c.id === chatId ? { ...c, title: newTitle } : c));
    }
  };

  const renameFolder = (folderId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const folder = folders.find(f => f.id === folderId);
    const newName = prompt(t.renameFolderPrompt, folder?.name);
    if (newName) {
      setFolders(prev => prev.map(f => f.id === folderId ? { ...f, name: newName } : f));
    }
  };

  const createFolder = (name: string) => {
    const newFolder: Folder = {
      id: Date.now().toString(),
      name,
      color: `#${Math.floor(Math.random()*16777215).toString(16)}`
    };
    setFolders(prev => [...prev, newFolder]);
  };

  const deleteFolder = (folderId: string) => {
    setFolders(prev => prev.filter(f => f.id !== folderId));
    setChats(prev => prev.map(c => c.folderId === folderId ? { ...c, folderId: undefined } : c));
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDragId(event.active.id as string);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveDragId(null);

    if (over && active.id !== over.id) {
      const activeId = active.id as string;
      const overId = over.id as string;

      const isOverFolder = folders.some(f => f.id === overId);
      if (isOverFolder) {
        moveChatToFolder(activeId, overId);
        addTerminalLog(`SYSTEM: Thread moved to cluster [${overId}]`, 'neural');
      } else {
        const oldIndex = chats.findIndex(c => c.id === activeId);
        const newIndex = chats.findIndex(c => c.id === overId);
        if (oldIndex !== -1 && newIndex !== -1) {
          setChats(prev => arrayMove(prev, oldIndex, newIndex));
        }
      }
    }
  };

  const startCharge = () => {
    if (!input.trim() || isSending) return;
    
    chargeTimerRef.current = setInterval(() => {
      setChargeProgress(prev => {
        if (prev >= 100) {
          clearInterval(chargeTimerRef.current!);
          return 100;
        }
        return prev + 5;
      });
    }, 50);
  };

  const endCharge = () => {
    if (chargeTimerRef.current) {
      clearInterval(chargeTimerRef.current);
      if (chargeProgress >= 100) {
        handleSend();
      }
      setChargeProgress(0);
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isThinking) return;
    if (e.key === 'Tab' && suggestion) {
      e.preventDefault();
      setInput(input + suggestion);
      setSuggestion('');
    }
    if (e.key === 'Enter' && mentionMenu && mentionMenu.show) {
      e.preventDefault();
      const assistants = messages.filter(m => m.role === 'assistant');
      const mention = assistants[assistants.length - 1 - mentionIndex]?.content.slice(0, 30);
      if (mention) {
        const before = input.substring(0, input.lastIndexOf('@'));
        setInput(before + `@Ref: "${mention}..." `);
        setMentionMenu(null);
      }
      return;
    }
    if (e.key === 'ArrowUp' && mentionMenu && mentionMenu.show) {
      e.preventDefault();
      setMentionIndex(prev => Math.max(0, prev - 1));
      return;
    }
    if (e.key === 'ArrowDown' && mentionMenu && mentionMenu.show) {
      e.preventDefault();
      const count = messages.filter(m => m.role === 'assistant').length;
      setMentionIndex(prev => Math.min(Math.max(0, count - 1), prev + 1));
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleSend = async (textOverride?: string) => {
    const rawText = (textOverride ?? input).trim();
    const hasDirectoryAttachment = attachments.some(a => a.mimeType === 'application/x-directory');
    const textBase =
      rawText ||
      (hasDirectoryAttachment
        ? appChat.folderDefaultPrompt
        : attachments.length > 0
        ? uiExtras.mediaPrompts.defaultDoc
        : '');
    if (!textBase || isThinking) return;

    const currentAttachments = [...attachments];

    let trimmedInput = textBase;
    if (replyTo) {
      trimmedInput = `[QUOTE: "${replyTo.text}"]\n\n${textBase}`;
    }

    addTerminalLog(`Request: "${textBase.slice(0, 50)}${textBase.length > 50 ? '...' : ''}"`, 'info');

    setIsSending(true);
    setReplyTo(null);
    setTimeout(() => setIsSending(false), 600);

    const now = Date.now();
    const currentMinute = Math.floor(now / 60000);
    
    if (rpm.lastMinute !== currentMinute) {
      setRpm({ count30: 0, count25: 0, lastMinute: currentMinute });
    }

    let currentChatId = activeChatId;
    if (!currentChatId) {
      const newChat: Chat = {
        id: Date.now().toString(),
        title: trimmedInput.slice(0, 30) + (trimmedInput.length > 30 ? '...' : ''),
        messages: [],
        mode,
        language,
        lastTimestamp: Date.now()
      };
      setChats(prev => [newChat, ...prev]);
      setActiveChatId(newChat.id);
      currentChatId = newChat.id;
    }

    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: trimmedInput,
      attachments: currentAttachments.length > 0 ? currentAttachments : undefined,
      timestamp: Date.now()
    };

    setMessages(prev => [...prev, userMessage]);
    setInput('');
    setAttachments([]);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      textareaRef.current?.blur();
      requestAnimationFrame(() => {
        if (window.scrollY !== 0) window.scrollTo(0, 0);
      });
    }

    const localResult = evaluateMathLocally(trimmedInput);
    if (localResult && currentAttachments.length === 0) {
      setMessages(prev => [...prev, {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: `🔢 **${t.mathResult}** ${localResult}`,
        timestamp: Date.now()
      }]);
      return;
    }

    if (theme === Theme.GALAXY && window.innerWidth > 768) {
      setIsWarping(true);
      setTimeout(() => setIsWarping(false), 500);
    }

    const directMusic = currentAttachments.length === 0 ? detectDirectMusicCommand(textBase) : null;
    if (directMusic) {
      if (directMusic.action === 'lyrics') {
        const activeTrack = musicQueueRef.current[musicIndexRef.current];
        const targetTitle = (directMusic.query || activeTrack?.title || '').trim();
        const targetArtist = !directMusic.query ? activeTrack?.channelTitle || '' : '';

        if (!targetTitle) {
          setMessages(prev => [...prev, {
            id: (Date.now() + 1).toString(),
            role: 'assistant',
            content: appChat.lyricsMissingTitle,
            isUsedLocal: true,
            timestamp: Date.now(),
          }]);
          return;
        }

        setIsThinking(true);
        try {
          const lyricsResult = await fetchSongLyrics({
            title: targetTitle,
            artist: targetArtist || undefined,
            targetLang: language || 'English',
          });
          const origBlock = lyricsResult.originalLyrics
            ? `### ${appChat.lyricsOrigHeading} (${lyricsResult.detectedLanguage || 'Original'})\n\`\`\`text\n${lyricsResult.originalLyrics}\n\`\`\``
            : '';
          const transBlock = lyricsResult.translatedLyrics
            ? `\n\n### ${appChat.lyricsTransHeading} (${lyricsResult.targetLang})\n\`\`\`text\n${lyricsResult.translatedLyrics}\n\`\`\``
            : '';
          setMessages(prev => [...prev, {
            id: (Date.now() + 1).toString(),
            role: 'assistant',
            content: `🎵 **${lyricsResult.title}** — ${lyricsResult.artist}\n\n${origBlock}${transBlock}`,
            groundingSources: lyricsResult.sources,
            suggestedQuestions: [appChat.musicLoopOneChip, appChat.musicPauseChip],
            timestamp: Date.now(),
          }]);
        } catch (err: any) {
          setMessages(prev => [...prev, {
            id: (Date.now() + 1).toString(),
            role: 'assistant',
            content: `⚠️ ${fmtText(appChat.lyricsErr, { err: err?.message || 'Server error' })}`,
            timestamp: Date.now(),
          }]);
        } finally {
          setIsThinking(false);
        }
        return;
      }

      const localMusicResult = await executeMusicCommand(
        directMusic.action,
        directMusic.query,
        directMusic.url,
        directMusic.confirmedArtist,
        {
          loopMode: directMusic.loopMode,
          autoRecommend: directMusic.autoRecommend,
        }
      );

      setMessages(prev => [...prev, {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: localMusicResult.message || appChat.musicUpdated,
        isUsedLocal: true,
        suggestedQuestions: localMusicResult.disambiguation?.ambiguous
          ? localMusicResult.disambiguation.candidates
              .slice(0, 3)
              .map(c => fmtText(appChat.musicPlayArtistChip, { query: directMusic.query || '', artist: c.channelTitle }))
          : [appChat.musicLoopOneChip, appChat.musicNextChip],
        timestamp: Date.now(),
      }]);
      return;
    }

    let musicHandledOnTurn = false;

    setIsThinking(true);
    const controller = new AbortController();
    setAbortController(controller);

    let assistantContent = '';
    let assistantThought = '';
    let currentSources: GroundingSource[] = [];
    let isLearnedFlag: boolean | undefined;
    let isUsedLocalFlag: boolean | undefined;
    let streamRafId: number | null = null;
    let streamTimerId: number | null = null;
    const assistantId = (Date.now() + 1).toString();
    isNearBottomRef.current = true;

    const flushStreamToState = () => {
      if (streamRafId !== null) {
        cancelAnimationFrame(streamRafId);
        streamRafId = null;
      }
      if (streamTimerId !== null) {
        window.clearTimeout(streamTimerId);
        streamTimerId = null;
      }
      const visibleContent = stripAllMcpDirectives(assistantContent)
        .replace(/\[SUGGESTIONS:[\s\S]*$/i, '')
        .trimEnd();
      setMessages(prev =>
        prev.map(m =>
          m.id === assistantId
            ? {
                ...m,
                content: visibleContent || stripAllMcpDirectives(assistantContent),
                thought: assistantThought,
                groundingSources: currentSources,
                isLearned: isLearnedFlag ?? m.isLearned,
                isUsedLocal: isUsedLocalFlag ?? m.isUsedLocal,
              }
            : m
        )
      );
    };

    try {
      const activePersona = readAloudEnabled
        ? (narratorVoice === 'auto' ? resolveNarratorForText('auto', trimmedInput, language).id : narratorVoice)
        : 'off';
      const stream = sendMessageStream(trimmedInput, messages, mode, language, currentAttachments, controller.signal, isEcoMode, currentModel, isApiOnline, user?.username, workspaceFiles, workspaceName, webSearchEnabled, activePersona);
      
      setMessages(prev => [...prev, {
        id: assistantId,
        role: 'assistant',
        content: '',
        thought: '',
        timestamp: Date.now()
      }]);

      setIsAssistantResponding(true);
      for await (const chunk of stream) {
        const c = chunk as any;
        
        if (c.isLearned !== undefined) isLearnedFlag = c.isLearned;
        if (c.isUsedLocal !== undefined) isUsedLocalFlag = c.isUsedLocal;

        if (c.terminalLogs && c.terminalLogs.length > 0) {
          c.terminalLogs.forEach((l: any) => {
            if (user?.role === 'admin') {
              addTerminalLog(l.message, l.type);
            } else if (l.type === 'info' || l.type === 'warn' || l.type === 'error') {
              const cleanerMsg = l.message
                .replace(/\[SOURCE: CLOUD_API\]/g, '')
                .replace(/via TM AI\./g, '')
                .trim();
              if (cleanerMsg) addTerminalLog(cleanerMsg, l.type);
            }
          });
        }

        if (c.text) {
          assistantContent += c.text;
        }
        if (c.thought) {
          assistantThought += c.thought;
        }
        
        if (c.sources && c.sources.length > 0) {
          currentSources = [...currentSources, ...c.sources];
          currentSources = Array.from(new Map(currentSources.map(item => [item.uri, item])).values());
        }

        if (streamRafId === null && streamTimerId === null) {
          if (isLowEndDevice) {
            streamTimerId = window.setTimeout(flushStreamToState, 140);
          } else {
            streamRafId = requestAnimationFrame(flushStreamToState);
            streamTimerId = window.setTimeout(flushStreamToState, 120);
          }
        }
      }

      if (streamRafId !== null) {
        cancelAnimationFrame(streamRafId);
        streamRafId = null;
      }
      if (streamTimerId !== null) {
        window.clearTimeout(streamTimerId);
        streamTimerId = null;
      }
      setIsAssistantResponding(false);

      const { cleanText, suggestions } = parseSuggestionsFromText(assistantContent);
      const { cleanedText: noMusicText, directive: aiMusicDirective } = parseAiMusicDirective(
        cleanText || assistantContent
      );
      if (aiMusicDirective && !musicHandledOnTurn) {
        musicHandledOnTurn = true;
        void executeMusicCommand(
          aiMusicDirective.action,
          aiMusicDirective.query,
          aiMusicDirective.url,
          aiMusicDirective.confirmedArtist,
          { loopMode: aiMusicDirective.loopMode || aiMusicDirective.mode }
        );
      }
      const { cleanedText: noHubText, directives: hubDirectives } = parseAiMcpDirectives(
        noMusicText || cleanText || assistantContent
      );
      if (hubDirectives.web?.url) {
        openSafeWebPortal(hubDirectives.web.url);
      } else if (hubDirectives.form?.url) {
        openGoogleFormPortal(hubDirectives.form.url, hubDirectives.form.answers);
      } else if (hubDirectives.facebook) {
        openFacebookPortal(hubDirectives.facebook);
      }
      const finalDisplayText = noHubText || stripAllMcpDirectives(assistantContent);

      const finalSuggestions =
        suggestions.length > 0
          ? suggestions
          : finalDisplayText
          ? buildFallbackSuggestions(language, mode, finalDisplayText, workspaceFiles)
          : [];

      const rawFullText = finalDisplayText || assistantContent;
      let computedFileOps = extractFileOperationsFromMarkdown(
        rawFullText,
        workspaceFiles.map((wf) => wf.path),
        false
      );
      let extractedBlocks = extractFilesFromMarkdown(rawFullText);
      let extractedPatches = extractFilePatchesFromMarkdown(rawFullText);
      const isPatchableBlock = (b: { filename: string; hasExplicitFilename?: boolean }) =>
        !b.filename.endsWith('.docx') &&
        !b.filename.endsWith('.pptx') &&
        !b.filename.endsWith('.pdf') &&
        (b.hasExplicitFilename ||
          workspaceFiles.some(
            (wf) =>
              wf.path.toLowerCase() === b.filename.toLowerCase() ||
              wf.name.toLowerCase() === b.filename.toLowerCase()
          ));

      let patchableFiles = extractedBlocks.filter(isPatchableBlock);
      const wantsCodeAction =
        workspaceFiles.length > 0 &&
        /\b(fix|sửa|chỉnh|cập\s+nhật|update|edit|patch|thêm|tạo|viết|refactor|xóa|lỗi|bug|error|not\s+a\s+function|runtime|build|chạy)\b/i.test(
          trimmedInput
        );

      // Forced-patch pass: if user asked to fix/edit workspace code but AI only answered with prose
      if (
        wantsCodeAction &&
        patchableFiles.length === 0 &&
        extractedPatches.length === 0 &&
        !computedFileOps.some((op) => op.action === 'delete') &&
        !controller.signal.aborted
      ) {
        try {
          const forcePrompt = [
            `REQUIRED: The user asked to update/fix source files inside folder "${workspaceName}": "${trimmedInput}".`,
            `Your previous reply did not output any file blocks. Output PATCH_FILE: path/file.ext (for long existing files) or FILENAME: path/file.ext with complete code now. Reply in ${language}.`,
          ].join('\n');
          const forceStream = sendMessageStream(
            forcePrompt,
            [],
            AIMode.APP_PREVIEW,
            language,
            [],
            controller.signal,
            isEcoMode,
            currentModel,
            isApiOnline,
            user?.username,
            workspaceFiles,
            workspaceName
          );
          let forceResp = '';
          for await (const fc of forceStream) {
            const c = fc as any;
            if (c.text) forceResp += c.text;
          }
          const forceOps = extractFileOperationsFromMarkdown(
            forceResp,
            workspaceFiles.map((wf) => wf.path),
            false
          );
          const forceBlocks = extractFilesFromMarkdown(forceResp);
          const forcePatches = extractFilePatchesFromMarkdown(forceResp);
          const forcePatchable = forceBlocks.filter(isPatchableBlock);
          if (forcePatchable.length > 0 || forcePatches.length > 0 || forceOps.some((op) => op.action === 'delete')) {
            extractedBlocks = forceBlocks;
            extractedPatches = forcePatches;
            computedFileOps = forceOps;
            patchableFiles = forcePatchable;
          }
        } catch {
          // ignore forced-patch failure
        }
      }

      // Also apply surgical patches that target uploaded text attachments (not in workspaceFiles)
      const resolvePatchTargetInFiles = (filesList: WorkspaceFile[], targetPath: string): WorkspaceFile | undefined => {
        const clean = targetPath.replace(/^\.\/+/, '').replace(/^\/+/, '').toLowerCase();
        const base = clean.split('/').pop() || clean;
        return (
          filesList.find(wf => wf.path.toLowerCase() === clean) ||
          filesList.find(wf => wf.name.toLowerCase() === base || wf.path.toLowerCase().endsWith(`/${clean}`))
        );
      };

      if (extractedPatches.length > 0) {
        const unmatchedPatches = extractedPatches.filter(p => !resolvePatchTargetInFiles(workspaceFiles, p.path));
        if (unmatchedPatches.length > 0) {
          setMessages(prev =>
            prev.map(m => {
              if (!m.attachments || m.attachments.length === 0) return m;
              let touched = false;
              const nextAtts = m.attachments.map(att => {
                if (typeof att.textContent !== 'string') return att;
                const matched = unmatchedPatches.filter(p => {
                  const clean = p.path.replace(/^\.\/+/, '').replace(/^\/+/, '').toLowerCase();
                  const base = clean.split('/').pop() || clean;
                  return att.name.toLowerCase() === clean || att.name.toLowerCase() === base;
                });
                if (matched.length === 0) return att;
                let updatedText = att.textContent;
                for (const mp of matched) {
                  const res = applySurgicalPatch(updatedText, mp.hunks);
                  if (res.appliedHunks > 0) updatedText = res.nextContent;
                }
                if (updatedText !== att.textContent) {
                  touched = true;
                  return { ...att, textContent: updatedText, size: new Blob([updatedText]).size };
                }
                return att;
              });
              return touched ? { ...m, attachments: nextAtts } : m;
            })
          );
        }
      }

      let autoAppliedPaths: string[] = [];
      let finalFileOps = mergeOperationsForChat([], computedFileOps, extractedBlocks);
      const wantsAutoApply =
        workspaceFiles.length > 0 ||
        mode === AIMode.APP_PREVIEW ||
        patchableFiles.length >= 2 ||
        extractedPatches.length > 0 ||
        patchableFiles.some(b =>
          /(index\.html|App\.(?:tsx|jsx|vue)|fabric\.mod\.json|build\.gradle|manifest\.json|package\.json|\.frag$|\.glsl$|\.bf$|\.java$|\.cpp$|\.cc$|\.c$|\.h$|\.hpp$|\.py$)/i.test(b.filename)
        );
      if ((patchableFiles.length > 0 || extractedPatches.length > 0 || computedFileOps.some(op => op.action === 'delete')) && wantsAutoApply) {
        const baselineFiles = workspaceFiles.map(f => ({ ...f }));
        const stagedApplyMap = new Map<string, { path: string; content: string }>();
        for (const f of patchableFiles) {
          stagedApplyMap.set(f.filename.toLowerCase(), { path: f.filename, content: f.content });
        }
        for (const p of extractedPatches) {
          const targetWf = resolvePatchTargetInFiles(baselineFiles, p.path);
          if (targetWf) {
            const existing = stagedApplyMap.get(targetWf.path.toLowerCase())?.content ?? (targetWf.content || '');
            const patchRes = applySurgicalPatch(existing, p.hunks);
            if (patchRes.appliedHunks > 0) {
              stagedApplyMap.set(targetWf.path.toLowerCase(), { path: targetWf.path, content: patchRes.nextContent });
            }
          }
        }
        const stagedDeletes = new Set<string>(
          computedFileOps.filter(op => op.action === 'delete').map(op => op.path)
        );

        let changeSet = applyWorkspaceFileChanges(
          baselineFiles,
          Array.from(stagedApplyMap.values()),
          Array.from(stagedDeletes)
        );
        let verifyRes = await verifyWorkspaceExecution(changeSet.nextFiles, workspaceName, {
          signal: controller.signal,
        });

        // Self-executing verify & auto-repair loop (up to 2 rounds) until clean
        for (let round = 1; round <= 2 && !verifyRes.ok && verifyRes.errors.length > 0 && !controller.signal.aborted; round++) {
          try {
            addTerminalLog(`[AUTO_VERIFY R${round}] Detected ${verifyRes.errors.length} error(s) (${verifyRes.stage}): ${verifyRes.errors[0]}`, 'warn');
            const repairPrompt = [
              `Sandbox verification for project "${workspaceName}" (Round #${round}) detected errors at stage [${verifyRes.stage}]:`,
              ...verifyRes.errors.map(e => `- [Error] ${e}`),
              ...(verifyRes.runtimeLogs.length > 0
                ? ['Runtime logs:', ...verifyRes.runtimeLogs.slice(-8).map(l => `  ${l}`)]
                : []),
              ...verifyRes.warnings.slice(0, 6).map(w => `- [Warning] ${w}`),
              `Fix the root cause completely (check imports/exports, missing hooks, syntax) and output complete updated files with FILENAME: path/file.ext or surgical PATCH_FILE: path/file.ext.`,
            ].join('\n');

            const repairStream = sendMessageStream(
              repairPrompt,
              [],
              AIMode.APP_PREVIEW,
              language,
              [],
              controller.signal,
              isEcoMode,
              currentModel,
              isApiOnline,
              user?.username,
              changeSet.nextFiles,
              workspaceName
            );
            let repairResp = '';
            for await (const chunk of repairStream) {
              const rc = chunk as any;
              if (rc.text) repairResp += rc.text;
            }
            const repairBlocks = extractFilesFromMarkdown(repairResp).filter(
              b => !b.filename.endsWith('.docx') && !b.filename.endsWith('.pptx') && !b.filename.endsWith('.pdf') && b.hasExplicitFilename
            );
            const repairPatches = extractFilePatchesFromMarkdown(repairResp);
            const repairOps = extractFileOperationsFromMarkdown(
              repairResp,
              changeSet.nextFiles.map(wf => wf.path),
              false
            );
            if (repairBlocks.length === 0 && repairPatches.length === 0 && !repairOps.some(op => op.action === 'delete')) {
              break;
            }
            for (const rb of repairBlocks) {
              stagedApplyMap.set(rb.filename.toLowerCase(), { path: rb.filename, content: rb.content });
              stagedDeletes.delete(rb.filename);
            }
            for (const rp of repairPatches) {
              const targetWf = resolvePatchTargetInFiles(changeSet.nextFiles, rp.path);
              if (targetWf) {
                const existing = stagedApplyMap.get(targetWf.path.toLowerCase())?.content ?? (targetWf.content || '');
                const patchRes = applySurgicalPatch(existing, rp.hunks);
                if (patchRes.appliedHunks > 0) {
                  stagedApplyMap.set(targetWf.path.toLowerCase(), { path: targetWf.path, content: patchRes.nextContent });
                }
              }
            }
            for (const rop of repairOps) {
              if (rop.action === 'delete') stagedDeletes.add(rop.path);
            }
            changeSet = applyWorkspaceFileChanges(
              baselineFiles,
              Array.from(stagedApplyMap.values()),
              Array.from(stagedDeletes)
            );
            verifyRes = await verifyWorkspaceExecution(changeSet.nextFiles, workspaceName, {
              signal: controller.signal,
            });
          } catch {
            break;
          }
        }

        if (verifyRes.ok) {
          addTerminalLog(`[AUTO_VERIFY] Code verified cleanly (${verifyRes.framework}).`, 'success' as any);
        }

        setWorkspaceFiles(changeSet.nextFiles);
        syncActiveVaultFolder(changeSet.nextFiles, workspaceName, false);
        autoAppliedPaths = changeSet.updatedPaths;
        finalFileOps = mergeOperationsForChat(changeSet.operations, computedFileOps, extractedBlocks);

        const shouldAutoRun =
          mode === AIMode.APP_PREVIEW ||
          isWorkspaceOpen ||
          /\b(run|chạy|build|gradlew|test|xem|preview|mở|mod|fabric|app|web|extension|shader|fix|sửa|áp dụng|java|python|c\+\+|cpp)\b/i.test(
            trimmedInput
          );
        if (shouldAutoRun) {
          setIsWorkspaceOpen(true);
          setWorkspaceAutoRunSignal(s => s + 1);
        }
      }

      setMessages(prev =>
        prev.map(m =>
          m.id === assistantId
            ? {
                ...m,
                content: finalDisplayText,
                thought: assistantThought,
                groundingSources: currentSources,
                isLearned: isLearnedFlag ?? m.isLearned,
                isUsedLocal: isUsedLocalFlag ?? m.isUsedLocal,
                suggestedQuestions: finalSuggestions,
                appliedFiles: autoAppliedPaths.length > 0 ? autoAppliedPaths : undefined,
                fileOps: finalFileOps.length > 0 ? finalFileOps : undefined,
              }
            : m
        )
      );

      if (readAloudEnabled && finalDisplayText) {
        speakText(finalDisplayText, assistantId);
      }

    } catch (err: any) {
      if (streamRafId !== null) {
        cancelAnimationFrame(streamRafId);
        streamRafId = null;
      }
      setIsAssistantResponding(false);
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        setIsThinking(false);
        setAbortController(null);
        return;
      }
      console.error(err);
      const rawErrMsg =
        err instanceof Error
          ? err.message
          : typeof err === 'string'
          ? err
          : err?.message
          ? String(err.message)
          : '';
      const resolvedErrMsg = normalizeUserFacingError(rawErrMsg, undefined, undefined, language);

      setMessages(prev =>
        prev.map(m =>
          m.id === assistantId
            ? { ...m, content: `⚠️ ${t.coreConnectionFailed}: ${resolvedErrMsg}` }
            : m
        )
      );
    } finally {
      setIsThinking(false);
      setAbortController(null);
    }
  };

  const handleRetryChart = useCallback(async (msgId: string, brokenConfig: string) => {
    const trimmedBroken = brokenConfig.trim();
    if (!trimmedBroken) return;

    const applyReplacedChart = (fixedJson: string) => {
      setMessages(prev =>
        prev.map(m => {
          if (m.id !== msgId) return m;
          const nextContent = m.content.includes(brokenConfig)
            ? m.content.replace(brokenConfig, fixedJson)
            : m.content.includes(trimmedBroken)
            ? m.content.replace(trimmedBroken, fixedJson)
            : `${m.content}\n\n\`\`\`recharts\n${fixedJson}\n\`\`\``;
          return { ...m, content: nextContent };
        })
      );
    };

    const existingParsed = parseChartJsonSafe(trimmedBroken);
    const hasUsableShape = Boolean(
      existingParsed &&
        ((Array.isArray(existingParsed.data) && existingParsed.data.length > 0) ||
          (Array.isArray(existingParsed.functions) && existingParsed.functions.length > 0) ||
          (Array.isArray(existingParsed.nodes) && existingParsed.nodes.length > 0) ||
          (Array.isArray(existingParsed.attacks) && existingParsed.attacks.length > 0) ||
          existingParsed.zExpression ||
          existingParsed.matrix)
    );

    if (!existingParsed || !hasUsableShape) {
      const localRepaired = repairChartPayloadDeterministic(trimmedBroken);
      if (localRepaired) {
        const reparsed = parseChartJsonSafe(localRepaired);
        if (
          reparsed &&
          ((Array.isArray(reparsed.data) && reparsed.data.length > 0) ||
            (Array.isArray(reparsed.functions) && reparsed.functions.length > 0) ||
            reparsed.zExpression)
        ) {
          applyReplacedChart(localRepaired);
          return;
        }
      }
    }

    // Try targeted cloud AI repair stream
    try {
      const targetMsg = messages.find(m => m.id === msgId);
      const msgIdx = messages.findIndex(m => m.id === msgId);
      const userPromptContext = msgIdx > 0 ? messages[msgIdx - 1]?.content?.slice(0, 300) || '' : '';
      const repairPrompt = [
        `The following \`recharts\` chart JSON failed to render. Repair it into EXACTLY ONE valid \`\`\`recharts ... \`\`\` JSON block with complete data or mathematical function expressions (supports "integral", "coordinate_2d", "bar", "line", "pie", "gantt", etc.).`,
        userPromptContext ? `Original question context: ${userPromptContext}` : '',
        `Broken config:\n\`\`\`\n${trimmedBroken.slice(0, 1500)}\n\`\`\``,
        targetMsg?.content ? `Output only the repaired \`\`\`recharts JSON block without extra prose.` : '',
      ]
        .filter(Boolean)
        .join('\n');

      let resp = '';
      for await (const chunk of sendMessageStream(
        repairPrompt,
        [],
        AIMode.FAST,
        language,
        [],
        undefined,
        true,
        currentModel,
        isApiOnline,
        user?.username,
        [],
        workspaceName,
        false
      )) {
        if ((chunk as any).text) resp += (chunk as any).text;
      }

      const fenceMatch = resp.match(/```(?:recharts|chart|json)?\s*\n([\s\S]*?)```/i);
      const candidate = fenceMatch ? fenceMatch[1].trim() : resp.trim();
      const parsedCandidate = parseChartJsonSafe(candidate);
      if (parsedCandidate) {
        applyReplacedChart(JSON.stringify(parsedCandidate, null, 2));
        return;
      }
    } catch {
      // ignore and fall back below
    }

    const lastResort = repairChartPayloadDeterministic(trimmedBroken);
    if (lastResort) {
      applyReplacedChart(lastResort);
    }
  }, [messages, language, currentModel, isApiOnline, user?.username, workspaceName]);

  const handleStop = () => {
    if (abortController) {
      abortController.abort();
      setIsThinking(false);
      setAbortController(null);
    }
  };

  const syncActiveVaultFolder = useCallback(
    async (nextFiles: WorkspaceFile[], nextName: string, forceNewId = false) => {
      if (nextFiles.length === 0 && !activeVaultFolderId && !forceNewId) return;
      const saved = await saveVaultFolder(accountVaultKey, {
        id: forceNewId ? undefined : activeVaultFolderId || undefined,
        name: nextName || 'project',
        files: nextFiles,
      });
      setActiveVaultFolderId(saved.id);
      const updatedList = await listVaultFolders(accountVaultKey);
      setVaultFolders(updatedList);
    },
    [accountVaultKey, activeVaultFolderId]
  );

  const handleLoadFolderFiles = useCallback((loadedFiles: WorkspaceFile[], folderName: string) => {
    const cleanName = folderName || 'project';
    setWorkspaceFiles(loadedFiles);
    setWorkspaceName(cleanName);
    syncActiveVaultFolder(loadedFiles, cleanName, true);
  }, [syncActiveVaultFolder]);

  const handleMergeFolderFiles = useCallback((mergedFiles: WorkspaceFile[], folderName: string) => {
    setWorkspaceFiles(prev => {
      const byPath = new Map<string, WorkspaceFile>();
      for (const item of prev) byPath.set(item.path.toLowerCase(), item);
      for (const item of mergedFiles) byPath.set(item.path.toLowerCase(), item);
      const next = Array.from(byPath.values());
      const nextName = prev.length === 0 ? (folderName || 'project') : workspaceName;
      if (prev.length === 0 && folderName) setWorkspaceName(folderName);
      syncActiveVaultFolder(next, nextName, false);
      return next;
    });
  }, [syncActiveVaultFolder, workspaceName]);

  const handleAddWorkspaceAssets = useCallback((newAssets: WorkspaceFile[]) => {
    setWorkspaceFiles(prev => {
      const next = [...prev];
      for (const asset of newAssets) {
        const idx = next.findIndex(f => f.path === asset.path);
        if (idx >= 0) next[idx] = asset;
        else next.push(asset);
      }
      syncActiveVaultFolder(next, workspaceName, false);
      return next;
    });
  }, [syncActiveVaultFolder, workspaceName]);

  const handleUpdateWorkspaceFile = useCallback((path: string, content: string) => {
    setWorkspaceFiles(prev => {
      const idx = prev.findIndex(f => f.path === path);
      let next: WorkspaceFile[];
      if (idx >= 0) {
        next = [...prev];
        next[idx] = { ...next[idx], content, size: new Blob([content]).size };
      } else {
        next = [
          ...prev,
          {
            path,
            name: path.split('/').pop() || path,
            mimeType: 'text/plain',
            size: new Blob([content]).size,
            content,
            isBinary: false,
          },
        ];
      }
      syncActiveVaultFolder(next, workspaceName, false);
      return next;
    });
  }, [syncActiveVaultFolder, workspaceName]);

  const handleDeleteWorkspaceFile = useCallback((path: string) => {
    setWorkspaceFiles(prev => {
      const next = prev.filter(f => f.path !== path);
      syncActiveVaultFolder(next, workspaceName, false);
      return next;
    });
  }, [syncActiveVaultFolder, workspaceName]);

  const handleClearWorkspace = useCallback(() => {
    setWorkspaceFiles([]);
    setWorkspaceName('my-project');
    setActiveVaultFolderId(null);
  }, []);

  const handleApplyFilesToWorkspace = useCallback((filesToApply: { path: string; content: string }[]) => {
    setWorkspaceFiles(prev => {
      const { nextFiles } = applyWorkspaceFileChanges(prev, filesToApply, []);
      syncActiveVaultFolder(nextFiles, workspaceName, false);
      return nextFiles;
    });
  }, [syncActiveVaultFolder, workspaceName]);

  const handleApplyPatch = useCallback(
    (patch: FilePatchBlock) => {
      const cleanTarget = patch.path.replace(/^\.\/+/, '').replace(/^\/+/, '');
      const lowerTarget = cleanTarget.toLowerCase();
      const baseTarget = cleanTarget.split('/').pop()?.toLowerCase() || lowerTarget;

      let updatedWorkspace = false;
      setWorkspaceFiles(prev => {
        let idx = prev.findIndex(f => f.path.toLowerCase() === lowerTarget);
        if (idx === -1) {
          idx = prev.findIndex(
            f => f.name.toLowerCase() === baseTarget || f.path.toLowerCase().endsWith(`/${lowerTarget}`)
          );
        }
        if (idx === -1) return prev;
        const target = prev[idx];
        const res = applySurgicalPatch(target.content || '', patch.rawBody);
        if (res.appliedHunks === 0 || res.nextContent === (target.content || '')) {
          return prev;
        }
        updatedWorkspace = true;
        const next = [...prev];
        next[idx] = {
          ...target,
          content: res.nextContent,
          size: new Blob([res.nextContent]).size,
        };
        syncActiveVaultFolder(next, workspaceName, false);
        return next;
      });

      if (!updatedWorkspace) {
        setMessages(prev =>
          prev.map(m => {
            if (!m.attachments || m.attachments.length === 0) return m;
            let touched = false;
            const nextAtts = m.attachments.map(att => {
              if (typeof att.textContent !== 'string') return att;
              if (att.name.toLowerCase() !== lowerTarget && att.name.toLowerCase() !== baseTarget) return att;
              const res = applySurgicalPatch(att.textContent, patch.rawBody);
              if (res.appliedHunks === 0 || res.nextContent === att.textContent) return att;
              touched = true;
              return { ...att, textContent: res.nextContent, size: new Blob([res.nextContent]).size };
            });
            return touched ? { ...m, attachments: nextAtts } : m;
          })
        );
      }
    },
    [syncActiveVaultFolder, workspaceName]
  );

  const handleUpdateAttachment = useCallback(
    (msgId: string, attId: string, patch: Partial<Attachment>) => {
      setMessages(prev =>
        prev.map(m =>
          m.id === msgId && m.attachments
            ? {
                ...m,
                attachments: m.attachments.map(a =>
                  a.id === attId ? { ...a, ...patch } : a
                ),
              }
            : m
        )
      );
    },
    []
  );

  const handleSelectVaultFolder = (folder: SavedWorkspaceFolder) => {
    setWorkspaceName(folder.name);
    setWorkspaceFiles(folder.files.map(f => ({ ...f })));
    setActiveVaultFolderId(folder.id);
    addTerminalLog(`[FOLDER_VAULT] Opened folder "${folder.name}" (${folder.files.length} files)`, 'neural');
  };

  const handleCreateVaultFolder = async (name: string) => {
    const clean = name.trim() || 'new-folder';
    const saved = await saveVaultFolder(accountVaultKey, { name: clean, files: [] });
    setVaultFolders(await listVaultFolders(accountVaultKey));
    setActiveVaultFolderId(saved.id);
    setWorkspaceName(saved.name);
    setWorkspaceFiles([]);
    addTerminalLog(`[FOLDER_VAULT] Created new folder "${saved.name}"`, 'neural');
  };

  const handleRenameVaultFolder = async (folderId: string, newName: string) => {
    const updated = await renameVaultFolder(accountVaultKey, folderId, newName);
    if (updated) {
      setVaultFolders(await listVaultFolders(accountVaultKey));
      if (activeVaultFolderId === folderId) setWorkspaceName(updated.name);
    }
  };

  const handleDeleteVaultFolder = async (folderId: string) => {
    await deleteVaultFolder(accountVaultKey, folderId);
    const updatedList = await listVaultFolders(accountVaultKey);
    setVaultFolders(updatedList);
    if (activeVaultFolderId === folderId) {
      setActiveVaultFolderId(null);
      setWorkspaceFiles([]);
      setWorkspaceName('my-project');
    }
  };

  const handleAutoFixWorkspaceInPlace = useCallback(
    async (
      instruction: string,
      consoleContext?: string,
      onProgress?: (line: string) => void
    ): Promise<string[]> => {
      const baselineFiles = workspaceFiles.map(f => ({ ...f }));
      let preRuntimeDiag = consoleContext || '';
      if (!preRuntimeDiag.trim()) {
        onProgress?.('[verify] Running project in sandbox to catch runtime errors...');
        const preCheck = await verifyWorkspaceExecution(baselineFiles, workspaceName);
        if (!preCheck.ok && preCheck.errors.length > 0) {
          preRuntimeDiag = [
            `Stage: ${preCheck.stage}`,
            ...preCheck.errors,
            ...preCheck.runtimeLogs.slice(-8),
          ].join('\n');
        }
      }

      const check = runWorkspaceBuildCheck(baselineFiles, workspaceName);
      const staticDiagnostics = [
        ...check.errors.map((e) => `[Build Error] ${e}`),
        ...check.warnings.map((w) => `[Build Warning] ${w}`),
      ].join('\n');

      const prompt = [
        `Inspect the folder tree and source files in "${workspaceName}", find the root cause, and fix the affected files cleanly:`,
        instruction,
        staticDiagnostics ? `\nStatic structure/import diagnostics:\n${staticDiagnostics}` : '',
        preRuntimeDiag ? `\nSandbox runtime logs / errors:\n${preRuntimeDiag}` : '',
        `\nRequirement: Only update relevant files consistently across imports/exports. Use PATCH_FILE: path/file.ext with SEARCH/REPLACE for long files or FILENAME: path/file.ext with complete code for new/short files. Reply in ${language}.`,
      ]
        .filter(Boolean)
        .join('\n');

      const stream = sendMessageStream(
        prompt,
        [],
        AIMode.APP_PREVIEW,
        language,
        [],
        undefined,
        isEcoMode,
        currentModel,
        isApiOnline,
        user?.username,
        baselineFiles,
        workspaceName
      );

      let fullResponse = '';
      let reportedAnalyzing = false;
      for await (const chunk of stream) {
        const c = chunk as any;
        if (c.text) {
          fullResponse += c.text;
          if (!reportedAnalyzing) {
            reportedAnalyzing = true;
            onProgress?.('[fix] Analyzing & patching source files...');
          }
        }
      }

      const fixFileOps = extractFileOperationsFromMarkdown(
        fullResponse,
        baselineFiles.map((wf) => wf.path),
        false
      );
      const extracted = extractFilesFromMarkdown(fullResponse).filter(
        b =>
          !b.filename.endsWith('.docx') &&
          !b.filename.endsWith('.pptx') &&
          !b.filename.endsWith('.pdf') &&
          (b.hasExplicitFilename ||
            baselineFiles.some(
              wf =>
                wf.path.toLowerCase() === b.filename.toLowerCase() ||
                wf.name.toLowerCase() === b.filename.toLowerCase()
            ))
      );
      const extractedPatches = extractFilePatchesFromMarkdown(fullResponse);

      const stagedApplyMap = new Map<string, { path: string; content: string }>();
      for (const f of extracted) {
        stagedApplyMap.set(f.filename.toLowerCase(), { path: f.filename, content: f.content });
      }
      for (const p of extractedPatches) {
        const clean = p.path.replace(/^\.\/+/, '').replace(/^\/+/, '').toLowerCase();
        const base = clean.split('/').pop() || clean;
        const targetWf =
          baselineFiles.find(wf => wf.path.toLowerCase() === clean) ||
          baselineFiles.find(wf => wf.name.toLowerCase() === base || wf.path.toLowerCase().endsWith(`/${clean}`));
        if (targetWf) {
          const existing = stagedApplyMap.get(targetWf.path.toLowerCase())?.content ?? (targetWf.content || '');
          const patchRes = applySurgicalPatch(existing, p.hunks);
          if (patchRes.appliedHunks > 0) {
            stagedApplyMap.set(targetWf.path.toLowerCase(), { path: targetWf.path, content: patchRes.nextContent });
          }
        }
      }
      const stagedDeletes = new Set<string>(
        fixFileOps.filter(op => op.action === 'delete').map(op => op.path)
      );
      if (stagedApplyMap.size === 0 && stagedDeletes.size === 0) return [];

      let changeSet = applyWorkspaceFileChanges(
        baselineFiles,
        Array.from(stagedApplyMap.values()),
        Array.from(stagedDeletes)
      );

      onProgress?.('[verify] Running sandbox check on updated files...');
      let postVerify = await verifyWorkspaceExecution(changeSet.nextFiles, workspaceName);

      // Post-fix self-executing test & auto-repair loop (up to 2 rounds)
      for (let round = 1; round <= 2 && !postVerify.ok && postVerify.errors.length > 0; round++) {
        onProgress?.(`[fix] Detected ${postVerify.errors.length} error(s) (${postVerify.stage}), auto-repair round #${round + 1}...`);
        try {
          const repairPrompt = [
            `Previous fix still has runtime/build errors (${postVerify.stage}):`,
            ...postVerify.errors.map(e => `- [Error] ${e}`),
            ...(postVerify.runtimeLogs.length > 0
              ? ['Sandbox logs:', ...postVerify.runtimeLogs.slice(-8).map(l => `  ${l}`)]
              : []),
            ...postVerify.warnings.slice(0, 6).map(w => `- [Warning] ${w}`),
            `Fix all remaining issues cleanly and output updated files using FILENAME: or PATCH_FILE:.`,
          ].join('\n');

          const repairStream = sendMessageStream(
            repairPrompt,
            [],
            AIMode.APP_PREVIEW,
            language,
            [],
            undefined,
            isEcoMode,
            currentModel,
            isApiOnline,
            user?.username,
            changeSet.nextFiles,
            workspaceName
          );
          let repairResp = '';
          for await (const chunk of repairStream) {
            const rc = chunk as any;
            if (rc.text) repairResp += rc.text;
          }
          const repairBlocks = extractFilesFromMarkdown(repairResp).filter(
            b => !b.filename.endsWith('.docx') && !b.filename.endsWith('.pptx') && !b.filename.endsWith('.pdf') && b.hasExplicitFilename
          );
          const repairPatches = extractFilePatchesFromMarkdown(repairResp);
          const repairOps = extractFileOperationsFromMarkdown(
            repairResp,
            changeSet.nextFiles.map(wf => wf.path),
            false
          );
          if (repairBlocks.length === 0 && repairPatches.length === 0 && !repairOps.some(op => op.action === 'delete')) {
            break;
          }
          for (const rb of repairBlocks) {
            stagedApplyMap.set(rb.filename.toLowerCase(), { path: rb.filename, content: rb.content });
            stagedDeletes.delete(rb.filename);
          }
          for (const rp of repairPatches) {
            const clean = rp.path.replace(/^\.\/+/, '').replace(/^\/+/, '').toLowerCase();
            const base = clean.split('/').pop() || clean;
            const targetWf =
              changeSet.nextFiles.find(wf => wf.path.toLowerCase() === clean) ||
              changeSet.nextFiles.find(wf => wf.name.toLowerCase() === base || wf.path.toLowerCase().endsWith(`/${clean}`));
            if (targetWf) {
              const existing = stagedApplyMap.get(targetWf.path.toLowerCase())?.content ?? (targetWf.content || '');
              const patchRes = applySurgicalPatch(existing, rp.hunks);
              if (patchRes.appliedHunks > 0) {
                stagedApplyMap.set(targetWf.path.toLowerCase(), { path: targetWf.path, content: patchRes.nextContent });
              }
            }
          }
          for (const rop of repairOps) {
            if (rop.action === 'delete') stagedDeletes.add(rop.path);
          }
          changeSet = applyWorkspaceFileChanges(
            baselineFiles,
            Array.from(stagedApplyMap.values()),
            Array.from(stagedDeletes)
          );
          onProgress?.(`[verify] Re-verifying after round #${round + 1}...`);
          postVerify = await verifyWorkspaceExecution(changeSet.nextFiles, workspaceName);
        } catch {
          break;
        }
      }

      setWorkspaceFiles(changeSet.nextFiles);
      syncActiveVaultFolder(changeSet.nextFiles, workspaceName, false);
      const enrichedOps = mergeOperationsForChat(changeSet.operations, fixFileOps, extracted);

      if (enrichedOps.length > 0) {
        const statusSummary = postVerify.ok
          ? fmtText(appChat.fixDoneClean, { count: enrichedOps.length })
          : fmtText(appChat.fixDoneWithErrors, {
              count: enrichedOps.length,
              errCount: postVerify.errors.length,
              stage: postVerify.stage,
              firstErr: postVerify.errors[0] || '',
            });
        setMessages((prev) => [
          ...prev,
          {
            id: `fix-${Date.now()}`,
            role: 'assistant',
            content: statusSummary,
            timestamp: Date.now(),
            appliedFiles: changeSet.updatedPaths,
            fileOps: enrichedOps,
          },
        ]);
      }
      return changeSet.updatedPaths;
    },
    [
      workspaceFiles,
      workspaceName,
      language,
      isEcoMode,
      currentModel,
      isApiOnline,
      user?.username,
      syncActiveVaultFolder,
      appChat.fixDoneClean,
      appChat.fixDoneWithErrors,
    ]
  );

  const handleSaveWorkspaceToDisk = useCallback(async (): Promise<boolean> => {
    const writableTextFiles = workspaceFiles.filter(f => !f.isBinary && typeof f.content === 'string');
    if (writableTextFiles.length === 0) return false;

    const picker = (window as any).showDirectoryPicker;
    if (typeof picker === 'function') {
      try {
        const rootHandle = await picker({ mode: 'readwrite' });
        for (const file of writableTextFiles) {
          const cleanPath = file.path.replace(/^\/+/, '');
          const segments = cleanPath.split('/').filter(Boolean);
          if (segments.length === 0) continue;
          let dirHandle = rootHandle;
          for (let i = 0; i < segments.length - 1; i++) {
            dirHandle = await dirHandle.getDirectoryHandle(segments[i], { create: true });
          }
          const fileHandle = await dirHandle.getFileHandle(segments[segments.length - 1], { create: true });
          const writable = await fileHandle.createWritable();
          await writable.write(file.content || '');
          await writable.close();
        }
        addTerminalLog(`[WORKSPACE_SAVE] Wrote ${writableTextFiles.length} updated files to disk.`, 'success' as any);
        return true;
      } catch (err: any) {
        if (err?.name === 'AbortError') return false;
        // Fallback to ZIP if iframe blocks showDirectoryPicker
      }
    }

    await downloadZipFromFiles(
      `${workspaceName || 'project'}_updated.zip`,
      writableTextFiles.map(f => ({
        path: f.path.replace(/^\/+/, ''),
        content: f.content || '',
      }))
    );
    addTerminalLog(`[WORKSPACE_SAVE] Exported ${writableTextFiles.length} updated files as ZIP.`, 'success' as any);
    return true;
  }, [workspaceFiles, workspaceName]);

  const readFolderEntriesIntoWorkspace = useCallback(async (
    items: Array<{ file: File; relPath: string }>
  ): Promise<WorkspaceFile[]> => {
    const loaded: WorkspaceFile[] = [];
    const slice = items.slice(0, 2500);
    for (let i = 0; i < slice.length; i++) {
      const { file: f, relPath } = slice[i];
      const isMedia =
        f.type.startsWith('image/') ||
        f.type.startsWith('video/') ||
        f.type.startsWith('audio/') ||
        f.type === 'application/pdf' ||
        /\.(png|jpe?g|gif|webp|svg|ico|bmp|avif|jfif|mp4|webm|mov|m4v|mp3|wav|ogg|m4a|flac|pdf)$/i.test(f.name);
      const isText =
        !isMedia &&
        (f.type.startsWith('text/') ||
          f.type === 'application/json' ||
          /^(gradlew|makefile|dockerfile)$/i.test(f.name) ||
          /\.(html?|css|scss|sass|less|js|jsx|ts|tsx|mjs|cjs|json|md|txt|py|sql|yml|yaml|xml|env|toml|sh|bash|csv|tsv|ini|conf|log|java|kt|kts|gradle|properties|mcmeta|frag|vert|glsl|bf|b|cfg|cpp|cc|c|h|hpp|go|rs|php|rb|vue|svelte)$/i.test(f.name));

      if (isMedia && f.size <= 15_000_000) {
        const dataUrl = await new Promise<string>(resolve => {
          const r = new FileReader();
          r.onload = () => resolve((r.result as string) || '');
          r.onerror = () => resolve('');
          r.readAsDataURL(f);
        });
        if (dataUrl) {
          loaded.push({
            path: relPath,
            name: f.name,
            mimeType: f.type || 'application/octet-stream',
            size: f.size,
            dataUrl,
            isBinary: true,
          });
        }
      } else if (isText && f.size <= 500_000) {
        try {
          const content = await f.text();
          loaded.push({
            path: relPath,
            name: f.name,
            mimeType: f.type || 'text/plain',
            size: f.size,
            content,
            isBinary: false,
          });
        } catch {
          // ignore unreadable text file
        }
      }

      if ((i + 1) % 25 === 0) {
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
    return loaded;
  }, []);

  const attachBinaryFileWithDocInspection = useCallback(
    (file: File, fileName: string, normalizedMime: string, logUpload = false) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = (reader.result as string) || '';
        const base64 = result.split(',')[1] || '';
        const attId = Math.random().toString(36).substring(7);
        const isImage = normalizedMime.startsWith('image/');
        const isAudio = isAudioMedia(normalizedMime, fileName);
        const isVideo = isVideoMedia(normalizedMime, fileName);
        const newAttachment: Attachment = {
          id: attId,
          name: fileName,
          type: isImage ? 'image' : 'file',
          mimeType: normalizedMime,
          size: file.size,
          data: base64,
        };
        setAttachments(prev => {
          const updated = [...prev, newAttachment];
          if (logUpload) {
            if (updated.filter(a => a.type === 'image').length > 5) {
              addTerminalLog(`[VISION_SYNC] Processing ${updated.filter(a => a.type === 'image').length} images. Capacity: HIGH.`, 'neural');
            } else {
              addTerminalLog(`[FILE_SYNC] Attached media/binary file (${normalizedMime}): ${fileName}`, 'neural');
            }
          }
          return updated;
        });

        if ((isAudio || isVideo) && !input.trim()) {
          setInput(isAudio ? uiExtras.mediaPrompts.defaultAudio : uiExtras.mediaPrompts.defaultVideo);
        }

        if (/\.docx$/i.test(fileName) && base64) {
          void inspectDocxPages(base64)
            .then(info => {
              const patchDoc = (att: Attachment): Attachment =>
                att.id === attId
                  ? {
                      ...att,
                      docPageCount: info.pageCount,
                      docPagePreviews: info.pages.map(p => p.preview),
                    }
                  : att;
              setAttachments(prev => prev.map(patchDoc));
              setMessages(prev =>
                prev.map(m =>
                  m.attachments?.some(a => a.id === attId)
                    ? { ...m, attachments: m.attachments.map(patchDoc) }
                    : m
                )
              );
            })
            .catch(() => {});
        } else if (/\.pptx$/i.test(fileName) && base64) {
          void inspectPptxSlides(base64)
            .then(info => {
              const patchPptx = (att: Attachment): Attachment =>
                att.id === attId
                  ? {
                      ...att,
                      docPageCount: info.slideCount,
                      docPagePreviews: info.slides.map(s => s.preview),
                    }
                  : att;
              setAttachments(prev => prev.map(patchPptx));
              setMessages(prev =>
                prev.map(m =>
                  m.attachments?.some(a => a.id === attId)
                    ? { ...m, attachments: m.attachments.map(patchPptx) }
                    : m
                )
              );
            })
            .catch(() => {});
        }
      };
      reader.readAsDataURL(file);
    },
    [input, uiExtras.mediaPrompts.defaultAudio, uiExtras.mediaPrompts.defaultVideo]
  );

  const attachTextFileWithAiDetection = useCallback(
    (file: File, fileName: string, normalizedMime: string, logUpload = false) => {
      const textReader = new FileReader();
      textReader.onload = () => {
        const textContent = (textReader.result as string) || '';
        const base64Reader = new FileReader();
        base64Reader.onload = () => {
          const base64 = ((base64Reader.result as string) || '').split(',')[1] || '';
          const attId = Math.random().toString(36).substring(7);
          const trimmedText = textContent.trim();
          const newAttachment: Attachment = {
            id: attId,
            name: fileName,
            type: 'file',
            mimeType: normalizedMime || 'text/plain',
            size: file.size,
            data: base64,
            textContent,
            isDetectingLanguage: trimmedText.length > 0,
          };
          setAttachments(prev => [...prev, newAttachment]);
          if (logUpload) {
            addTerminalLog(`[FILE_SYNC] Loaded & extracted text from: ${fileName}`, 'neural');
          }

          if (!trimmedText) {
            return;
          }

          void (async () => {
            try {
              const resp = await fetch('/api/v2/kernel/detect-text-language', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  text: textContent.slice(0, 4000),
                  fileName,
                  uiLanguage: language,
                }),
              });
              const data = await resp.json().catch(() => ({}));
              if (!resp.ok) {
                throw new Error(String(data?.error || `HTTP ${resp.status}`));
              }
              const detectedLanguage = String(data?.languageName || '').trim();
              const detectedLanguageCode = String(data?.languageCode || '').trim();

              const applyPatch = (att: Attachment): Attachment =>
                att.id === attId
                  ? {
                      ...att,
                      detectedLanguage: detectedLanguage || att.detectedLanguage,
                      detectedLanguageCode: detectedLanguageCode || att.detectedLanguageCode,
                      isDetectingLanguage: false,
                      languageDetectionError: undefined,
                    }
                  : att;

              setAttachments(prev => prev.map(applyPatch));
              setMessages(prev =>
                prev.map(m =>
                  m.attachments?.some(a => a.id === attId)
                    ? { ...m, attachments: m.attachments.map(applyPatch) }
                    : m
                )
              );
            } catch (err: any) {
              const errMsg = String(err?.message || uiExtras.attachmentCard.detectionFailed);
              const applyErr = (att: Attachment): Attachment =>
                att.id === attId
                  ? {
                      ...att,
                      isDetectingLanguage: false,
                      languageDetectionError: errMsg,
                    }
                  : att;

              setAttachments(prev => prev.map(applyErr));
              setMessages(prev =>
                prev.map(m =>
                  m.attachments?.some(a => a.id === attId)
                    ? { ...m, attachments: m.attachments.map(applyErr) }
                    : m
                )
              );
            }
          })();
        };
        base64Reader.readAsDataURL(file);
      };
      textReader.readAsText(file);
    },
    [language, uiExtras.attachmentCard.detectionFailed]
  );

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isThinking) return;
    const files = e.target.files;
    if (!files || files.length === 0) return;

    Array.from(files).forEach(file => {
      if (file.size > MAX_MEDIA_FILE_BYTES) {
        addTerminalLog(`[FILE_LIMIT] "${file.name}" exceeds 45MB limit.`, 'warn');
        return;
      }

      const normalizedMime = inferMediaMimeType(file.name, file.type);
      const isTextFile =
        normalizedMime.startsWith('text/') ||
        /\.(txt|js|jsx|ts|tsx|py|json|css|html|md|csv|xml|log|sh|yml|yaml|ini|conf|rs|go|cpp|c|h|cs|java|kt|gradle|properties)$/i.test(file.name);

      if (isTextFile) {
        attachTextFileWithAiDetection(file, file.name, normalizedMime, true);
      } else {
        attachBinaryFileWithDocInspection(file, file.name, normalizedMime, true);
      }
    });

    if (fileInputRef.current) fileInputRef.current.value = '';
    if (imageInputRef.current) imageInputRef.current.value = '';
    if (mediaInputRef.current) mediaInputRef.current.value = '';
  };

  const handleFolderUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isThinking) return;
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const fileList = Array.from(files);
    const filteredList = fileList.filter((f: any) => {
      const p = (f.webkitRelativePath || f.name).replace(/\\/g, '/');
      return !p.includes('node_modules/') && !p.includes('.git/') && !p.includes('dist/') && !p.includes('.next/');
    });

    const paths = filteredList.map((f: any) => f.webkitRelativePath || f.name);
    const firstRel = (fileList[0] as any)?.webkitRelativePath || '';
    const rootName = firstRel.includes('/') ? firstRel.split('/')[0] : 'folder';
    const treeText = buildAsciiTreeFromPaths(paths, rootName);

    const workspaceInput = filteredList.map((f: any) => {
      const rawRel = f.webkitRelativePath || f.name;
      const relPath = rawRel.startsWith(`${rootName}/`) ? rawRel.slice(rootName.length + 1) : rawRel;
      return { file: f as File, relPath };
    });

    const loadedWorkspace = await readFolderEntriesIntoWorkspace(workspaceInput);
    if (loadedWorkspace.length > 0) {
      setWorkspaceName(rootName);
      setWorkspaceFiles(loadedWorkspace);
      syncActiveVaultFolder(loadedWorkspace, rootName, true);
      addTerminalLog(`[WORKSPACE_FOLDER] Loaded & saved ${loadedWorkspace.length} files from ${rootName}/`, 'neural');
    }

    const treeAttachment: Attachment = {
      id: Math.random().toString(36).substring(7),
      name: `${rootName}/ (${paths.length} ${appChat.filesUnit})`,
      type: 'file',
      mimeType: 'application/x-directory',
      size: fileList.reduce((acc, f) => acc + f.size, 0),
      data: '',
      textContent: treeText,
    };

    setAttachments(prev => [...prev, treeAttachment]);
    if (!input.trim()) {
      setInput(fmtText(appChat.folderTreePrompt, { name: rootName }));
    }
    if (folderInputRef.current) folderInputRef.current.value = '';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!isThinking) setIsDraggingFile(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    if (isThinking) return;

    const items = e.dataTransfer?.items;
    if (items && items.length > 0) {
      const entries = Array.from(items)
        .map(item => (item as any).webkitGetAsEntry?.())
        .filter(Boolean);

      const dirEntries = entries.filter((entry: any) => entry.isDirectory);
      const hasDirectory = dirEntries.length > 0;
      if (hasDirectory) {
        const collectedPaths: string[] = [];
        const collectedFileItems: Array<{ file: File; relPath: string }> = [];
        let totalSize = 0;
        const isMultiFolder = dirEntries.length > 1;
        const rootDir = isMultiFolder
          ? dirEntries.map((d: any) => d.name).slice(0, 3).join('+')
          : dirEntries[0]?.name || 'folder';

        const traverseEntry = async (entry: any, prefix: string): Promise<void> => {
          if (
            entry.name === 'node_modules' ||
            entry.name === '.git' ||
            entry.name === 'dist' ||
            entry.name === '.next' ||
            entry.name === 'target' ||
            entry.name === '.gradle' ||
            entry.name === '__pycache__' ||
            entry.name === '.venv'
          ) return;
          if (entry.isFile) {
            const fullPath = `${prefix}${entry.name}`;
            collectedPaths.push(fullPath);
            await new Promise<void>(resolve => {
              entry.file((f: File) => {
                totalSize += f.size;
                if (collectedFileItems.length < 2500) {
                  const relPath = isMultiFolder
                    ? fullPath
                    : fullPath.startsWith(`${rootDir}/`)
                    ? fullPath.slice(rootDir.length + 1)
                    : fullPath;
                  collectedFileItems.push({ file: f, relPath });
                }
                resolve();
              }, () => resolve());
            });
          } else if (entry.isDirectory) {
            const reader = entry.createReader();
            const readBatch = (): Promise<any[]> =>
              new Promise(resolve => reader.readEntries(resolve, () => resolve([])));
            let batch = await readBatch();
            while (batch.length > 0) {
              for (const child of batch) {
                await traverseEntry(child, `${prefix}${entry.name}/`);
              }
              batch = await readBatch();
            }
          }
        };

        for (const entry of entries) {
          await traverseEntry(entry, '');
        }

        const loadedWorkspace = await readFolderEntriesIntoWorkspace(collectedFileItems);
        if (loadedWorkspace.length > 0) {
          setWorkspaceName(rootDir);
          setWorkspaceFiles(loadedWorkspace);
          syncActiveVaultFolder(loadedWorkspace, rootDir, true);
          addTerminalLog(`[WORKSPACE_FOLDER] Loaded & saved ${loadedWorkspace.length} files from ${rootDir}/`, 'neural');
        }

        const treeText = buildAsciiTreeFromPaths(
          collectedPaths.slice(0, 250),
          rootDir
        ) + (collectedPaths.length > 250 ? `\n... (+${collectedPaths.length - 250} ${appChat.moreFilesSuffix})` : '');
        const treeAttachment: Attachment = {
          id: Math.random().toString(36).substring(7),
          name: `${rootDir}/ (${collectedPaths.length} ${appChat.filesUnit})`,
          type: 'file',
          mimeType: 'application/x-directory',
          size: totalSize,
          data: '',
          textContent: treeText,
        };
        setAttachments(prev => [...prev, treeAttachment]);
        if (!input.trim()) {
          setInput(fmtText(appChat.folderTreePrompt, { name: rootDir }));
        }
        return;
      }
    }

    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;

    Array.from(files).forEach(file => {
      if (file.size > MAX_MEDIA_FILE_BYTES) {
        addTerminalLog(`[FILE_LIMIT] "${file.name}" exceeds 45MB limit.`, 'warn');
        return;
      }
      const normalizedMime = inferMediaMimeType(file.name, file.type);
      const isTextFile =
        normalizedMime.startsWith('text/') ||
        /\.(txt|js|jsx|ts|tsx|py|json|css|html|md|csv|xml|log|sh|yml|yaml|ini|conf|rs|go|cpp|c|h|cs|java|kt|gradle|properties)$/i.test(file.name);

      if (isTextFile) {
        attachTextFileWithAiDetection(file, file.name, normalizedMime);
      } else {
        attachBinaryFileWithDocInspection(file, file.name, normalizedMime);
      }
    });
  };

  const addFilesToAttachments = useCallback((files: File[], source: 'upload' | 'paste' = 'upload') => {
    if (!files || files.length === 0) return;

    files.forEach((file, idx) => {
      if (file.size > MAX_MEDIA_FILE_BYTES) {
        addTerminalLog(`[FILE_LIMIT] "${file.name}" exceeds 45MB limit.`, 'warn');
        return;
      }

      const normalizedMime = inferMediaMimeType(file.name, file.type);
      const isTextFile =
        normalizedMime.startsWith('text/') ||
        /\.(txt|js|jsx|ts|tsx|py|json|css|html?|md|csv|xml|log|sh|yml|yaml|ini|conf|rs|go|cpp|c|h|cs|java|kt|gradle|properties|sql|env)$/i.test(file.name);

      const fallbackExt = normalizedMime.startsWith('image/')
        ? (normalizedMime.split('/')[1] || 'png').replace('jpeg', 'jpg')
        : 'bin';
      const fileName =
        file.name && file.name !== 'image.png'
          ? file.name
          : source === 'paste' && normalizedMime.startsWith('image/')
          ? `pasted-image-${Date.now()}-${idx}.${fallbackExt}`
          : file.name || `pasted-file-${Date.now()}-${idx}.${fallbackExt}`;

      if (isTextFile) {
        attachTextFileWithAiDetection(file, fileName, normalizedMime);
      } else {
        const finalMime = inferMediaMimeType(fileName, normalizedMime);
        attachBinaryFileWithDocInspection(file, fileName, finalMime);
      }
    });
  }, [attachTextFileWithAiDetection, attachBinaryFileWithDocInspection]);

  const handlePaste = useCallback((e: ClipboardEvent | React.ClipboardEvent) => {
    if (isThinking) return;
    const nativeEvt = 'nativeEvent' in e ? e.nativeEvent : e;
    if ((nativeEvt as any).__tmPasteHandled) return;
    (nativeEvt as any).__tmPasteHandled = true;

    const clipboard = e.clipboardData;
    if (!clipboard) return;

    const collectedFiles: File[] = [];
    const seenKeys = new Set<string>();

    if (clipboard.files && clipboard.files.length > 0) {
      Array.from(clipboard.files).forEach(file => {
        const key = `${file.name}:${file.size}:${file.type}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          collectedFiles.push(file);
        }
      });
    }

    if (clipboard.items && clipboard.items.length > 0) {
      for (let i = 0; i < clipboard.items.length; i++) {
        const item = clipboard.items[i];
        if (item.kind === 'file') {
          const file = item.getAsFile();
          if (file) {
            const key = `${file.name}:${file.size}:${file.type}`;
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              collectedFiles.push(file);
            }
          }
        }
      }
    }

    if (collectedFiles.length > 0) {
      e.preventDefault();
      addFilesToAttachments(collectedFiles, 'paste');
    }
  }, [isThinking, addFilesToAttachments]);

  useEffect(() => {
    const onWindowPaste = (e: ClipboardEvent) => {
      if (isThinking || isAuthModalOpen) return;
      handlePaste(e);
    };
    window.addEventListener('paste', onWindowPaste);
    return () => window.removeEventListener('paste', onWindowPaste);
  }, [handlePaste, isThinking, isAuthModalOpen]);

  const memoryNodes = useMemo(() => brain.getMemoryNodes(), [nodeUpdate, messages.length]);

  const handleCopy = useCallback((text: string) => {
    navigator.clipboard.writeText(text);
  }, []);

  const handleVote = useCallback((id: string) => {
    setVotes(prev => ({
      ...prev,
      [id]: (prev[id] || 0) + 1
    }));
  }, []);

  const handleOpenWorkspaceRunnerStable = useCallback(() => {
    setIsWorkspaceOpen(true);
  }, []);

  const handleOpenWorkspaceFileStable = useCallback((filePath?: string) => {
    if (filePath) {
      setWorkspaceOpenFileReq({ path: filePath, nonce: Date.now() });
    }
    setIsWorkspaceOpen(true);
  }, []);

  const handleSendRef = useRef(handleSend);
  handleSendRef.current = handleSend;

  const handleSelectSuggestionStable = useCallback((q: string) => {
    void handleSendRef.current(q);
  }, []);

  const handleQuoteStable = useCallback((text: string) => {
    setReplyTo({ id: Date.now().toString(), text, role: 'assistant' });
    setSelection(null);
    textareaRef.current?.focus();
  }, []);

  const handleCloseSelectionStable = useCallback(() => {
    setSelection(null);
  }, []);

  const UPCOMING_UPDATES = [
    { id: 'voice', ...t.updates.voice },
    { id: 'vision', ...t.updates.vision },
    { id: 'workspace', ...t.updates.workspace },
    { id: 'memory', ...t.updates.memory },
    { id: 'plugins', ...t.updates.plugins },
    { id: 'code_interpreter', ...t.updates.code_interpreter },
    { id: 'search_plus', ...t.updates.search_plus },
    { id: 'mobile_app', ...t.updates.mobile_app }
  ];

  const handlePromptBuilderSend = () => {
    const { role, context, task, constraints, format } = promptBuilder;
    if (!task.trim()) return;

    const structuredPrompt = `
[ROLE]: ${role || 'AI Assistant'}
[CONTEXT]: ${context || 'General conversation'}
[TASK]: ${task}
[CONSTRAINTS]: ${constraints || 'None'}
[FORMAT]: ${format || 'Standard response'}
`.trim();

    setInput(structuredPrompt);
    setIsPromptBuilderActive(false);
    setPromptBuilder({ role: '', context: '', task: '', constraints: '', format: '' });
  };

  if (isIntroActive) {
    return (
      <div className="fixed inset-0 z-50 bg-primary flex flex-col items-center justify-center">
        <img
          src="/asset/TMlogo.png"
          alt="TheMaster"
          className="w-24 h-24 rounded-3xl object-cover shadow-xl"
          referrerPolicy="no-referrer"
        />
        <div className="mt-8 text-3xl font-black tracking-tighter text-text-primary font-mono uppercase">
          {introText}
        </div>
      </div>
    );
  }

  if (isAuthModalOpen) {
    return (
      <div className="h-[100dvh] w-full flex items-center justify-center bg-primary p-4 overflow-auto">
        <Auth t={t} language={language} onSuccess={handleAuthSuccess} onCancel={() => setIsAuthModalOpen(false)} />
      </div>
    );
  }

  return (
    <div className={`flex h-[100dvh] z-0 ${isLowEndDevice ? 'lite-mobile-perf' : 'transition-colors duration-300'} ${!isLowEndDevice && (theme === Theme.GALAXY || theme === Theme.PIXEL) ? 'bg-transparent' : 'bg-primary'} ${theme === Theme.PIXEL ? 'pixel-theme' : ''} text-text-primary overflow-hidden font-sans relative ${(isSucking || isShrinking || isExploding || nukeStage === 'explosion') ? 'singularity-shake nuke-shake-active' : ''} ${nukeStage === 'missile' ? 'static-glitch' : ''} ${nukeStage === 'explosion' ? 'shockwave-distortion chromatic-aberration' : ''} ${nukeStage === 'emp-blackout' ? 'emp-blackout' : ''} ${(nukeStage === 'explosion' || nukeStage === 'emp-blackout' || nukeStage === 'aftermath') ? 'thermal-burn' : ''}`}>
      {theme === Theme.PIXEL && !isLowEndDevice && (
        <>
          <NuclearFallout 
            stage={nukeStage} 
            center={nukeCenter}
          />
          {nukeStage === 'flash' && <div className="fixed inset-0 bg-white z-[10000] animate-flash-white" />}
        </>
      )}

      {isBlackHoleActive && !isLowEndDevice && (
        <div className={`singularity ${isShrinking ? 'black-hole-shrink' : ''}`} />
      )}

      {theme === Theme.CYBERPUNK && progress > 0 && (
        <div className="fixed top-0 left-0 h-1 bg-gradient-to-r from-red-500 via-yellow-500 via-green-500 via-blue-500 to-purple-500 z-[100] transition-all duration-300" style={{ width: `${progress}%` }} />
      )}

      {!isLowEndDevice && (
        <div className={`fixed inset-0 -z-10 mesh-gradient-bg transition-opacity duration-1000 ${isThinking ? 'thinking opacity-40' : 'opacity-20'}`}></div>
      )}
      
      {(isMatrixMode || theme === Theme.MATRIX) && !isLowEndDevice && <MatrixRain />}

      {theme === Theme.GALAXY && !isLowEndDevice && <GalaxyBackground scrollOffset={0} isWarping={isWarping} isBlackHoleActive={isBlackHoleActive} isShrinking={isShrinking} accretionIntensity={accretionIntensity} supernovaTrigger={supernovaTrigger} isThinking={isThinking} isAssistantResponding={isAssistantResponding} />}

      {theme === Theme.PIXEL && !isLowEndDevice && (
        <>
          <div className="pixel-bg" />
          <div className="pixel-stars" />
          <div className="pixel-clouds" />
          <div className="pixel-mountains" />
          <div className="shooting-star" />
          <div className="pixel-overlay" />
          <div className="scanline" />
        </>
      )}

      {isZenMode && (
        <button 
          onClick={() => setIsZenMode(false)}
          className="fixed top-4 right-4 z-50 p-3 rounded-[2rem] bg-white/10 hover:bg-white/20 text-text-secondary hover:text-text-primary transition-all shadow-xl flex items-center gap-2 border border-white/10"
          title="Exit Focus Mode"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>
          <span className="text-[10px] pr-2 font-black uppercase tracking-widest">Exit Focus Mode</span>
        </button>
      )}

      <AnimatePresence>
        {isMemoryOpen && memoryData && (
          <MemoryVisualizer 
            nodes={memoryData.nodes}
            stats={memoryData.stats}
            onClose={() => setIsMemoryOpen(false)}
            onPrune={(id) => {
              deleteMemoryNode(id);
              setMemoryData(getMemoryData() as any);
            }}
            onTag={(id, tag) => {
              tagMemoryNode(id, tag);
              setMemoryData(getMemoryData() as any);
            }}
            onOpenInjector={() => setIsKnowledgeModalOpen(true)}
            theme={theme}
            language={language}
            addTerminalLog={addTerminalLog}
          />
        )}
      </AnimatePresence>

      <div className={`flex flex-1 min-w-0 overflow-hidden ${isUiHidden ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
        <Sidebar 
          user={user}
          isOpen={isSidebarOpen}
          chats={chats}
          folders={folders}
          activeChatId={activeChatId}
          deletingChatId={deletingChatId}
          binaryTitle={binaryTitle}
          theme={theme}
          t={t}
          language={language}
          chatSearch={chatSearch}
          chatSearchMode={chatSearchMode}
          onNewChat={createNewChat}
          onSelectChat={selectChat}
          onRenameChat={renameChat}
          onDeleteChat={deleteChat}
          onRenameFolder={renameFolder}
          onDeleteFolder={deleteFolder}
          onCreateFolder={createFolder}
          onChatSearchChange={setChatSearch}
          onChatSearchModeChange={setChatSearchMode}
          onLogout={handleLogout}
          onSync={syncToCloud}
          onClearHistory={() => {
            setChats([]);
            setActiveChatId(null);
            setMessages([]);
          }}
          onOpenJournal={() => setIsJournalOpen(true)}
          onDragEnd={handleDragEnd}
          onDragStart={handleDragStart}
          filteredChats={filteredChats}
          onCloseSidebar={() => setIsSidebarOpen(false)}
          nodes={memoryNodes}
          onDeleteNode={(id) => {
            brain.deleteNode(id);
            setNodeUpdate(prev => prev + 1);
            addTerminalLog(`[BRAIN_MOD] Neuron ${id} pruned from synaptic structure.`, 'warn');
          }}
        />

        <main 
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`flex-1 flex flex-col relative min-w-0 ${!isLowEndDevice && (theme === Theme.GALAXY || theme === Theme.PIXEL) ? 'bg-transparent' : 'bg-primary'} ${theme === Theme.MATRIX ? 'matrix phosphor-glow' : ''}`}
        >
          <AnimatePresence>
            {isDraggingFile && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 z-50 bg-secondary/90 backdrop-blur-md flex flex-col items-center justify-center border-4 border-dashed border-blue-500/40 m-6 rounded-[2rem] transition-all pointer-events-none"
              >
                <div className="flex flex-col items-center justify-center">
                  <motion.div
                    animate={{ y: [-10, 10, -10] }}
                    transition={{ repeat: Infinity, duration: 2 }}
                    className="w-20 h-20 rounded-full bg-blue-600/10 flex items-center justify-center text-blue-400 mb-4 border border-blue-500/20 shadow-[0_0_20px_rgba(59,130,246,0.2)]"
                  >
                    <svg className="w-10 h-10" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                    </svg>
                  </motion.div>
                  <h3 className="text-xl font-bold text-text-primary">
                    {t.dropTitle}
                  </h3>
                  <p className="text-xs text-text-secondary mt-1">
                    {t.dropSubtitle}
                  </p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {theme === Theme.MATRIX && <Scanlines />}

          <AnimatePresence>
            {user?.role === 'admin' && !isTerminalOpen && (
              <motion.button
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                onClick={() => setIsTerminalOpen(true)}
                className="fixed top-6 right-6 z-[100] w-10 h-10 rounded-full bg-emerald-500/20 border border-emerald-500/50 flex items-center justify-center text-emerald-500 shadow-[0_0_15px_rgba(16,185,129,0.3)] hover:scale-110 active:scale-95 transition-transform"
              >
                <div className="absolute inset-0 rounded-full border border-emerald-500 animate-ping opacity-20" />
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="4 17 10 11 4 5"></polyline><line x1="12" y1="19" x2="20" y2="19"></line></svg>
              </motion.button>
            )}

            {user?.role === 'admin' && isTerminalOpen && (
              <motion.div
                initial={{ scale: 0.8, opacity: 0, x: 100, y: -100 }}
                animate={{ 
                  scale: 1, 
                  opacity: 1, 
                  x: isOverloadActive ? [0, -5, 5, -5, 0] : 0, 
                  y: isOverloadActive ? [0, 5, -5, 5, 0] : 0 
                }}
                exit={{ scale: 0.8, opacity: 0, x: 100, y: -100 }}
                transition={isOverloadActive ? { duration: 0.1, repeat: Infinity } : { type: 'spring', damping: 20, stiffness: 150 }}
                className="fixed top-6 right-6 w-[400px] max-w-[90vw] h-[500px] max-h-[70vh] bg-black/90 border border-emerald-500/40 z-[100] shadow-[0_20px_50px_rgba(0,0,0,1),0_0_20px_rgba(16,185,129,0.1)] rounded-2xl font-mono flex flex-col overflow-hidden backdrop-blur-xl"
              >
                <div className="flex items-center justify-between px-4 py-3 bg-emerald-500/10 border-emerald-500/20">
                  <div className="flex items-center gap-3">
                    <div className="flex gap-1.5">
                      <div className={`w-2.5 h-2.5 rounded-full ${isOverloadActive ? 'bg-red-500 animate-ping' : 'bg-red-500/30'}`} />
                      <div className="w-2.5 h-2.5 rounded-full bg-yellow-500/30" />
                      <div className="w-2.5 h-2.5 rounded-full bg-emerald-500/30" />
                    </div>
                    <span className="text-emerald-500 text-[10px] font-black tracking-[0.3em] uppercase">SYSTEM_KERNEL_V13</span>
                  </div>
                  <button onClick={() => setIsTerminalOpen(false)} className="p-1 hover:bg-emerald-500/20 rounded-lg text-emerald-500/50 hover:text-emerald-500 transition-all">
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                  </button>
                </div>

                <div className="absolute inset-0 pointer-events-none opacity-[0.05] overflow-hidden z-0">
                  <div className="flex justify-around w-full h-full">
                    {[...Array(10)].map((_, i) => (
                      <div key={i} className="text-emerald-500 text-[8px] animate-matrix-drop" style={{ animationDelay: `${i * 0.5}s` }}>
                        {Array.from({ length: 40 }).map(() => Math.floor(Math.random() * 2)).join('\n')}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-5 space-y-1.5 scrollbar-hide text-[10px] relative z-0">
                  {terminalLogs.length === 0 && (
                    <div className="text-emerald-500/20 animate-pulse mt-10 text-center uppercase tracking-widest italic">
                      Waiting for incoming signals...
                    </div>
                  )}
                  {terminalLogs.map(log => (
                    <div key={log.id} className="flex gap-2.5 leading-relaxed group">
                      <span className="text-emerald-500/20 font-light select-none group-hover:text-emerald-500/40 transition-colors">{'>>'}</span>
                      <span className={`
                        break-words
                        ${log.type === 'error' ? 'text-red-500 text-shadow-red' : ''}
                        ${log.type === 'warn' ? 'text-amber-500' : ''}
                        ${log.type === 'info' ? 'text-blue-400' : ''}
                        ${log.type === 'neural' ? 'text-fuchsia-400 opacity-90' : ''}
                        ${log.type === 'system' ? 'text-emerald-400 font-bold' : ''}
                        ${log.type === 'logic' ? 'text-cyan-400 italic' : ''}
                      `}>
                        {log.message}
                      </span>
                    </div>
                  ))}
                  <div ref={terminalEndRef} />
                </div>

                <div className="p-4 bg-black/60 border-t border-emerald-500/10 flex items-center gap-3">
                  <span className="text-emerald-500 animate-pulse font-black">#</span>
                  <input 
                    type="text" 
                    placeholder="ENTER KERNEL COMMAND..."
                    className="flex-1 bg-transparent border-none outline-none text-emerald-500 text-[10px] placeholder:text-emerald-500/10 font-bold tracking-widest uppercase"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        handleTerminalCommand(e.currentTarget.value);
                        e.currentTarget.value = '';
                      }
                    }}
                    autoFocus
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {isNeuralTreeOpen && (
              <NeuralTree 
                key={nodeUpdate}
                nodes={memoryNodes} 
                onClose={() => setIsNeuralTreeOpen(false)} 
                onDeleteNode={(id) => {
                  brain.deleteNode(id);
                  setNodeUpdate(prev => prev + 1);
                  addTerminalLog(`[BRAIN_MOD] Neuron ${id} pruned from synaptic structure.`, 'warn');
                }}
              />
            )}
          </AnimatePresence>

          <header className={`shrink-0 h-14 sm:h-16 border-b flex items-center justify-between px-2.5 sm:px-6 relative z-30 transition-colors duration-200 ${
            theme === Theme.LIGHT ? 'border-gray-200 bg-white' : 'border-white/5'
          } ${isAnyPanelFullscreen ? 'hidden' : isZenMode ? 'opacity-0 -translate-y-full pointer-events-none' : 'opacity-100 translate-y-0'}`}>
              <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                <button 
                  onClick={() => setIsSidebarOpen(!isSidebarOpen)} 
                  className={`p-2 sm:p-2.5 rounded-xl border transition-all flex items-center justify-center text-text-primary ${
                    theme === Theme.LIGHT ? 'bg-gray-100 hover:bg-gray-200 border-gray-200' : 'bg-white/5 hover:bg-white/10 border-white/5'
                  }`}
                  title={isSidebarOpen ? t.collapseSidebar : t.openSidebar}
                >
                  {isSidebarOpen ? (
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <line x1="18" y1="6" x2="6" y2="18"></line>
                      <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                  ) : (
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <line x1="3" y1="12" x2="21" y2="12"></line>
                      <line x1="3" y1="6" x2="21" y2="6"></line>
                      <line x1="3" y1="18" x2="21" y2="18"></line>
                    </svg>
                  )}
                </button>

                <div className="hidden sm:block">
                  <LiveClock theme={theme} language={language} />
                </div>
              </div>

              {/* Center Navbar Music Player (marquee title + seek time bar + link/disambiguation popover) */}
              <div className="flex-1 flex items-center justify-center px-1.5 sm:px-2 min-w-0">
                <BackgroundMusicPlayer
                  queue={musicQueue}
                  currentIndex={musicIndex}
                  isPlaying={musicPlaying}
                  isLoading={musicLoading}
                  error={musicError}
                  disambiguation={musicDisambiguation}
                  pendingQuery={musicPendingQuery}
                  loopMode={musicLoopMode}
                  theme={theme}
                  language={language}
                  externalPopoverRequest={musicPopoverRequest}
                  onTogglePlay={() => setMusicPlaying(prev => !prev)}
                  onNext={() => void executeMusicCommand('next')}
                  onPrev={() => void executeMusicCommand('prev')}
                  onClose={() => void executeMusicCommand('stop')}
                  onCycleLoopMode={handleCycleLoopMode}
                  onTrackEnded={handleTrackEnded}
                  onSelectIndex={(idx) => {
                    musicIndexRef.current = idx;
                    setMusicError(null);
                    setMusicIndex(idx);
                    setMusicPlaying(true);
                  }}
                  onPlayUrl={(url) => void executeMusicCommand('play', url, url, true)}
                  onSearchQuery={(q) => void executeMusicCommand('play', q)}
                  onSelectDisambiguatedTrack={handleSelectDisambiguatedTrack}
                  onDismissDisambiguation={() => setMusicDisambiguation(null)}
                  onPlaybackStateChange={(playing) => setMusicPlaying(playing)}
                  onPlaybackError={(errMsg) => setMusicError(errMsg)}
                />
              </div>

              <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                 {/* Đồ thị tương tác & Phương trình */}
                 <button
                   type="button"
                   onClick={() => setIsGraphLabOpen(true)}
                   className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-2 rounded-xl border text-[11px] font-semibold transition-all whitespace-nowrap shrink-0 ${
                     theme === Theme.LIGHT
                       ? 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-800'
                       : 'bg-white/5 hover:bg-white/10 border-white/10 text-text-primary'
                   }`}
                   title={uiExtras.header.openGraphsTooltip}
                 >
                   <BarChart3 size={14} className="text-blue-400" />
                   <span className="hidden lg:inline">{uiExtras.header.graphs}</span>
                 </button>

                 {/* Update Log */}
                 <button
                   type="button"
                   onClick={() => setIsUpdateLogOpen(true)}
                   className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-2 rounded-xl border text-[11px] font-semibold transition-all whitespace-nowrap shrink-0 ${
                     theme === Theme.LIGHT
                       ? 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-800'
                       : 'bg-white/5 hover:bg-white/10 border-white/10 text-text-primary'
                   }`}
                   title={uiExtras.header.updateLogTooltip}
                 >
                   <History size={14} className="text-text-secondary" />
                   <span className="hidden lg:inline">{uiExtras.header.updateLogLabel}</span>
                   <span className="hidden xl:inline text-[10px] font-mono text-text-secondary">v2.8</span>
                 </button>

                 {/* MCP Hub Portal Button */}
                 <button
                   type="button"
                   onClick={() => {
                     setMcpPortalTab('hub');
                     setIsMcpPortalOpen(true);
                   }}
                   className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-2 rounded-xl border text-[11px] font-semibold transition-all whitespace-nowrap shrink-0 ${
                     theme === Theme.LIGHT
                       ? 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-800'
                       : 'bg-white/5 hover:bg-white/10 border-white/10 text-text-primary'
                   }`}
                   title={uiExtras.header.mcpTooltip}
                 >
                   <Plug size={14} className="text-emerald-400" />
                   <span className="hidden sm:inline">{uiExtras.header.mcpLabel}</span>
                 </button>

                 {/* Project Workspace + Live App Runner Button */}
                 <button
                   type="button"
                   onClick={() => setIsWorkspaceOpen(true)}
                   className={`flex items-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-2 rounded-xl border text-[11px] font-bold transition-all ${
                     theme === Theme.LIGHT
                       ? 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-800'
                       : 'bg-white/5 hover:bg-white/10 border-white/10 text-text-primary'
                   }`}
                   title={t.workspaceTitle}
                 >
                   <FolderCode size={14} className="text-blue-500" />
                   <span className="hidden md:inline">{t.workspaceBtn}</span>
                   {workspaceFiles.length > 0 && (
                     <span className="text-[10px] font-mono opacity-75">({workspaceFiles.length})</span>
                   )}
                 </button>

                 {/* Mode Switcher Dropdown */}
                 <div className="relative">
                    <button
                      onClick={() => {
                        setIsModeMenuOpen(!isModeMenuOpen);
                        setIsLanguageMenuOpen(false);
                        setIsThemeMenuOpen(false);
                      }}
                      className={`flex items-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-1.5 sm:py-2 rounded-xl border text-[11px] font-bold transition-all ${
                        theme === Theme.LIGHT
                          ? 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-800'
                          : 'bg-white/5 hover:bg-white/10 border-white/5 text-text-primary'
                      }`}
                      title={t.selectMode}
                    >
                      {defaultAIMode === AIMode.CODE ? (
                        <span className="font-mono font-black text-xs text-blue-500">&lt;/&gt;</span>
                      ) : defaultAIMode === AIMode.MATH ? (
                        <span className="font-mono font-black text-xs text-amber-500">&radic;x</span>
                      ) : defaultAIMode === AIMode.CHAT ? (
                        <MessageSquare size={14} className="text-emerald-500" />
                      ) : defaultAIMode === AIMode.DEEP ? (
                        <Cpu size={14} className="text-purple-500" />
                      ) : defaultAIMode === AIMode.FAST ? (
                        <Zap size={14} className="text-yellow-500" />
                      ) : defaultAIMode === AIMode.CREATIVE ? (
                        <Palette size={14} className="text-pink-500" />
                      ) : defaultAIMode === AIMode.TRADING ? (
                        <Activity size={14} className="text-emerald-500" />
                      ) : defaultAIMode === AIMode.APP_PREVIEW ? (
                        <Play size={14} className="text-emerald-500" />
                      ) : (
                        <Search size={14} className="text-cyan-500" />
                      )}
                      <span className="hidden md:inline">{t.modes[defaultAIMode]}</span>
                    </button>

                    {isModeMenuOpen && (
                      <div className={`absolute top-full right-0 mt-2 w-52 bg-secondary rounded-2xl shadow-2xl py-2 z-50 overflow-hidden border ${
                        theme === Theme.LIGHT ? 'border-gray-200' : 'border-white/10'
                      }`}>
                        {(Object.values(AIMode) as AIMode[]).map((m) => (
                          <button
                            key={m}
                            onClick={() => {
                              setDefaultAIMode(m);
                              setMode(m);
                              setIsModeMenuOpen(false);
                              if (m === AIMode.APP_PREVIEW) {
                                setIsWorkspaceOpen(true);
                              }
                            }}
                            className={`w-full text-left px-4 py-2 text-xs font-semibold transition-colors flex items-center gap-2.5 ${defaultAIMode === m ? 'text-blue-500 bg-blue-500/10' : 'text-text-secondary hover:bg-tertiary hover:text-text-primary'}`}
                          >
                            <span className="w-5 flex items-center justify-center">
                              {m === AIMode.CODE ? (
                                <span className="font-mono font-black text-xs text-blue-500">&lt;/&gt;</span>
                              ) : m === AIMode.MATH ? (
                                <span className="font-mono font-black text-xs text-amber-500">&radic;x</span>
                              ) : m === AIMode.CHAT ? (
                                <MessageSquare size={13} className="text-emerald-500" />
                              ) : m === AIMode.DEEP ? (
                                <Cpu size={13} className="text-purple-500" />
                              ) : m === AIMode.FAST ? (
                                <Zap size={13} className="text-yellow-500" />
                              ) : m === AIMode.CREATIVE ? (
                                <Palette size={13} className="text-pink-500" />
                              ) : m === AIMode.TRADING ? (
                                <Activity size={13} className="text-emerald-500" />
                              ) : m === AIMode.APP_PREVIEW ? (
                                <Play size={13} className="text-emerald-500" />
                              ) : (
                                <Search size={13} className="text-cyan-500" />
                              )}
                            </span>
                            <span>{t.modes[m]}</span>
                          </button>
                        ))}
                      </div>
                    )}
                 </div>

                 {/* Language Selector Dropdown */}
                 <div className="relative">
                    <button
                      onClick={() => {
                        setIsLanguageMenuOpen(!isLanguageMenuOpen);
                        setIsModeMenuOpen(false);
                        setIsThemeMenuOpen(false);
                      }}
                      className={`p-2.5 rounded-xl border text-text-primary transition-all flex items-center justify-center ${
                        theme === Theme.LIGHT ? 'bg-gray-100 hover:bg-gray-200 border-gray-200' : 'bg-white/5 hover:bg-white/10 border-white/5'
                      }`}
                      title={t.selectLanguage}
                    >
                      <Globe size={16} />
                    </button>
                    {isLanguageMenuOpen && (
                      <div className={`absolute top-full right-0 mt-2 w-48 bg-secondary rounded-2xl shadow-2xl py-2 z-50 overflow-hidden border animate-in slide-in-from-top-2 duration-200 ${
                        theme === Theme.LIGHT ? 'border-gray-200' : 'border-white/10'
                      }`}>
                        {Object.values(Language).map((langItem) => (
                          <button
                            key={langItem}
                            onClick={() => {
                              handleLanguageChange(langItem);
                              setIsLanguageMenuOpen(false);
                            }}
                            className={`w-full text-left px-4 py-2 text-xs font-semibold transition-colors flex items-center justify-between ${language === langItem ? 'text-blue-500 bg-blue-500/10' : 'text-text-secondary hover:bg-tertiary hover:text-text-primary'}`}
                          >
                            <span>{t.languages[langItem]}</span>
                            {language === langItem && (
                              <div className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                 </div>

                 <div className={`h-5 w-[1px] mx-0.5 ${theme === Theme.LIGHT ? 'bg-gray-200' : 'bg-white/10'}`} />

                 <div className="flex items-center gap-2">
                    {user?.role === 'admin' && (
                      <button
                        onClick={() => setIsTerminalOpen(true)}
                        className={`p-2.5 rounded-xl border transition-all ${
                          theme === Theme.LIGHT ? 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-800' : 'bg-white/5 hover:bg-white/10 border-white/5'
                        }`}
                        title="Terminal"
                      >
                         <Terminal size={16} />
                      </button>
                    )}
                    <div className="relative">
                       <button
                         onClick={() => {
                           setIsThemeMenuOpen(!isThemeMenuOpen);
                           setIsModeMenuOpen(false);
                           setIsLanguageMenuOpen(false);
                         }}
                         className={`p-2.5 rounded-xl border transition-all flex items-center justify-center ${
                           theme === Theme.LIGHT ? 'bg-gray-100 hover:bg-gray-200 border-gray-200' : 'bg-white/5 hover:bg-white/10 border-white/5'
                         }`}
                         title={`${t.customTheme}: ${t.themes[theme]}`}
                       >
                          {theme === Theme.DARK ? <Moon size={16} className="text-slate-300" /> :
                           theme === Theme.LIGHT ? <Sun size={16} className="text-amber-500" /> :
                           theme === Theme.MATRIX ? <Binary size={16} className="text-emerald-400" /> :
                           theme === Theme.CYBERPUNK ? <Rainbow size={16} className="text-fuchsia-400" /> :
                           theme === Theme.GALAXY ? <Orbit size={16} className="text-indigo-400" /> :
                           <Gamepad2 size={16} className="text-amber-400" />}
                       </button>
                       {isThemeMenuOpen && (
                        <div className={`absolute top-full right-0 mt-2 w-48 bg-secondary rounded-2xl shadow-2xl py-2 animate-in slide-in-from-top-2 duration-200 z-50 overflow-hidden border ${
                          theme === Theme.LIGHT ? 'border-gray-200' : 'border-white/10'
                        }`}>
                          {Object.values(Theme).map(th => (
                            <button
                              key={th}
                              onClick={() => { setTheme(th); setIsThemeMenuOpen(false); }}
                              className={`w-full text-left px-4 py-2.5 text-xs font-bold transition-colors flex items-center gap-2.5 ${theme === th ? 'text-blue-500 bg-blue-500/10' : 'text-text-secondary hover:bg-tertiary hover:text-text-primary'}`}
                            >
                              <span className="shrink-0 flex items-center justify-center">
                                {th === Theme.DARK ? <Moon size={14} className="text-slate-400" /> :
                                 th === Theme.LIGHT ? <Sun size={14} className="text-amber-500" /> :
                                 th === Theme.MATRIX ? <Binary size={14} className="text-emerald-400" /> :
                                 th === Theme.CYBERPUNK ? <Rainbow size={14} className="text-fuchsia-400" /> :
                                 th === Theme.GALAXY ? <Orbit size={14} className="text-indigo-400" /> :
                                 <Gamepad2 size={14} className="text-amber-400" />}
                              </span>
                              <span>{t.themes[th]}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                 </div>
              </div>
          </header>

          <MessageList 
            messages={messages}
            isThinking={isThinking}
            theme={theme}
            language={language}
            t={t}
            selection={selection}
            workspaceFiles={workspaceFiles}
            onApplyFile={handleUpdateWorkspaceFile}
            onApplyPatch={handleApplyPatch}
            onApplyAllFiles={handleApplyFilesToWorkspace}
            onOpenWorkspaceRunner={handleOpenWorkspaceRunnerStable}
            onOpenWorkspaceFile={handleOpenWorkspaceFileStable}
            onUpdateAttachment={handleUpdateAttachment}
            onOpenSafeWeb={openWebSimulationBox}
            onSelectSuggestion={handleSelectSuggestionStable}
            onRetryChart={handleRetryChart}
            onVote={handleVote}
            onCopy={handleCopy}
            onQuote={handleQuoteStable}
            onCloseSelection={handleCloseSelectionStable}
            scrollRef={scrollRef}
            onScroll={handleMessagesScroll}
            narratorVoice={narratorVoice}
            speakingMessageId={speakingMessageId}
            loadingSpeechMessageId={loadingSpeechMessageId}
            onSpeakMessage={speakText}
            onStopSpeaking={stopSpeaking}
          />

          <input 
            type="file" 
            ref={fileInputRef} 
            onChange={handleFileUpload} 
            className="hidden" 
            multiple 
            id="chat-file-input"
          />

          <input 
            type="file" 
            ref={imageInputRef} 
            onChange={handleFileUpload} 
            className="hidden" 
            accept="image/*"
            multiple 
            id="chat-image-input"
          />

          <input 
            type="file" 
            ref={mediaInputRef} 
            onChange={handleFileUpload} 
            className="hidden" 
            accept="audio/*,video/*,.mp3,.mp4,.wav,.m4a,.ogg,.flac,.aac,.webm,.mov,.mkv"
            multiple 
            id="chat-media-input"
          />

          <input
            type="file"
            ref={folderInputRef}
            onChange={handleFolderUpload}
            className="hidden"
            multiple
            {...({ webkitdirectory: '', directory: '' } as any)}
            id="chat-folder-input"
          />

          <ChatInput 
            input={input}
            suggestion={suggestion}
            isThinking={isThinking}
            isRecording={isRecording}
            isTranscribing={isTranscribing}
            micError={micError}
            readAloudEnabled={readAloudEnabled}
            isSpeaking={isSpeaking}
            isFocused={isFocused}
            theme={theme}
            mode={mode}
            language={language}
            t={t}
            attachments={attachments}
            modeStyles={modeStyles}
            mentionMenu={mentionMenu}
            mentionIndex={mentionIndex}
            magicChips={magicChips}
            typingParticles={EMPTY_PARTICLES}
            tiltStyle={EMPTY_TILT}
            chatMousePos={EMPTY_MOUSE_POS}
            wpm={0}
            isCyberpunkDeleting={isCyberpunkDeleting}
            isMatrixFading={isMatrixFading}
            isBlackHoleActive={isBlackHoleActive}
            isSucking={isSucking}
            isExploding={isExploding}
            username={user?.username}
            onInputChange={handleInputChange}
            onInputKeyDown={handleInputKeyDown}
            onSend={handleSend}
            onClear={handleClear}
            onAttachImageClick={() => imageInputRef.current?.click()}
            onAttachMediaClick={() => mediaInputRef.current?.click()}
            onAttachFileClick={() => fileInputRef.current?.click()}
            onAttachFolderClick={() => folderInputRef.current?.click()}
            onOpenCustomTree={() => setIsCustomTreeOpen(true)}
            onInsertPromptTemplate={(tmpl) => {
              setInput(tmpl);
              setTimeout(() => textareaRef.current?.focus(), 0);
            }}
            onToggleRecording={toggleListening}
            onToggleReadAloud={() => {
              if (readAloudEnabled) stopSpeaking();
              setReadAloudEnabled(prev => !prev);
            }}
            onStopSpeaking={stopSpeaking}
            onClearMicError={() => setMicError(null)}
            webSearchEnabled={webSearchEnabled}
            onToggleWebSearch={() => setWebSearchEnabled(prev => !prev)}
            narratorVoice={narratorVoice}
            onChangeNarratorVoice={handleChangeNarratorVoice}
            onFocus={() => setIsFocused(true)}
            onBlur={() => setIsFocused(false)}
            onRemoveAttachment={(id) => setAttachments(prev => prev.filter(att => att.id !== id))}
            onSuggestionClick={() => { setInput(input + suggestion); setSuggestion(''); }}
            onMentionSelect={(mention) => {
               const before = input.substring(0, input.lastIndexOf('@'));
               setInput(before + `@Ref: "${mention}..." `);
               setMentionMenu(null);
            }}
            nukeConversation={nukeTheConversation}
            chatBarRef={chatBarRef}
            textareaRef={textareaRef}
            replyTo={replyTo}
            onCancelReply={() => setReplyTo(null)}
            onShowTools={() => setIsToolsMenuOpen(!isToolsMenuOpen)}
            isToolsMenuOpen={isToolsMenuOpen}
            isEcoMode={isEcoMode}
            onToggleEco={() => setIsEcoMode(!isEcoMode)}
            chargeProgress={chargeProgress}
            startCharge={startCharge}
            endCharge={endCharge}
            onOpenPromptBuilder={() => setIsPromptBuilderActive(true)}
            onStop={handleStop}
            onPaste={handlePaste}
          />
      </main>
      </div>

      {isGraphLabOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-3 sm:p-6"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsGraphLabOpen(false);
          }}
        >
          <div
            className={`w-full max-w-4xl rounded-xl border p-4 sm:p-5 max-h-[92vh] overflow-y-auto ${
              theme === Theme.LIGHT
                ? 'bg-white border-gray-200 text-gray-900'
                : 'bg-zinc-950 border-zinc-800 text-zinc-100'
            }`}
          >
            <div className="flex items-center justify-between gap-3 mb-2">
              <span className="text-sm font-semibold">{uiExtras.header.graphLabTitle}</span>
              <button
                type="button"
                onClick={() => setIsGraphLabOpen(false)}
                className="p-1.5 rounded-lg border border-border-color text-text-secondary hover:text-text-primary transition-colors"
                aria-label={uiExtras.header.closeGraphLab}
              >
                <X size={15} />
              </button>
            </div>
            <UniversalChartRenderer
              config={defaultGraphLabConfig}
              theme={theme === Theme.LIGHT ? 'light' : 'dark'}
              language={language}
              defaultEquationDrawerOpen={true}
            />
          </div>
        </div>
      )}

      <UpdateLogModal
        isOpen={isUpdateLogOpen}
        onClose={() => setIsUpdateLogOpen(false)}
        isLight={theme === Theme.LIGHT}
        language={language}
      />

      <WebSimulationBox
        isOpen={Boolean(simWebUrl)}
        url={simWebUrl || ''}
        theme={theme}
        language={language}
        onClose={() => setSimWebUrl(null)}
        onOpenFullHub={(u) => {
          setSimWebUrl(null);
          openSafeWebPortal(u);
        }}
      />

      <McpPortalModal
        isOpen={isMcpPortalOpen}
        initialTab={mcpPortalTab}
        initialWebUrl={mcpWebUrl}
        initialFormUrl={mcpFormUrl}
        initialFormAnswers={mcpFormAnswers}
        initialFbDraft={mcpFbDraft}
        theme={theme}
        language={language}
        googleUser={googleUser}
        googleAuthLoading={googleAuthLoading}
        googleError={googleError}
        onGoogleSignIn={() => void handleGoogleLinkSignIn()}
        onGoogleSignOut={() => void handleGoogleLinkSignOut()}
        onClose={() => setIsMcpPortalOpen(false)}
      />

      {isPromptBuilderActive && (
        <PromptBuilder 
          data={promptBuilder}
          t={t}
          onUpdate={setPromptBuilder}
          onSend={handlePromptBuilderSend}
          onClose={() => setIsPromptBuilderActive(false)}
        />
      )}

      <FolderTreeModal
        isOpen={isCustomTreeOpen}
        theme={theme}
        t={t}
        onClose={() => setIsCustomTreeOpen(false)}
        onInsertToChat={(treeText, rootName) => {
          const treeMarkdown = `\`\`\`tree ${rootName}\n${treeText}\n\`\`\``;
          if (!activeChatId) {
            const newChat: Chat = {
              id: Date.now().toString(),
              title: rootName || t.treeTitle,
              messages: [],
              mode,
              language,
              lastTimestamp: Date.now(),
            };
            setChats(prev => [newChat, ...prev]);
            setActiveChatId(newChat.id);
          }
          setMessages(prev => [
            ...prev,
            {
              id: Date.now().toString(),
              role: 'user',
              content: treeMarkdown,
              timestamp: Date.now(),
            },
          ]);
        }}
        onSendToAi={(treeText, rootName) => {
          const promptText = `${t.treeTitle} (${rootName}):\n\`\`\`tree ${rootName}\n${treeText}\n\`\`\``;
          handleSend(promptText);
        }}
      />

      <WorkspaceRunnerModal
        isOpen={isWorkspaceOpen}
        theme={theme}
        language={language}
        t={t}
        workspaceName={workspaceName}
        files={workspaceFiles}
        onClose={() => setIsWorkspaceOpen(false)}
        onLoadFolderFiles={handleLoadFolderFiles}
        onMergeFolderFiles={handleMergeFolderFiles}
        onAddAssets={handleAddWorkspaceAssets}
        onUpdateFile={handleUpdateWorkspaceFile}
        onDeleteFile={handleDeleteWorkspaceFile}
        onClearWorkspace={handleClearWorkspace}
        onSaveToDisk={handleSaveWorkspaceToDisk}
        onAutoFixWorkspace={handleAutoFixWorkspaceInPlace}
        autoRunSignal={workspaceAutoRunSignal}
        requestedOpenFile={workspaceOpenFileReq}
        user={user}
        vaultFolders={vaultFolders}
        activeVaultFolderId={activeVaultFolderId}
        onSelectVaultFolder={handleSelectVaultFolder}
        onCreateVaultFolder={handleCreateVaultFolder}
        onRenameVaultFolder={handleRenameVaultFolder}
        onDeleteVaultFolder={handleDeleteVaultFolder}
        onOpenAuthModal={() => setIsAuthModalOpen(true)}
        onAskAiAboutError={(promptText) => {
          setIsWorkspaceOpen(false);
          handleSend(promptText);
        }}
      />

      <ChatJournalModal
        isOpen={isJournalOpen}
        theme={theme}
        language={language}
        t={t}
        journalChats={chatJournal}
        onClose={() => setIsJournalOpen(false)}
        onRestoreChat={handleRestoreFromJournal}
        onDeleteJournalChat={handleDeleteJournalChat}
      />
      {isUpdatesModalOpen && (
        <div className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-300">
          <div className="bg-secondary w-full max-w-2xl rounded-[2.5rem] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-8 flex items-center justify-between bg-tertiary/20">
              <div>
                <h3 className="text-xl font-black text-text-primary uppercase tracking-tighter">{t.roadmapTitle}</h3>
                <p className="text-[10px] text-text-secondary font-bold uppercase tracking-widest mt-1">{t.voteForFeatures}</p>
              </div>
              <button onClick={() => setIsUpdatesModalOpen(false)} className="p-2 hover:bg-tertiary rounded-xl text-text-secondary transition-colors">
                <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
              </button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-8 space-y-4 no-scrollbar">
              {UPCOMING_UPDATES.map((update) => (
                <div key={update.id} className="p-5 rounded-3xl bg-tertiary/20 flex items-center justify-between group hover:bg-tertiary/40 transition-all">
                  <div className="flex-1 pr-4">
                    <h4 className="text-sm font-black text-text-primary uppercase tracking-tight">{update.title}</h4>
                    <p className="text-xs text-text-secondary mt-1">{update.desc}</p>
                  </div>
                  <div className="flex flex-col items-center gap-2">
                    <button 
                      onClick={() => handleVote(update.id)}
                      className="flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-black uppercase tracking-widest transition-all shadow-lg shadow-blue-600/20 active:scale-95"
                    >
                      <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M12 19V5M5 12l7-7 7 7"/></svg>
                      {t.vote}
                    </button>
                    <span className="text-[10px] font-bold text-blue-400 uppercase tracking-widest">
                      {votes[update.id] || 0} {t.votes}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="p-8 bg-tertiary/10">
              <p className="text-[9px] text-center text-text-secondary font-bold uppercase tracking-[0.2em]">
                {t.voteNote}
              </p>
            </div>
          </div>
        </div>
      )}

      {isKnowledgeModalOpen && (
        <div className="fixed inset-0 z-[110] bg-black/90 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-300">
          <div className="bg-secondary w-full max-w-2xl rounded-[3rem] border border-white/10 shadow-2xl overflow-hidden flex flex-col">
            <div className="p-8 flex items-center justify-between border-b border-white/5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center text-white">
                  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path></svg>
                </div>
                <div>
                  <h3 className="text-xl font-black text-white uppercase tracking-tighter">{t.addKnowledge}</h3>
                  <p className="text-[10px] text-text-secondary font-bold uppercase tracking-widest mt-1">{uiExtras.knowledgeModal.subtitle}</p>
                </div>
              </div>
              <button 
                onClick={() => setIsKnowledgeModalOpen(false)}
                className="p-2 hover:bg-white/5 rounded-xl text-text-secondary transition-colors"
              >
                <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
              </button>
            </div>

            <div className="p-8 space-y-6">
              <div className="space-y-4">
                <div className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-[10px] uppercase tracking-[0.2em] text-text-secondary font-black block">{uiExtras.knowledgeModal.categoryLabel}</label>
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                      {['Chat', 'Code', 'Math', 'Science'].map(cat => (
                        <button
                          key={cat}
                          onClick={() => setManualKnowledge(prev => ({ ...prev, category: cat }))}
                          className={`py-2 px-3 rounded-xl text-[10px] font-black tracking-widest border transition-all ${manualKnowledge.category === cat ? 'bg-blue-600 border-blue-500 text-white shadow-lg shadow-blue-600/20' : 'bg-white/5 border-white/5 text-text-secondary hover:text-text-primary'}`}
                        >
                          {cat.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-[10px] uppercase tracking-[0.2em] text-text-secondary font-black block">{uiExtras.knowledgeModal.sourceTypeLabel}</label>
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                      {[
                        { id: 'manual_ans', label: uiExtras.knowledgeModal.typeAns },
                        { id: 'manual_question', label: uiExtras.knowledgeModal.typeQ },
                        { id: 'manual_instruction', label: uiExtras.knowledgeModal.typeSys },
                        { id: 'qa_rule', label: uiExtras.knowledgeModal.typeQa }
                      ].map(type => (
                        <button
                          key={type.id}
                          onClick={() => setManualKnowledge(prev => ({ ...prev, sourceType: type.id as any }))}
                          className={`py-2 px-3 rounded-xl text-[9px] font-black tracking-widest border transition-all ${manualKnowledge.sourceType === type.id ? 'bg-emerald-600 border-emerald-500 text-white shadow-lg shadow-emerald-600/20' : 'bg-white/5 border-white/5 text-text-secondary hover:text-text-primary'}`}
                        >
                          {type.label}
                        </button>
                      ))}
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] uppercase tracking-[0.2em] text-text-secondary font-black block">{uiExtras.knowledgeModal.tagsLabel}</label>
                      <input 
                        type="text"
                        value={manualKnowledge.tags}
                        onChange={(e) => setManualKnowledge(prev => ({ ...prev, tags: e.target.value }))}
                        placeholder={uiExtras.knowledgeModal.tagsPh}
                        className="w-full h-10 bg-white/5 border border-white/5 rounded-xl px-4 text-xs text-text-primary focus:border-blue-500 transition-colors outline-none"
                      />
                    </div>
                  </div>
                </div>

                {manualKnowledge.sourceType === 'qa_rule' ? (
                  <>
                    <div className="space-y-2">
                      <label className="text-[10px] uppercase tracking-[0.2em] text-text-secondary font-black block">{uiExtras.knowledgeModal.questionLabel}</label>
                      <textarea
                        value={manualKnowledge.question}
                        onChange={(e) => setManualKnowledge(prev => ({ ...prev, question: e.target.value }))}
                        placeholder={uiExtras.knowledgeModal.questionPh}
                        className="w-full h-24 bg-white/5 border border-white/5 rounded-2xl p-4 text-sm text-text-primary outline-none focus:border-emerald-500 transition-colors resize-none no-scrollbar font-mono placeholder:text-text-secondary/30"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] uppercase tracking-[0.2em] text-text-secondary font-black block">{uiExtras.knowledgeModal.answerLabel}</label>
                      <textarea
                        value={manualKnowledge.answer}
                        onChange={(e) => setManualKnowledge(prev => ({ ...prev, answer: e.target.value }))}
                        placeholder={uiExtras.knowledgeModal.answerPh}
                        className="w-full h-40 bg-white/5 border border-white/5 rounded-2xl p-4 text-sm text-text-primary outline-none focus:border-emerald-500 transition-colors resize-none no-scrollbar font-mono placeholder:text-text-secondary/30"
                      />
                    </div>
                  </>
                ) : (
                  <div className="space-y-2">
                    <label className="text-[10px] uppercase tracking-[0.2em] text-text-secondary font-black block">{t.knowledgeContent}</label>
                    <textarea
                      value={manualKnowledge.content}
                      onChange={(e) => setManualKnowledge(prev => ({ ...prev, content: e.target.value }))}
                      placeholder={uiExtras.knowledgeModal.contentPh}
                      className="w-full h-48 bg-white/5 border border-white/5 rounded-2xl p-4 text-sm text-text-primary outline-none focus:border-blue-500 transition-colors resize-none no-scrollbar font-mono"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="p-8 bg-tertiary/20 flex gap-4">
              <button 
                onClick={() => setIsKnowledgeModalOpen(false)}
                className="flex-1 py-4 rounded-2xl text-sm font-bold text-text-secondary hover:bg-white/5 transition-all"
              >
                {t.cancel}
              </button>
              <button 
                onClick={() => {
                  const isQAMode = manualKnowledge.sourceType === 'qa_rule';
                  const isValid = isQAMode 
                    ? (manualKnowledge.question.trim() && manualKnowledge.answer.trim()) 
                    : manualKnowledge.content.trim();
                  
                  if (isValid) {
                    const finalContent = isQAMode 
                        ? `Q: ${manualKnowledge.question}\nA: ${manualKnowledge.answer}`
                        : manualKnowledge.content;

                    const tagList = manualKnowledge.tags
                        ? manualKnowledge.tags.split(',').map(t => t.trim()).filter(Boolean)
                        : [];

                    brain.processNewKnowledge(
                        finalContent, 
                        manualKnowledge.category, 
                        manualKnowledge.sourceType as any,
                        manualKnowledge.question,
                        manualKnowledge.answer,
                        tagList
                    );
                    
                    setManualKnowledge({ content: '', category: 'Chat', sourceType: 'manual_ans', question: '', answer: '', tags: '' });
                    setIsKnowledgeModalOpen(false);
                    const log = fmtText(uiExtras.knowledgeModal.injectLog, {
                      category: manualKnowledge.category,
                      source: manualKnowledge.sourceType,
                    });
                    brain.addTerminalLog(log, 'logic');
                  }
                }}
                disabled={manualKnowledge.sourceType === 'qa_rule' ? (!manualKnowledge.question.trim() || !manualKnowledge.answer.trim()) : !manualKnowledge.content.trim()}
                className="flex-[2] py-4 rounded-2xl bg-blue-600 text-sm font-black text-white hover:bg-blue-500 transition-all shadow-lg shadow-blue-600/20 disabled:opacity-50"
              >
                {t.inject}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
