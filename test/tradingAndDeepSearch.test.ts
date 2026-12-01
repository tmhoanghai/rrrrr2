import { describe, it, expect } from 'vitest';
import http from 'node:http';
import handler from '../api/index';
import { AIMode, Language, WorkspaceFile } from '../src/types';
import {
  buildCanvasCommandsHtml,
  buildPythonVisualRunnerHtml,
  hasPythonVisualLibrary,
} from '../src/lib/graphicsGameRunner';
import { runCppProject, runJavaProject } from '../src/lib/polyglotRunner';
import {
  WORKSPACE_TEMPLATES,
  buildWorkspaceProject,
  runWorkspaceBuildCheck,
} from '../src/lib/workspaceBuilder';
import {
  analyzeMicrostructure,
  analyzeOhlcvCandles,
  analyzePriceAction,
  analyzeQuantitative,
  computeAtr,
  computeBollingerBands,
  computeEma,
  computeMacd,
  computePivotLevels,
  computeRsi,
  extractTickersFromPrompt,
  normalizeTradingSymbol,
  OhlcvBar,
  runSixTierTradingAnalysis,
} from '../api/_tradingTools';
import {
  buildTradingViewWidgetUrl,
  isStockTickerSymbol,
  resolveTradingViewSymbol,
} from '../src/lib/tradingView';
import {
  computeDdosMapLayout,
  normalizeChartType,
  normalizeRadarData,
} from '../src/lib/chartData';
import { classifyDomainTld } from '../api/_mcpTools';
import { getSystemPrompt } from '../src/lib/neuralBridge';

const mk = (path: string, content: string): WorkspaceFile => ({
  path,
  name: path.split('/').pop() || path,
  mimeType: 'text/plain',
  size: content.length,
  content,
  isBinary: false,
});

async function callServerlessHandler(url: string, method = 'GET', body?: any) {
  const server = http.createServer((req, res) => {
    void handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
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
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Cross-Language Graphics & Game Runners', () => {
  it('detects Python visual libraries (pygame, turtle, matplotlib) and ignores plain scripts', () => {
    expect(hasPythonVisualLibrary('import pygame\npygame.init()')).toBe(true);
    expect(hasPythonVisualLibrary('from turtle import *\nforward(100)')).toBe(true);
    expect(hasPythonVisualLibrary('import matplotlib.pyplot as plt')).toBe(true);
    expect(hasPythonVisualLibrary('print("hello world")')).toBe(false);
  });

  it('builds self-contained HTML5 Pyodide canvas runner and command canvas renderer', () => {
    const html = buildPythonVisualRunnerHtml([mk('main.py', 'import pygame\npygame.init()\nprint("ready")')], 'main.py');
    expect(html).toContain('pyodide.js');
    expect(html).toContain('tm-stage');
    expect(html).toContain('console-toggle');
    expect(html).toContain('matplotlib');

    const cmdHtml = buildCanvasCommandsHtml(
      [
        { op: 'clear', args: ['#0b1220'] },
        { op: 'color', args: ['#38bdf8'] },
        { op: 'fillRect', args: [20, 30, 120, 80] },
        { op: 'fillCircle', args: [200, 140, 40] },
        { op: 'text', args: ['Graphics2D OK', 50, 220] },
      ],
      'Canvas Test'
    );
    expect(cmdHtml).toContain('Graphics2D OK');
    expect(cmdHtml).toContain('fillRect');
  });

  it('builds workspace pygame-arcade template into interactive web mode cleanly', () => {
    const tpl = WORKSPACE_TEMPLATES.find((t) => t.id === 'pygame-arcade')!;
    expect(runWorkspaceBuildCheck(tpl.files, tpl.folderName).ok).toBe(true);

    const built = buildWorkspaceProject(tpl.files);
    expect(built.mode).toBe('web');
    expect(built.html).toContain('pyodide.js');
    expect(built.framework).toContain('Python Graphics');
  });

  it('records C++ graphics.h, raylib.h, and Java Swing/AWT drawCommands cleanly', () => {
    const bgiRes = runCppProject([
      mk('bgi.cpp', `#include <graphics.h>\nint main() {\n  initgraph(0, 0, "");\n  setcolor(YELLOW);\n  circle(300, 200, 50);\n  rectangle(100, 100, 220, 180);\n  outtextxy(120, 50, "BGI Frame");\n  return 0;\n}`),
    ]);
    expect(bgiRes.ok).toBe(true);
    expect(bgiRes.drawCommands?.some((c) => c.op === 'circle')).toBe(true);
    expect(bgiRes.drawCommands?.some((c) => c.op === 'text' && c.args[0] === 'BGI Frame')).toBe(true);

    const rayRes = runCppProject([
      mk('game.cpp', `#include "raylib.h"\nint main() {\n  InitWindow(640, 400, "Demo");\n  while (!WindowShouldClose()) {\n    BeginDrawing(); ClearBackground(BLACK);\n    DrawRectangle(40, 50, 100, 60, BLUE); DrawCircle(320, 200, 35, RED); DrawText("Raylib OK", 20, 20, 20, WHITE);\n    EndDrawing();\n  }\n  return 0;\n}`),
    ]);
    expect(rayRes.ok).toBe(true);
    expect(rayRes.drawCommands?.some((c) => c.op === 'fillRect')).toBe(true);
    expect(rayRes.drawCommands?.some((c) => c.op === 'text' && c.args[0] === 'Raylib OK')).toBe(true);

    const javaRes = runJavaProject([
      mk('CanvasDemo.java', `import javax.swing.*; import java.awt.*;\npublic class CanvasDemo extends JPanel {\n  @Override protected void paintComponent(Graphics g) {\n    super.paintComponent(g); Graphics2D g2 = (Graphics2D) g;\n    g2.setColor(Color.CYAN); g2.fillRect(30, 40, 140, 90);\n    g2.setColor(Color.ORANGE); g2.fillOval(220, 100, 80, 80);\n    g2.drawString("Swing Render", 30, 200);\n  }\n  public static void main(String[] args) { JFrame f = new JFrame("Java Game"); f.add(new CanvasDemo()); f.setSize(640, 420); f.setVisible(true); }\n}`),
    ]);
    expect(javaRes.ok).toBe(true);
    expect(javaRes.drawCommands?.some((c) => c.op === 'fillOval')).toBe(true);
    expect(javaRes.drawCommands?.some((c) => c.op === 'text' && c.args[0] === 'Swing Render')).toBe(true);
  });
});

describe('Trading AI Engine, TradingView & Radar/DDoS Visuals', () => {
  it('normalizes symbols, resolves TradingView tickers, and extracts tickers from prompts', () => {
    expect(normalizeTradingSymbol('btc')).toMatchObject({ symbol: 'BTCUSDT', market: 'crypto' });
    expect(normalizeTradingSymbol('ETH/USDT')).toMatchObject({ symbol: 'ETHUSDT', market: 'crypto' });
    expect(normalizeTradingSymbol('vàng')).toMatchObject({ symbol: 'GC=F', market: 'yahoo' });
    expect(normalizeTradingSymbol('vnindex')).toMatchObject({ symbol: '^VNINDEX', market: 'yahoo' });
    expect(normalizeTradingSymbol('FPT')).toMatchObject({ symbol: 'FPT.VN', market: 'yahoo' });

    expect(extractTickersFromPrompt('Phân tích BTC và giá vàng hôm nay kèm cổ phiếu NVDA').map((t) => t.symbol)).toEqual(
      expect.arrayContaining(['GC=F', 'BTCUSDT', 'NVDA'])
    );

    expect(resolveTradingViewSymbol('BTC').tvSymbol).toBe('BINANCE:BTCUSDT');
    expect(resolveTradingViewSymbol('GOLD').tvSymbol).toBe('OANDA:XAUUSD');
    expect(resolveTradingViewSymbol('EURUSD').tvSymbol).toBe('FX:EURUSD');
    expect(resolveTradingViewSymbol('FPT')).toMatchObject({ tvSymbol: 'HOSE:FPT', exchange: 'HOSE', marketType: 'vn_stock' });
    expect(resolveTradingViewSymbol('NVDA')).toMatchObject({ tvSymbol: 'NASDAQ:NVDA', exchange: 'NASDAQ', marketType: 'us_stock' });

    expect(isStockTickerSymbol('FPT')).toBe(true);
    expect(isStockTickerSymbol('BTCUSDT')).toBe(false);
    expect(buildTradingViewWidgetUrl({ symbol: 'HOSE:FPT', interval: 'D', theme: 'dark' })).toContain('symbol=HOSE%3AFPT');
  });

  it('computes EMA, RSI, MACD, Bollinger, ATR, Pivot Levels & all 6 quantitative tiers', () => {
    const candles: OhlcvBar[] = Array.from({ length: 65 }, (_, idx) => {
      const wave = Math.sin(idx / 3.2) * 3.5;
      const trend = idx * 0.9;
      const open = 100 + trend + wave - 0.6;
      const close = 100 + trend + wave + 0.7;
      return {
        date: `2026-02-${String((idx % 28) + 1).padStart(2, '0')}`,
        open,
        high: Math.max(open, close) + 1.8,
        low: Math.min(open, close) - 1.5,
        close,
        volume: 15000 + idx * 450,
      };
    });

    const closes = candles.map((c) => c.close);
    expect(computeEma(closes, 9).length).toBeGreaterThan(10);
    expect(computeRsi(closes, 14)!).toBeGreaterThan(50);
    expect(computeMacd(closes)).not.toBeNull();
    const bb = computeBollingerBands(closes, 20, 2)!;
    expect(bb.upper).toBeGreaterThan(bb.middle);
    expect(computeAtr(candles, 14)!).toBeGreaterThan(0);
    expect(computePivotLevels(110, 100, 105)).toMatchObject({ pivot: 105, r1: 110, s1: 100 });
    expect(analyzeOhlcvCandles(candles).trend).toBe('bullish');

    expect(analyzePriceAction(candles).swingSequence.length).toBeGreaterThan(2);
    expect(analyzeQuantitative(candles).garchAnnualizedVolPct).toBeGreaterThan(0);
    expect(analyzeMicrostructure(candles, null).obi).toBeNull();

    const full = runSixTierTradingAnalysis(candles, null);
    expect(full.tier4_deepLearningPipeline.outOfSampleValidation.length).toBeGreaterThanOrEqual(4);
    expect(full.tier5_reinforcementLearning.policyFamily).toBe('PPO / SAC / DQN');
    const meta = full.tier6_multiModelMeta.metaModel;
    expect(meta.pUp + meta.pDown + meta.pNeutral).toBeCloseTo(1, 2);
  });

  it('validates quote/stock-chart API params, radar aliases, DDoS map layout, and TLD classification', async () => {
    expect((await callServerlessHandler('/api/trading/quote')).status).toBe(400);
    expect((await callServerlessHandler('/api/trading/stock-chart')).status).toBe(400);

    const tradingPrompt = getSystemPrompt(AIMode.TRADING, Language.VIETNAMESE, '', '', false, 2);
    expect(tradingPrompt).toContain('```tradingview');
    expect(tradingPrompt).toContain('TP1/TP2');
    expect(getSystemPrompt(AIMode.RESEARCH, Language.VIETNAMESE, '', '', false, 2)).toContain('Deep Search');

    expect(normalizeChartType('spider_chart')).toBe('radar');
    const r1 = normalizeRadarData({
      type: 'radar',
      data: [{ subject: 'Tốc độ', 'Model A': '88', 'Model B': 74 }, { subject: 'Ổn định', 'Model A': 85, 'Model B': 79 }],
    });
    expect(r1.series).toEqual(['Model A', 'Model B']);

    expect(normalizeChartType('attack_map')).toBe('ddos_map');
    const layout = computeDdosMapLayout({
      type: 'ddos_map',
      unit: 'Gbps',
      attacks: [{ source: 'CN', target: 'VN', type: 'SYN Flood', volume: 145 }, { source: 'RU', target: 'US', type: 'UDP Amplification', volume: 220 }],
    });
    expect(layout.totalVolume).toBe(365);
    expect(layout.arcs).toHaveLength(2);

    expect(classifyDomainTld('chinhphu.gov.vn').tldCategory).toBe('trusted');
    expect(classifyDomainTld('free-claim.tk').tldCategory).toBe('high_risk');
  });

  it('catches placeholder comments, TS-in-JS, unclosed parens, and unbalanced JSX tags', () => {
    expect(runWorkspaceBuildCheck([mk('src/App.tsx', 'export default function App() {\n  // ...\n  return <div>Hi</div>;\n}')]).ok).toBe(false);
    expect(runWorkspaceBuildCheck([mk('src/helper.js', 'interface UserProps { name: string }\nexport const x = 1;')]).ok).toBe(false);
    expect(runWorkspaceBuildCheck([mk('src/calc.ts', 'export function f(a: number) { return (a + 1; }')]).ok).toBe(false);
    expect(runWorkspaceBuildCheck([mk('src/App.tsx', 'export default function App() { return <div><span>Hi</span>; }')]).ok).toBe(false);
  });
});
