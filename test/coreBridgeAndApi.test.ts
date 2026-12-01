import { describe, it, expect, vi, afterEach } from 'vitest';
import http from 'node:http';
import handler from '../api/index';
import { MasterNeuralNetworkBridge, normalizeUserFacingError } from '@/lib/neuralBridge';
import { callMusicMcpTool } from '@/lib/mcpMusicClient';
import { MATH_TOKEN_REGEX, protectMarkdownMath } from '../src/lib/markdownMath';
import { AIMode } from '@/types';

async function callServerlessHandler(url: string, method = 'GET', body?: any) {
  const server = http.createServer((req, res) => {
    void handler(req, res);
  });

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  try {
    const resp = await fetch(`http://127.0.0.1:${addr.port}${url}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await resp.text();
    return { status: resp.status, text };
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}

describe('normalizeUserFacingError', () => {
  it('never returns raw Unknown error strings', () => {
    expect(normalizeUserFacingError('Unknown error')).not.toMatch(/^unknown error$/i);
    expect(normalizeUserFacingError('Unknown error.')).not.toMatch(/^unknown error\.?$/i);
    expect(normalizeUserFacingError('An unknown error occurred')).not.toMatch(/unknown error occurred/i);
    expect(normalizeUserFacingError('')).not.toBe('');
    expect(normalizeUserFacingError('Load failed')).toMatch(/gián đoạn|SSE/i);
    expect(normalizeUserFacingError('<html>502 Bad Gateway</html>', 502, 'Bad Gateway')).toMatch(/502/);
    expect(normalizeUserFacingError('<html>505</html>', 505, 'HTTP Version Not Supported')).toMatch(/505/);
  });

  it('preserves meaningful server diagnostics', () => {
    expect(normalizeUserFacingError('Không tìm thấy API trên máy chủ.')).toBe('Không tìm thấy API trên máy chủ.');
  });
});

describe('MasterNeuralNetworkBridge SSE fallback', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('falls back to /api/v2/kernel/cognitive-tensor when SSE returns HTTP 500 Unknown error', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('neural-matrix-compute')) {
        return new Response(JSON.stringify({ error: 'Unknown error' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ text: 'Fallback OK from cognitive-tensor', sources: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const bridge = new MasterNeuralNetworkBridge();
    const chunks: any[] = [];
    for await (const c of bridge.generateStream([{ role: 'user', parts: [{ text: 'hi' }] }], {}, AIMode.CHAT)) {
      chunks.push(c);
    }

    expect(chunks.map((c) => c.text).join('')).toBe('Fallback OK from cognitive-tensor');
    expect(fetchMock.mock.calls.some((call) => String(call[0]).includes('cognitive-tensor'))).toBe(true);
  });

  it('falls back to /api/v2/kernel/cognitive-tensor when SSE stream closes empty', async () => {
    const emptyStream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(': stream-open\n\ndata: [DONE]\n\n'));
        controller.close();
      },
    });
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('neural-matrix-compute')) {
        return new Response(emptyStream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }
      return new Response(JSON.stringify({ text: 'Recovered reply', sources: [{ title: 'Src', uri: 'https://example.com' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const bridge = new MasterNeuralNetworkBridge();
    const chunks: any[] = [];
    for await (const c of bridge.generateStream([{ role: 'user', parts: [{ text: 'test' }] }], {}, AIMode.CHAT)) {
      chunks.push(c);
    }

    expect(chunks[0].text).toBe('Recovered reply');
    expect(chunks[0].sources).toHaveLength(1);
  });

  it('throws normalized non-empty error when API key is missing instead of running silent fallback', async () => {
    const sseErrStream = new ReadableStream({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(
            `data: ${JSON.stringify({ error: 'Không tìm thấy API trên máy chủ. Vui lòng thiết lập biến môi trường GEMINI_API_KEY.' })}\n\n`
          )
        );
        controller.close();
      },
    });
    const fetchMock = vi.fn(async () => new Response(sseErrStream, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const bridge = new MasterNeuralNetworkBridge();
    await expect(async () => {
      for await (const _ of bridge.generateStream([{ role: 'user', parts: [{ text: 'hi' }] }], {}, AIMode.CHAT)) {
        // consume
      }
    }).rejects.toThrow(/GEMINI_API_KEY/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('MCP Music Client resilience on 503/505', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('falls back to /api/mcp/music/search when POST /api/mcp/music returns 503 or 505', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/api/mcp/music/search')) {
        return new Response(
          JSON.stringify({
            tracks: [{ id: 'track123456', title: 'Fallback Track', channelTitle: 'Artist', thumbnail: '' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('HTTP Version Not Supported', { status: 505 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await callMusicMcpTool('music_player_control', { action: 'play', query: 'Fallback Track' });
    expect(res.action).toBe('play');
    expect(res.tracks).toHaveLength(1);
    expect(res.tracks[0].id).toBe('track123456');
  });
});

describe('Vercel Serverless API Routing (/api/index)', () => {
  it('routes direct /api/health and Vercel rewritten /api/index?__vpath=health to 200 OK', async () => {
    const direct = await callServerlessHandler('/api/health');
    expect(direct.status).toBe(200);
    const directJson = JSON.parse(direct.text);
    expect(directJson).toMatchObject({
      status: 'ok',
      model: 'gemini-3-flash-preview',
      fallbackModels: expect.arrayContaining(['gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-2.5-flash']),
    });
    expect(directJson.fallbackModels).not.toContain('gemini-4-hydrogen');

    const rewritten = await callServerlessHandler('/api/index?__vpath=health');
    expect(rewritten.status).toBe(200);
    const rewrittenJson = JSON.parse(rewritten.text);
    expect(rewrittenJson).toMatchObject({
      status: 'ok',
      model: 'gemini-3-flash-preview',
      fallbackModels: expect.arrayContaining(['gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-2.5-flash']),
    });
    expect(rewrittenJson.fallbackModels).not.toContain('gemini-4-hydrogen');
  });

  it('routes Vercel rewritten /api/index?__vpath=v2/kernel/neural-matrix-compute without 404', async () => {
    const res = await callServerlessHandler(
      '/api/index?__vpath=v2/kernel/neural-matrix-compute',
      'POST',
      { contents: [] }
    );
    expect(res.status).toBe(200);
    expect(res.text).toContain('Dữ liệu hội thoại gửi lên không hợp lệ');
  });

  it('exposes Facebook OAuth status and rejects invalid CSRF state on callback', async () => {
    const statusRes = await callServerlessHandler('/api/auth/facebook/status');
    expect(statusRes.status).toBe(200);
    expect(JSON.parse(statusRes.text)).toMatchObject({
      explorerUrl: 'https://developers.facebook.com/tools/explorer/',
    });

    const cbRes = await callServerlessHandler('/api/auth/facebook/callback?code=fake&state=invalid_state');
    expect(cbRes.status).toBe(200);
    expect(cbRes.text).toContain('FB_OAUTH_ERROR');

    const customUrlRes = await callServerlessHandler('/api/auth/facebook/url', 'POST', {
      appId: '123456789012345',
      appSecret: 'temp_secret_value',
      apiVersion: 'v21.0',
      scope: 'public_profile,pages_show_list',
    });
    expect(customUrlRes.status).toBe(200);
    const customUrlJson = JSON.parse(customUrlRes.text);
    expect(customUrlJson.url).toContain('facebook.com/v21.0/dialog/oauth');
    expect(customUrlJson.url).toContain('client_id=123456789012345');

    const ssrfCustom = await callServerlessHandler('/api/mcp/custom-link', 'POST', {
      url: 'http://127.0.0.1:3000/api/health',
      method: 'GET',
    });
    expect(ssrfCustom.status).toBe(400);

    const ssrfImg = await callServerlessHandler('/api/v2/kernel/image-proxy?url=' + encodeURIComponent('http://169.254.169.254/latest/meta-data/'));
    expect(ssrfImg.status).toBe(403);

    const badTranslate = await callServerlessHandler(
      '/api/index?__vpath=v2/kernel/translate-update-log',
      'POST',
      { items: [], targetLanguage: 'Vietnamese' }
    );
    expect(badTranslate.status).toBe(400);

    const enTranslate = await callServerlessHandler(
      '/api/v2/kernel/translate-update-log',
      'POST',
      {
        header: 'Update Log',
        closeLabel: 'Close',
        items: ['added MCP (demo)', 'added graph drawer'],
        targetLanguage: 'English',
      }
    );
    expect(enTranslate.status).toBe(200);
    expect(JSON.parse(enTranslate.text)).toEqual({
      header: 'Update Log',
      closeLabel: 'Close',
      items: ['added MCP (demo)', 'added graph drawer'],
      language: 'English',
    });

    const badDetectLang = await callServerlessHandler(
      '/api/index?__vpath=v2/kernel/detect-text-language',
      'POST',
      { text: '   ', fileName: 'empty.txt' }
    );
    expect(badDetectLang.status).toBe(400);
  });
});

describe('protectMarkdownMath', () => {
  it('keeps inline LaTeX inside GFM tables and numbered headings intact without shattering rows', () => {
    const sample = [
      '1. Bảng giá trị mẫu (với $y = x^2$)',
      '| $x$ | -3 | -2 | -1 | 0 | 1 | 2 | 3 |',
      '| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |',
      '| **$y = x^2$** | 9 | 4 | 1 | 0 | 1 | 4 | 9 |',
    ].join('\n');

    const { masked, tokens } = protectMarkdownMath(sample);

    expect(tokens).toEqual([
      { math: 'y = x^2', block: false },
      { math: 'x', block: false },
      { math: 'y = x^2', block: false },
    ]);

    const lines = masked.split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatch(/^1\. Bảng giá trị mẫu \(với \uE000TMMATH0\uE001\)$/);
    expect(lines[1]).toBe('| \uE000TMMATH1\uE001 | -3 | -2 | -1 | 0 | 1 | 2 | 3 |');
    expect(lines[2]).toBe('| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |');
    expect(lines[3]).toBe('| **\uE000TMMATH2\uE001** | 9 | 4 | 1 | 0 | 1 | 4 | 9 |');
    expect(masked).not.toContain('__');
  });

  it('preserves inline code spans, currency amounts, escaped dollars, and block $$...$$ math', () => {
    const input = 'Cost is $5 and $10, escaped \\$9, code `$HOME`, block $$\\int_0^1 x^2 dx$$ and inline $a+b$.';
    const { masked, tokens } = protectMarkdownMath(input);

    expect(masked).toContain('`$HOME`');
    expect(masked).toContain('$5 and $10');
    expect(masked).toContain('\\$9');
    expect(tokens).toEqual([
      { math: '\\int_0^1 x^2 dx', block: true },
      { math: 'a+b', block: false },
    ]);

    MATH_TOKEN_REGEX.lastIndex = 0;
    const matches = [...masked.matchAll(MATH_TOKEN_REGEX)];
    expect(matches).toHaveLength(2);
    expect(matches[0][1]).toBe('BLK');
    expect(matches[1][1]).toBeUndefined();

    const mixed = protectMarkdownMath('Price is $5 and $10, while $x = 2$ holds.');
    expect(mixed.masked).toBe('Price is $5 and $10, while \uE000TMMATH0\uE001 holds.');
    expect(mixed.tokens).toEqual([{ math: 'x = 2', block: false }]);
  });
});
