import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import handler from '../api/index';
import {
  detectDirectMusicCommand,
  parseAiMusicDirective,
  stripMusicDirectives,
} from '../src/lib/mcpMusicClient';
import {
  analyzeMusicDisambiguation,
  assertSafePublicHttpUrl,
  clearMcpDebugEvents,
  finishMcpDebugCall,
  getMcpDebugEvents,
  parseLyricsResponseBlocks,
  parseYouTubeViewCount,
  runFacebookMcpAction,
  sanitizeDebugPayload,
  sortMusicTracksByPopularity,
  startMcpDebugCall,
} from '../api/_mcpTools';
import {
  analyzeMusicTaste,
  buildTasteRecommendationQueries,
  rankTasteCandidates,
} from '../src/lib/musicTasteEngine';
import {
  bayesTheorem,
  combinations,
  generateBinomialDistribution,
  generateNormalDistribution,
  generatePoissonDistribution,
  normalCdf,
  toRechartsConfigJson,
} from '../src/lib/probabilityMath';
import { parseAiMcpDirectives, stripAllMcpDirectives } from '../src/lib/mcpHubClient';
import {
  clearLocalFacebookLink,
  clearLocalGoogleLink,
  loadLocalFacebookLink,
  loadLocalGoogleLink,
  sanitizeFacebookPagesForLocal,
  saveLocalFacebookLink,
  saveLocalGoogleLink,
  TM_LINKED_FACEBOOK_STORAGE_KEY,
  TM_LINKED_GOOGLE_STORAGE_KEY,
} from '../src/lib/appStateUtils';
import { buildWorkspaceProject, runWorkspaceBuildCheck } from '../src/lib/workspaceBuilder';
import { extractFilesFromMarkdown } from '../src/lib/fileGenerator';
import { getSystemPrompt } from '../src/lib/neuralBridge';
import { AIMode, Language, WorkspaceFile } from '../src/types';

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

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

describe('MCP Music Client helpers', () => {
  it('detects direct play and playback control commands without false positives on coding phrases', () => {
    expect(detectDirectMusicCommand('bật bài Lạc Trôi')).toEqual({ action: 'play', query: 'Lạc Trôi' });
    expect(detectDirectMusicCommand('mở nhạc chill lofi giúp mình')).toEqual({ action: 'play', query: 'chill lofi' });
    expect(detectDirectMusicCommand('play Nơi Này Có Anh')).toEqual({ action: 'play', query: 'Nơi Này Có Anh' });
    expect(detectDirectMusicCommand('tạm dừng nhạc')).toEqual({ action: 'pause' });
    expect(detectDirectMusicCommand('tiếp tục nhạc')).toEqual({ action: 'resume' });
    expect(detectDirectMusicCommand('qua bài')).toEqual({ action: 'next' });
    expect(detectDirectMusicCommand('bài trước')).toEqual({ action: 'prev' });
    expect(detectDirectMusicCommand('tắt nhạc')).toEqual({ action: 'stop' });

    expect(detectDirectMusicCommand('bật loop')).toEqual({ action: 'loop', loopMode: 'toggle' });
    expect(detectDirectMusicCommand('lặp bài này')).toEqual({ action: 'loop', loopMode: 'one' });
    expect(detectDirectMusicCommand('bật loop danh sách')).toEqual({ action: 'loop', loopMode: 'all' });
    expect(detectDirectMusicCommand('tắt loop')).toEqual({ action: 'loop', loopMode: 'off' });

    expect(detectDirectMusicCommand('mở bài')).toEqual({ action: 'play', autoRecommend: true });
    expect(detectDirectMusicCommand('bật nhạc lên đi')).toEqual({ action: 'play', autoRecommend: true });
    expect(detectDirectMusicCommand('nghe nhạc hợp gu')).toEqual({ action: 'play', autoRecommend: true });

    expect(detectDirectMusicCommand('mở playlist của tôi')).toBeNull();
    expect(detectDirectMusicCommand('tìm lời bài Lạc Trôi')).toEqual({ action: 'lyrics', query: 'Lạc Trôi' });
    expect(detectDirectMusicCommand('dịch lời bài này')).toEqual({ action: 'lyrics', query: '' });

    expect(detectDirectMusicCommand('mở folder code')).toBeNull();
    expect(detectDirectMusicCommand('mở web app lên')).toBeNull();
    expect(detectDirectMusicCommand('bật terminal log')).toBeNull();
    expect(detectDirectMusicCommand('https://www.youtube.com/watch?v=Llw9Q6akRo4&list=RDCLAK5uy_n')).toEqual({
      action: 'play',
      url: 'https://www.youtube.com/watch?v=Llw9Q6akRo4&list=RDCLAK5uy_n',
      query: 'https://www.youtube.com/watch?v=Llw9Q6akRo4&list=RDCLAK5uy_n',
    });
  });

  it('parses and strips AI MCP_MUSIC directives cleanly including loop mode', () => {
    const parsed = parseAiMusicDirective('Đang phát Lạc Trôi cho bạn nhé.\n[[MCP_MUSIC:{"action":"play","query":"Lạc Trôi Sơn Tùng"}]]');
    expect(parsed.directive).toEqual({ action: 'play', query: 'Lạc Trôi Sơn Tùng' });
    expect(parsed.cleanedText).toBe('Đang phát Lạc Trôi cho bạn nhé.');

    const loopParsed = parseAiMusicDirective('Đã bật lặp lại.\n[[MCP_MUSIC:{"action":"loop","mode":"one"}]]');
    expect(loopParsed.directive).toEqual({ action: 'loop', loopMode: 'one', mode: 'one' });
    expect(loopParsed.cleanedText).toBe('Đã bật lặp lại.');

    expect(stripMusicDirectives('Đang xử lý... [[MCP_MUSIC:{"action":"pa')).toBe('Đang xử lý...');
  });
});

describe('Lyrics parser & Taste recommendation algorithm', () => {
  it('parses original lyrics and translation sections accurately', () => {
    const parsed = parseLyricsResponseBlocks([
      'TITLE: Shape of You',
      'ARTIST: Ed Sheeran',
      'ORIGINAL_LANGUAGE: English',
      '===ORIGINAL_LYRICS===',
      'The club is not the best place to find a lover',
      '===TRANSLATED_LYRICS===',
      'Câu lạc bộ không phải nơi lý tưởng nhất để tìm người yêu',
    ].join('\n'));
    expect(parsed.detectedTitle).toBe('Shape of You');
    expect(parsed.detectedArtist).toBe('Ed Sheeran');
    expect(parsed.originalLyrics).toContain('best place to find a lover');
    expect(parsed.translatedLyrics).toContain('Câu lạc bộ không phải nơi');
  });

  it('analyzes taste profile and prioritizes billion-view / fresh favored-artist tracks', () => {
    const now = Date.now();
    const history = [
      { id: 'played-1', title: 'Nơi Này Có Anh', channelTitle: 'Sơn Tùng M-TP Official', thumbnail: '', playCount: 6, lastPlayedAt: now - 1000, firstPlayedAt: now - 100000, tags: ['nơi', 'này', 'anh', 'sơn', 'tùng'] },
      { id: 'played-2', title: 'Thủy Triều', channelTitle: 'Quang Hùng MasterD', thumbnail: '', playCount: 3, lastPlayedAt: now - 60000, firstPlayedAt: now - 200000, tags: ['thủy', 'triều', 'chill'] },
    ];

    const profile = analyzeMusicTaste(history, now);
    expect(profile.topArtists[0]?.name).toBe('Sơn Tùng M-TP');

    const rec = buildTasteRecommendationQueries(history);
    expect(rec.queries.length).toBeGreaterThan(0);
    expect(rec.reason).toContain('Sơn Tùng M-TP');

    const ranked = rankTasteCandidates(
      [
        { id: 'played-1', title: 'Nơi Này Có Anh', channelTitle: 'Sơn Tùng M-TP Official', thumbnail: '' },
        { id: 'fresh-fav', title: 'Chạy Ngay Đi', channelTitle: 'Sơn Tùng M-TP Official', thumbnail: '' },
        { id: 'random-other', title: 'Random Track', channelTitle: 'Other', thumbnail: '' },
      ],
      history,
      profile
    );
    expect(ranked[0].id).toBe('fresh-fav');

    const billionPrioritized = rankTasteCandidates(
      [
        { id: 'low', title: 'Sơn Tùng Mix', channelTitle: 'Sơn Tùng M-TP Official', thumbnail: '', viewCount: 25_000_000 },
        { id: 'b2', title: 'See You Again', channelTitle: 'Wiz Khalifa', thumbnail: '', viewCount: 6_400_000_000 },
        { id: 'b1', title: 'Despacito', channelTitle: 'LuisFonsiVEVO', thumbnail: '', viewCount: 9_100_000_000 },
      ],
      history,
      profile
    );
    expect(billionPrioritized.map((t) => t.id)).toEqual(['b1', 'b2', 'low']);
  });

  it('parses YouTube view strings and prioritizes >= 1B view tracks descending', () => {
    expect(parseYouTubeViewCount('9,181,242,846 views')).toBe(9_181_242_846);
    expect(parseYouTubeViewCount('1.5B views')).toBe(1_500_000_000);
    expect(parseYouTubeViewCount('420M views')).toBe(420_000_000);
    expect(parseYouTubeViewCount('1,2 tỷ lượt xem')).toBe(1_200_000_000);

    const sorted = sortMusicTracksByPopularity([
      { id: 'a', viewCount: 80_000_000 },
      { id: 'b', viewCount: 1_200_000_000 },
      { id: 'c', viewCount: 5_400_000_000 },
      { id: 'd', viewCount: 500_000_000 },
      { id: 'e' },
    ]);
    expect(sorted.map((t) => t.id)).toEqual(['c', 'b', 'd', 'a', 'e']);
  });
});

describe('MCP Music Server (/api/mcp/music & YouTube routes)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('supports initialize and tools/list via JSON-RPC 2.0', async () => {
    const initRes = await callServerlessHandler('/api/mcp/music', 'POST', { jsonrpc: '2.0', id: 1, method: 'initialize' });
    expect(initRes.status).toBe(200);
    expect(JSON.parse(initRes.text).result.serverInfo.name).toBe('ncmusicplayer-mcp');

    const listRes = await callServerlessHandler('/api/mcp/music', 'POST', { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    expect(listRes.status).toBe(200);
    expect(JSON.parse(listRes.text).result.tools.map((t: any) => t.name)).toEqual([
      'music_search', 'music_suggestions', 'music_resolve_url', 'music_player_control', 'music_lyrics',
    ]);
  });

  it('does not expose removed /api/mcp/youtube/playlists route', async () => {
    expect((await callServerlessHandler('/api/mcp/youtube/playlists', 'GET')).status).toBe(404);
  });

  it('calls NCmusicplayer /api/search via MCP tools/call and filters channel entries without track id', async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      if (urlStr.startsWith('https://test1-gamma-navy-38.vercel.app/api/search')) {
        return new Response(
          JSON.stringify([
            { title: 'Sơn Tùng M-TP Official', channelTitle: 'Channel' },
            { id: 'Llw9Q6akRo4', title: 'LẠC TRÔI | OFFICIAL MUSIC VIDEO', thumbnail: 'https://i.ytimg.com/vi/Llw9Q6akRo4/hqdefault.jpg', channelTitle: 'Sơn Tùng M-TP Official' },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (urlStr.startsWith('https://www.youtube.com/results')) return new Response('<html></html>', { status: 200 });
      return originalFetch(input, init);
    }) as any;

    const callRes = await callServerlessHandler('/api/mcp/music', 'POST', {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'music_player_control', arguments: { action: 'play', query: 'Lạc Trôi' } },
    });

    expect(callRes.status).toBe(200);
    const tracks = JSON.parse(callRes.text).result.structuredContent.tracks;
    expect(tracks).toHaveLength(1);
    expect(tracks[0]).toMatchObject({ id: 'Llw9Q6akRo4', title: 'LẠC TRÔI | OFFICIAL MUSIC VIDEO', sourceUrl: 'https://test1-gamma-navy-38.vercel.app' });
  });

  it('falls back seamlessly to YouTube search tracks when upstream NCmusicplayer returns 503 or 505', async () => {
    const sampleYtHtml = `<html><script>var ytInitialData = {"contents":{"videoRenderer":{"videoId":"abc123XYZ99","title":{"runs":[{"text":"Nơi Này Có Anh Official MV"}]},"longBylineText":{"runs":[{"text":"Sơn Tùng M-TP Official"}]},"viewCountText":{"simpleText":"350,000,000 views"}}}};</script></html>`;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      if (urlStr.startsWith('https://test1-gamma-navy-38.vercel.app/api/search')) return new Response('Service Unavailable', { status: 503 });
      if (urlStr.startsWith('https://www.youtube.com/results')) return new Response(sampleYtHtml, { status: 200, headers: { 'Content-Type': 'text/html' } });
      return originalFetch(input, init);
    }) as any;

    const mcpRes = await callServerlessHandler('/api/mcp/music', 'POST', {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'music_search', arguments: { query: 'Nơi Này Có Anh' } },
    });
    expect(mcpRes.status).toBe(200);
    expect(JSON.parse(mcpRes.text).result.structuredContent.tracks[0]).toMatchObject({
      id: 'abc123XYZ99',
      title: 'Nơi Này Có Anh Official MV',
      channelTitle: 'Sơn Tùng M-TP Official',
      viewCount: 350_000_000,
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      if (urlStr.startsWith('https://test1-gamma-navy-38.vercel.app/api/search')) return new Response('HTTP Version Not Supported', { status: 505 });
      if (urlStr.startsWith('https://www.youtube.com/results')) return new Response(sampleYtHtml, { status: 200, headers: { 'Content-Type': 'text/html' } });
      return originalFetch(input, init);
    }) as any;

    const restRes = await callServerlessHandler('/api/mcp/music/search?q=Noi+Nay+Co+Anh', 'GET');
    expect(restRes.status).toBe(200);
    expect(JSON.parse(restRes.text).tracks[0].id).toBe('abc123XYZ99');
  });

  it('validates schema before calling AI on /api/mcp/google-form/ai-fill', async () => {
    const res = await callServerlessHandler('/api/mcp/google-form/ai-fill', 'POST', { schema: { title: 'Empty Form', fields: [] } });
    expect(res.status).toBe(400);
    expect(JSON.parse(res.text).error).toContain('chưa có trường');
  });
});

describe('Probability, MCP Hub Safety, Facebook Helpers & Workspace ES-Module Reliability', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('computes exact combinatorics, binomial, poisson, normal CDF, and Bayes theorem', () => {
    expect(combinations(5, 2)).toBe(10);
    const binom = generateBinomialDistribution(4, 0.5);
    expect(binom.points.reduce((acc, p) => acc + p.probability, 0)).toBeCloseTo(1, 5);
    expect(binom.mean).toBeCloseTo(2, 5);
    expect(generatePoissonDistribution(3, 12).points[3].probability).toBeCloseTo(0.2240418, 4);
    expect(normalCdf(0, 0, 1)).toBeCloseTo(0.5, 4);
    expect(normalCdf(1.96, 0, 1)).toBeCloseTo(0.975, 2);
    expect(bayesTheorem(0.01, 0.99, 0.05).pAGivenB).toBeCloseTo(0.166666, 4);

    const normChartJson = JSON.parse(toRechartsConfigJson(generateNormalDistribution(0, 1, 15), 'Normal N(0,1)', 'line'));
    expect(normChartJson.type).toBe('line');
    expect(normChartJson.data.length).toBe(15);
  });

  it('blocks localhost, private IPv4 ranges, and cloud metadata IPs against SSRF', async () => {
    await expect(assertSafePublicHttpUrl('http://localhost:3000/test')).rejects.toThrow();
    await expect(assertSafePublicHttpUrl('http://127.0.0.1:8080')).rejects.toThrow();
    await expect(assertSafePublicHttpUrl('http://169.254.169.254/latest/meta-data/')).rejects.toThrow();
    await expect(assertSafePublicHttpUrl('http://10.0.0.5/admin')).rejects.toThrow();
  });

  it('detects ambiguous duplicate song names by distinct artists vs explicit artist query', () => {
    const sampleTracks = [
      { id: 'v1', title: 'Chờ Đợi Có Đáng Sợ', thumbnail: '', channelTitle: 'Andiez Official', sourceUrl: '' },
      { id: 'v2', title: 'Chờ Đợi Có Đáng Sợ (Cover)', thumbnail: '', channelTitle: 'Mỹ Tâm', sourceUrl: '' },
      { id: 'v3', title: 'Chờ Đợi Có Đáng Sợ Remix', thumbnail: '', channelTitle: 'DJ Hoang', sourceUrl: '' },
    ];
    expect(analyzeMusicDisambiguation('Chờ Đợi Có Đáng Sợ', sampleTracks).ambiguous).toBe(true);
    expect(analyzeMusicDisambiguation('Chờ Đợi Có Đáng Sợ Andiez', sampleTracks).ambiguous).toBe(false);
  });

  it('builds Facebook Share dialog and inspects managed pages cleanly', async () => {
    const fb: any = await runFacebookMcpAction('build_share_post', { message: 'Chia sẻ công cụ AI mới', link: 'https://example.com' });
    expect(fb).toMatchObject({ ok: true, mode: 'share_dialog' });
    expect(fb.shareUrl).toContain('facebook.com/sharer/sharer.php');

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any) => {
      const url = String(input);
      if (url.includes('/v21.0/me/accounts')) return new Response(JSON.stringify({ data: [{ id: '998877', name: 'HoangHai Dev Page', category: 'Software', access_token: 'page_tok_1' }] }), { status: 200 });
      if (url.includes('/v21.0/me/permissions')) return new Response(JSON.stringify({ data: [{ permission: 'pages_manage_posts', status: 'granted' }] }), { status: 200 });
      if (url.includes('/v21.0/me?')) return new Response(JSON.stringify({ id: '112233', name: 'Hoang Hai' }), { status: 200 });
      return new Response(JSON.stringify({ error: { message: 'unexpected url' } }), { status: 404 });
    });

    const inspected: any = await runFacebookMcpAction('inspect_token', {}, 'user_tok_abc');
    expect(inspected.ok).toBe(true);
    expect(inspected.pages[0].accessToken).toBe('page_tok_1');
    expect(fetchSpy).toHaveBeenCalled();

    const slugLookup: any = await runFacebookMcpAction('lookup_page', { query: 'https://www.facebook.com/hoanghai.dev/' });
    expect(slugLookup.page.id).toBe('hoanghai.dev');
    await expect(runFacebookMcpAction('lookup_page', { query: 'https://evil.example.com/page' })).rejects.toThrow();

    const parsed = parseAiMcpDirectives('Đã quét liên kết xong.\n[[MCP_WEB:{"url":"https://example.com"}]]\n[[MCP_FORM:{"url":"https://docs.google.com/forms/d/e/test/viewform"}]]');
    expect(parsed.directives.web?.url).toBe('https://example.com');
    expect(parsed.directives.form?.url).toContain('docs.google.com/forms');
    expect(parsed.cleanedText).toBe('Đã quét liên kết xong.');
    expect(stripAllMcpDirectives('Đang mở... [[MCP_WEB:{"url":')).toBe('Đang mở...');
  });

  it('routes ES-module HTML apps and provides react-router-dom & recharts shims', () => {
    const res1 = buildWorkspaceProject([
      { path: 'index.html', name: 'index.html', mimeType: 'text/html', size: 120, content: '<!DOCTYPE html><html><body><div id="root"></div><script type="module" src="./main.js"></script></body></html>' },
      { path: 'main.js', name: 'main.js', mimeType: 'text/javascript', size: 80, content: 'import { greet } from "./utils.js"; document.getElementById("root").textContent = greet("TM");' },
      { path: 'utils.js', name: 'utils.js', mimeType: 'text/javascript', size: 60, content: 'export const greet = (n) => "Hello " + n;' },
    ]);
    expect(res1.mode).toBe('web');
    expect(res1.html).toContain('requireModule');

    const res2 = buildWorkspaceProject([
      { path: 'src/App.tsx', name: 'App.tsx', mimeType: 'text/typescript', size: 200, content: `import React from 'react'; import { BrowserRouter, Routes, Route } from 'react-router-dom'; import { ResponsiveContainer, BarChart, Bar } from 'recharts'; export default function App() { return <BrowserRouter><Routes><Route path="/" element={<div>OK</div>} /></Routes></BrowserRouter>; }` },
    ]);
    expect(res2.html).toContain('react-router-dom');
    expect(res2.html).toContain('recharts');
  });
});

describe('MCP Debug Telemetry, Linked Accounts Storage & Folder Extraction', () => {
  beforeEach(() => {
    clearMcpDebugEvents();
    vi.stubGlobal('window', { localStorage: createMemoryStorage() });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('tracks active -> ok/error lifecycle and redacts sensitive credentials', () => {
    const redacted = sanitizeDebugPayload({
      Authorization: 'Bearer super_secret_jwt_token_123',
      accessToken: 'EAAG_raw_facebook_token',
      appSecret: 'fb_app_secret_999',
      nested: { url: 'https://graph.facebook.com/v21.0/me?access_token=EAAG12345&fields=id,name', pageId: '100200300' },
    }) as any;

    expect(redacted.Authorization).toBe('[REDACTED]');
    expect(redacted.accessToken).toBe('[REDACTED]');
    expect(redacted.appSecret).toBe('[REDACTED]');
    expect(redacted.nested.url).toContain('access_token=[REDACTED]');
    expect(redacted.nested.pageId).toBe('100200300');

    const callId = startMcpDebugCall({
      source: 'mcp_jsonrpc',
      endpoint: '/api/mcp/hub',
      method: 'POST',
      toolName: 'facebook_graph_action',
      params: { action: 'list_pages', accessToken: 'EAAG_SECRET_SHOULD_HIDE' },
    });

    const activeList = getMcpDebugEvents();
    expect(activeList[0].status).toBe('active');
    expect((activeList[0].params as any).accessToken).toBe('[REDACTED]');

    const finished = finishMcpDebugCall(callId, {
      httpStatus: 200,
      rawResponse: { jsonrpc: '2.0', result: { pages: [{ id: '123', access_token: 'PAGE_SECRET_TOK' }] } },
    });
    expect(finished?.status).toBe('ok');
    expect((finished?.rawResponse as any).result.pages[0].access_token).toBe('[REDACTED]');

    clearMcpDebugEvents();
    expect(getMcpDebugEvents().length).toBe(0);
  });

  it('persists Google and Facebook metadata safely without storing raw tokens', () => {
    saveLocalGoogleLink({ email: 'user@example.com', displayName: 'Hoang Hai', photoURL: 'https://example.com/avatar.png' });
    expect(loadLocalGoogleLink()?.displayName).toBe('Hoang Hai');
    expect((window as any).localStorage.getItem(TM_LINKED_GOOGLE_STORAGE_KEY)).toContain('Hoang Hai');
    clearLocalGoogleLink();
    expect(loadLocalGoogleLink()).toBeNull();

    const sanitizedPages = sanitizeFacebookPagesForLocal([{ id: 'p1', name: 'My Page', accessToken: 'SECRET_PAGE_TOKEN' } as any]);
    expect((sanitizedPages[0] as any).accessToken).toBeUndefined();

    saveLocalFacebookLink({
      accountUser: { id: 'u1', name: 'FB User' },
      pages: [{ id: 'p1', name: 'My Page', accessToken: 'SECRET_PAGE_TOKEN' } as any],
      pageId: 'p1',
      appId: '1234567890',
      apiVersion: 'v21.0',
      scope: 'public_profile,pages_show_list',
    });

    const loaded = loadLocalFacebookLink();
    expect(loaded?.accountUser?.name).toBe('FB User');
    expect((loaded?.pages[0] as any).accessToken).toBeUndefined();
    expect((window as any).localStorage.getItem(TM_LINKED_FACEBOOK_STORAGE_KEY)).not.toContain('SECRET_PAGE_TOKEN');
    clearLocalFacebookLink();
    expect(loadLocalFacebookLink()).toBeNull();
  });

  it('extracts code filenames, catches brace errors, and preserves translation rules in prompt', () => {
    const files = extractFilesFromMarkdown([
      'FILENAME: `./src/App.tsx`\n```tsx\nexport default function App() { return <div>Hello</div>; }\n```',
      '```ts\n// FILENAME: **src/utils/math.ts**\nexport const add = (a: number, b: number) => a + b;\n```',
    ].join('\n'));
    expect(files.map((f) => f.filename)).toEqual(['src/App.tsx', 'src/utils/math.ts']);

    const makeWsFile = (path: string, content: string): WorkspaceFile => ({ path, name: path.split('/').pop() || path, mimeType: 'text/plain', size: content.length, content, isBinary: false });
    const built = buildWorkspaceProject([
      makeWsFile('index.html', '<html><body><div id="root"></div></body></html>'),
      makeWsFile('src/App.tsx', `import React from 'react'; export default function App() { return <main>Ready</main>; }`),
    ]);
    expect(built.html).toContain('RunnerErrorBoundary');

    const checkBroken = runWorkspaceBuildCheck([
      makeWsFile('index.html', '<html><body><div id="root"></div></body></html>'),
      makeWsFile('src/App.tsx', `export default function App() { if (true) { return <div />; `),
    ]);
    expect(checkBroken.ok).toBe(false);

    const prompt = getSystemPrompt(AIMode.CODE, Language.VIETNAMESE, '', '', false, 2);
    expect(prompt).toContain('CHẠY ĐƯỢC TRONG FOLDER');
    expect(prompt).toContain('Tiếng vùng miền');
    expect(prompt).toContain('Hán-Việt');
    expect(prompt).toContain('Cổ ngữ');
  });
});
