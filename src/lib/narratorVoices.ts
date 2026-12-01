export type NarratorId = 'lookout3d' | 'gojo_satoru';
export type NarratorSelection = 'auto' | NarratorId;
export type NarratorPersonaState = 'off' | NarratorId;

export interface NarratorVoicePreset {
  id: NarratorId;
  name: string;
  shortLabel: string;
  lang: 'en' | 'ja';
  langTag: string;
  fishReferenceId: string;
  fishUrl: string;
  geminiVoice: 'Charon' | 'Fenrir' | 'Puck' | 'Kore' | 'Zephyr';
  geminiStyle: string;
}

export const NARRATOR_VOICES: Record<NarratorId, NarratorVoicePreset> = {
  lookout3d: {
    id: 'lookout3d',
    name: 'English',
    shortLabel: 'EN',
    lang: 'en',
    langTag: 'en-US',
    fishReferenceId: '16749e5a6bfc4b32b5a7f913acf902f4',
    fishUrl: 'https://fish.audio/m/16749e5a6bfc4b32b5a7f913acf902f4/',
    geminiVoice: 'Puck',
    geminiStyle:
      "Chaotic, hype young male creator voice: signature 'Yooo!', 'Ayo?!', 'Chill, chill!', and natural celebratory 'Let's gooo!' when completing tasks successfully.",
  },
  gojo_satoru: {
    id: 'gojo_satoru',
    name: 'Gojo Satoru',
    shortLabel: 'JA',
    lang: 'ja',
    langTag: 'ja-JP',
    fishReferenceId: '7d23c16d93d4401e859f92058f96633a',
    fishUrl: 'https://fish.audio/m/7d23c16d93d4401e859f92058f96633a/',
    geminiVoice: 'Charon',
    geminiStyle:
      'Playful, teasing, delightfully "nhây" and effortlessly cocky Gojo Satoru voice (7d23c16d93d4401e859f92058f96633a) — smirking banter, relaxed swagger, cheeky confidence.',
  },
};

export function isJapaneseLanguageHint(language?: string): boolean {
  const norm = String(language || '').trim().toLowerCase();
  return (
    norm === 'ja' ||
    norm === 'jp' ||
    norm === 'japanese' ||
    norm.includes('tiếng nhật') ||
    norm.includes('日本語')
  );
}

export function isEnglishLanguageHint(language?: string): boolean {
  const norm = String(language || '').trim().toLowerCase();
  return (
    norm === 'en' ||
    norm === 'english' ||
    norm.includes('tiếng anh')
  );
}

export function resolveNarratorForText(
  selection: NarratorSelection | string | undefined,
  text: string,
  language?: string
): NarratorVoicePreset {
  if (selection === 'lookout3d') return NARRATOR_VOICES.lookout3d;
  if (selection === 'gojo_satoru') return NARRATOR_VOICES.gojo_satoru;

  const hasJapaneseKana = /[\u3040-\u309F\u30A0-\u30FF]/.test(text || '');
  if (hasJapaneseKana || isJapaneseLanguageHint(language)) {
    return NARRATOR_VOICES.gojo_satoru;
  }
  if (isEnglishLanguageHint(language)) {
    return NARRATOR_VOICES.lookout3d;
  }

  const sample = (text || '').slice(0, 300);
  const cjkCount = (sample.match(/[\u4E00-\u9FFF]/g) || []).length;
  if (cjkCount >= 6 && hasJapaneseKana) {
    return NARRATOR_VOICES.gojo_satoru;
  }
  return NARRATOR_VOICES.lookout3d;
}

export function getNarratorChatPromptDirective(persona: NarratorPersonaState): string {
  if (persona === 'lookout3d') {
    return [
      `\n\n[NARRATOR MODE ON — LOOKOUT NATURAL HYPE STYLE]:`,
      `- Keep all technical facts, math, and ALL code blocks 100% accurate and clean (never corrupt code).`,
      `- Do NOT spam "Let's go" at the start and end of every sentence.`,
      `- In your conversational explanation OUTSIDE code blocks, sound expressive and chill with natural reactions: drop "Yooo!", "Ayo?!", or a celebratory "Let's gooo!" organically whenever a task is successfully completed or something turns out well.`,
    ].join('\n');
  }
  if (persona === 'gojo_satoru') {
    return [
      `\n\n[NARRATOR MODE ON — GOJO SATORU NHÂY / PLAYFUL STYLE]:`,
      `- Keep all technical facts, math, and ALL code blocks 100% accurate and clean (never corrupt code).`,
      `- In your conversational explanation OUTSIDE code blocks, channel Gojo Satoru's playful, teasing ("nhây"), smugly confident personality: drop cheeky banter like "Yare yare~", "Fufu~", "Daijoubu, boku saikyou dakara~" while giving a sharp, accurate answer.`,
    ].join('\n');
  }
  return '';
}

function isLikelyCodeLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;

  if (/^(?:import|export|const|let|var|function|class|interface|type|enum|return|async|await|def|from|package|public|private|protected|struct|fn)\s+/i.test(trimmed)) {
    return true;
  }
  if (/^(?:\/\/|\/\*|\*\/|<!--|-->|#include|#define|@@\s|diff --git|\+\+\+\s|---\s)/.test(trimmed)) {
    return true;
  }
  if (/^<\/?[a-zA-Z][\w-]*(?:\s|>|$)/.test(trimmed)) {
    return true;
  }
  if (/^[\s{}\[\](),.;:]+$/.test(trimmed)) {
    return true;
  }
  if (/^"[^"]+"\s*:\s*/.test(trimmed)) {
    return true;
  }
  if (/(?:=>|===|!==|\|\||&&|\);|\};|<\/>)/.test(trimmed)) {
    return true;
  }
  return false;
}

export function cleanTextForNarration(rawText: string, maxChars = 1500): string {
  const withoutBlocks = String(rawText || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/```[\s\S]*$/g, ' ')
    .replace(/(?:FILENAME|PATCH_FILE|EDIT_FILE|UPDATE_FILE|MODIFY_FILE|DELETE_FILE):\s*[^\s\n]+/gi, ' ')
    .replace(/\[SUGGESTIONS:[^\]]*\]/gi, ' ')
    .replace(/\[\[MCP_[A-Z_]+:[\s\S]*?\]\]/g, ' ')
    .replace(/`[^`\n]{1,300}`/g, ' ')
    .replace(/<\/?[a-zA-Z][^>\n]{0,160}>/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ');

  const proseLines = withoutBlocks
    .split(/\r?\n/)
    .filter((line) => !isLikelyCodeLine(line))
    .join(' ');

  return proseLines
    .replace(/\b(?:[\w-]+\/)*[\w-]+\.(?:tsx?|jsx?|css|scss|html|json|py|rs|go|java|cpp|c|h|yml|yaml|sh|sql)\b/gi, ' ')
    .replace(/[*#_`~>\[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxChars);
}

const LOOKOUT_SUCCESS_CUES = [
  " That's clean— Let's gooo!",
  " We nailed it. Let's go!",
  " Look at that, ayo— Let's gooo!",
];

const GOJO_JA_OPENERS = [
  'やっほー、待った？ ふふっ、仕方ないなぁ〜。 ',
  'よっ、ちょっと見てみて〜？ 面白くなりそうじゃん？ ',
  'ふふっ、僕に任せとけば一瞬だよ〜。 ',
];

const GOJO_JA_MID_CUES = [
  'ね、簡単すぎて笑っちゃうでしょ〜？',
  'ほらほ라、ちゃんとついてきてる〜？',
  'ま、僕なら余裕だけどね〜。',
];

const GOJO_JA_CLOSERS = [
  ' 大丈夫、僕最強だから〜。ふふっ。',
  ' ね、すごいでしょ？ じゃあまたね〜！',
];

export function styleNarrationScript(
  cleanedText: string,
  preset: NarratorVoicePreset,
  maxChars = 1500
): string {
  const base = String(cleanedText || '').trim();
  if (!base) return '';

  if (preset.id === 'gojo_satoru') {
    const hasJapaneseKana = /[\u3040-\u309F\u30A0-\u30FF]/.test(base);
    if (hasJapaneseKana) {
      const hasGojoOpener = /^(?:やっほ|よっ|ふふ|まあ|大丈夫|やれやれ)/.test(base);
      const hasGojoCloser = /(?:最強だから|すごいっしょ|すごいでしょ|じゃあ|ふふ)[〜!！。]*$/.test(base);
      const jaParts = base
        .split(/([.!?。！？!?]+(?:\s+|$))/)
        .reduce<string[]>((acc, chunk, idx, arr) => {
          if (idx % 2 === 0) {
            const delim = arr[idx + 1] || '';
            const combined = (chunk + delim).trim();
            if (combined) acc.push(combined);
          }
          return acc;
        }, []);

      let styledJaBody = base;
      if (jaParts.length >= 2) {
        const outJa: string[] = [];
        for (let i = 0; i < jaParts.length; i++) {
          let part = jaParts[i];
          if (i > 0 && i % 3 === 1) {
            const cue = GOJO_JA_MID_CUES[(i + base.length) % GOJO_JA_MID_CUES.length];
            part = `${cue} ${part}`;
          }
          outJa.push(part);
        }
        styledJaBody = outJa.join(' ');
      }

      const opener = hasGojoOpener ? '' : GOJO_JA_OPENERS[base.length % GOJO_JA_OPENERS.length];
      const closer = hasGojoCloser ? '' : GOJO_JA_CLOSERS[base.length % GOJO_JA_CLOSERS.length];
      return `${opener}${styledJaBody}${closer}`.replace(/\s+/g, ' ').trim().slice(0, maxChars);
    }

    const isFinishedOrSuccess = /\b(?:done|success|built|ready|created|complete|finished|working|fixed|hoàn tất|xong|thành công)\b/i.test(base);
    if (isFinishedOrSuccess) {
      return 'やっほー、バッチリ完成したよ〜！ふふっ、簡単すぎたでしょ？ 大丈夫、僕最強だから〜！';
    }
    return 'やっほー、ちょっと聞いてよ〜？ ふふっ、僕に任せとけば一瞬だよ〜！';
  }

  // Lookout3D: No spamming "let's go" at start/end. Only natural organic flow + celebratory cue when done.
  const isFinishedOrSuccess = /\b(?:done|success|built|ready|created|complete|finished|working|fixed)\b/i.test(base);
  const celebratoryCue = isFinishedOrSuccess ? LOOKOUT_SUCCESS_CUES[base.length % LOOKOUT_SUCCESS_CUES.length] : '';

  return `${base}${celebratoryCue}`.replace(/\s+/g, ' ').trim().slice(0, maxChars);
}
