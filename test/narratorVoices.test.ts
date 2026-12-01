import { describe, it, expect } from 'vitest';
import {
  NARRATOR_VOICES,
  resolveNarratorForText,
  cleanTextForNarration,
  styleNarrationScript,
} from '../src/lib/narratorVoices';

describe('narratorVoices', () => {
  it('registers correct Fish Audio reference IDs for Gojo and LookOut', () => {
    expect(NARRATOR_VOICES.lookout3d.fishReferenceId).toBe('16749e5a6bfc4b32b5a7f913acf902f4');
    expect(NARRATOR_VOICES.gojo_satoru.fishReferenceId).toBe('7d23c16d93d4401e859f92058f96633a');
  });

  it('resolves explicit narrator selection directly', () => {
    expect(resolveNarratorForText('lookout3d', 'こんにちは', 'ja').id).toBe('lookout3d');
    expect(resolveNarratorForText('gojo_satoru', 'Hello world', 'en').id).toBe('gojo_satoru');
  });

  it('strips code blocks, inline code, and code lines', () => {
    const raw = 'Here is text. ```ts\nconst x = 1;\n``` Done building!';
    const cleaned = cleanTextForNarration(raw);
    expect(cleaned).not.toContain('const x');
    expect(cleaned).toContain('Here is text.');
    expect(cleaned).toContain('Done building!');
  });

  it('styles English narration naturally without spamming let us go at start and end', () => {
    const styled = styleNarrationScript('The model is built and ready.', NARRATOR_VOICES.lookout3d);
    expect(styled.startsWith('The model')).toBe(true);
  });
});
