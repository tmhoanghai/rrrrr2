import { describe, expect, it } from 'vitest';
import * as CANNON from 'cannon-es';
import {
  acquireFullscreenLock,
  CURRENT_RELEASE_NAME,
  CURRENT_RELEASE_VERSION,
  getFullscreenLockCount,
  isFullscreenLocked,
  releaseFullscreenLock,
  subscribeFullscreenLock,
  UPDATE_LOG_ENTRIES,
} from '../src/lib/appStateUtils';
import {
  applyChartSortAlgorithm,
  buildHistogramData,
  buildWaterfallData,
  computeBoxStats,
  computeNetworkLayout,
  computeSankeyLayout,
  computeViolinData,
  getCompatibleChartDisplayTypes,
  heapSortChartRows,
  matchGeoShapeValues,
  mergeSortChartRows,
  normalizeChartType,
  normalizeHierarchyData,
  parseChartJsonSafe,
  quickSortChartRows,
  repairChartPayloadDeterministic,
} from '../src/lib/chartData';
import {
  buildBigODataset,
  estimateBigORuntime,
  formatBigOOps,
  parseBigOSpecsFromPayload,
} from '../src/lib/bigOEngine';
import { layoutFlowchartGraph, normalizeFlowchartPayload } from '../src/lib/flowchartEngine';
import {
  analyzeVectors,
  compileMathExpression,
  computeIntegralVisualization,
  detectQuadraticHighlights,
  findFunctionIntersections2D,
  inferMathParameters,
  integrateSimpson,
  normalizeFunctions2D,
  normalizeMathText,
  normalizeVectors,
  numericalDerivative,
  sampleFunction2D,
  sampleSurface3D,
} from '../src/lib/mathGraphEngine';
import {
  buildAlgorithmTrace,
  normalizeAlgorithmKind,
  runBfsTrace,
  runBinarySearchTrace,
  runDfsTrace,
  runDijkstraTrace,
  runTwoPointersTrace,
} from '../src/lib/algorithmVisualizer';
import { buildKinematicsTimeGraph, getKinematicsUnitFactor } from '../src/lib/kinematicsEngine';
import {
  inferMediaMimeType,
  isAudioMedia,
  isNativeMultimodalMedia,
  isVideoMedia,
} from '../src/lib/mediaUtils';
import {
  computePhysicsSummary,
  extractHeightmapGeometryFromPixels,
  generate4DPolytopeFrame,
  generate5DPolytopeFrame,
  normalize4DShape,
  normalize5DShape,
  parseModel3DPayload,
} from '../src/lib/model3dEngine';
import { inferMaterialFromLabel, normalizeMaterialPreset } from '../src/lib/threeMaterials';
import { extractFilesFromMarkdown } from '../src/lib/fileGenerator';
import {
  computePolygonAreaAndPerimeter,
  computeRegularPolygonPoints,
  computeRightAngleMarkerPoints,
  computeShape2DBounds,
  computeShape2DSummary,
  computeStarPoints,
  parseShape2DPayload,
  sanitizeRawSvg,
} from '../src/lib/shape2dEngine';
import { verifyWorkspaceExecution } from '../src/lib/workspaceOps';
import { classifyImplicitVisualIntent, detectDetectiveIntent, getSystemPrompt } from '../src/lib/neuralBridge';
import { normalizeTradingViewInterval } from '../src/lib/tradingView';
import { formatCandleDate, runSixTierTradingAnalysis, type OhlcvBar } from '../api/_tradingTools';
import {
  DEFAULT_TCN_WEIGHT_BUNDLE,
  isValidTcnWeightBundle,
  loadClientTcnWeights,
  runClientTcnInference,
} from '../src/lib/tcnClientEngine';
import { AIMode, Language } from '../src/types';

describe('Universal Chart Engine (25+ Chart Types & 3D Math)', () => {
  it('normalizes all 25+ chart types, math, vector, and 3D aliases cleanly', () => {
    const expectedPairs: Array<[string, string]> = [
      ['bar', 'bar'], ['column', 'bar'], ['grouped_bar', 'grouped_bar'],
      ['stacked_bar', 'stacked_bar'], ['horizontal_bar', 'horizontal_bar'],
      ['line', 'line'], ['pie', 'pie'], ['donut', 'donut'], ['doughnut', 'donut'],
      ['area', 'area'], ['combo', 'combo'], ['composed', 'combo'], ['pictogram', 'pictogram'],
      ['histogram', 'histogram'], ['boxplot', 'boxplot'], ['box_plot', 'boxplot'],
      ['violin', 'violin'], ['scatter', 'scatter'], ['bubble', 'bubble'], ['heatmap', 'heatmap'],
      ['radar', 'radar'], ['waterfall', 'waterfall'], ['funnel', 'funnel'],
      ['treemap', 'treemap'], ['sunburst', 'sunburst'], ['candlestick', 'candlestick'],
      ['ohlc', 'ohlc'], ['gantt', 'gantt'], ['sankey', 'sankey'], ['network', 'network'],
      ['geo', 'choropleth'], ['choropleth', 'choropleth'], ['parabol', 'coordinate_2d'],
      ['parabola', 'coordinate_2d'], ['oxy', 'coordinate_2d'], ['vector', 'vector_2d'],
      ['vector_2d', 'vector_2d'], ['paraboloid', 'surface_3d'], ['surface_3d', 'surface_3d'],
      ['oxyz', 'vector_3d'], ['vector_3d', 'vector_3d'], ['helix', 'parametric_3d'], ['scatter_3d', 'scatter_3d'],
    ];

    for (const [input, expected] of expectedPairs) {
      expect(normalizeChartType(input)).toBe(expected);
    }

    expect(normalizeChartType('unknown', { type: 'unknown', zExpression: 'x^2 + y^2' })).toBe('surface_3d');
    expect(normalizeChartType('unknown', { type: 'unknown', vectors: [{ x: 1, y: 2, z: 3 }] })).toBe('vector_3d');
  });

  it('repairs trailing commas / comments in chart JSON and computes histogram bins from raw values', () => {
    const parsed = parseChartJsonSafe(`{
      // sample
      "type": "histogram",
      "values": [1, 2, 2, 3, 4, 4, 4, 5, 8, 9,],
    }`);
    expect(parsed).not.toBeNull();
    const bins = buildHistogramData(parsed!);
    expect(bins.length).toBeGreaterThanOrEqual(3);
    expect(bins.reduce((acc, b) => acc + b.count, 0)).toBe(10);
  });

  it('computes Box Plot quartiles/outliers and Violin KDE curves accurately', () => {
    const raw = [
      { name: 'Nhóm A', values: [10, 12, 13, 14, 15, 16, 17, 18, 45] },
      { name: 'Nhóm B', min: 5, q1: 10, median: 15, q3: 20, max: 25 },
    ];
    const box = computeBoxStats(raw);
    expect(box.length).toBe(2);
    expect(box[0].median).toBe(15);
    expect(box[0].outliers).toContain(45);
    expect(box[1].q1).toBe(10);

    const violin = computeViolinData(raw, 20);
    expect(violin.length).toBe(2);
    expect(violin[0].density.length).toBe(21);
    expect(violin[0].maxDensity).toBeGreaterThan(0);
  });

  it('computes Waterfall cumulative steps including decreases and totals', () => {
    const steps = buildWaterfallData([
      { name: 'Khởi đầu', value: 100 },
      { name: 'Doanh thu', value: 50 },
      { name: 'Chi phí', value: -30 },
      { name: 'Lợi nhuận', isTotal: true },
    ]);
    expect(steps.length).toBe(4);
    expect(steps[2].start).toBe(150);
    expect(steps[2].end).toBe(120);
    expect(steps[3].isTotal).toBe(true);
    expect(steps[3].delta).toBe(120);
  });

  it('normalizes hierarchical tree and flat grouped data for Treemap & Sunburst', () => {
    const tree = normalizeHierarchyData({
      type: 'treemap',
      title: 'Ngân sách',
      data: [
        { category: 'Kỹ thuật', name: 'Cloud', value: 40 },
        { category: 'Kỹ thuật', name: 'AI', value: 60 },
        { category: 'Marketing', name: 'Ads', value: 30 },
      ],
    });
    expect(tree.children?.length).toBe(2);
    expect(tree.children?.[0].children?.length).toBe(2);
  });

  it('computes Sankey ribbon paths and Network force positions without NaN', () => {
    const sankey = computeSankeyLayout(
      {
        type: 'sankey',
        nodes: [{ name: 'Nguồn A' }, { name: 'Trung gian' }, { name: 'Đầu ra' }],
        links: [
          { source: 'Nguồn A', target: 'Trung gian', value: 80 },
          { source: 'Trung gian', target: 'Đầu ra', value: 80 },
        ],
      },
      600,
      280
    );
    expect(sankey.nodes.length).toBe(3);
    expect(sankey.links.length).toBe(2);
    expect(sankey.links[0].path).toContain('M');

    const net = computeNetworkLayout(
      {
        type: 'network',
        nodes: [{ id: 'n1', label: 'Server' }, { id: 'n2', label: 'Client' }],
        links: [{ source: 'n1', target: 'n2', weight: 2 }],
      },
      600,
      300
    );
    expect(net.nodes.length).toBe(2);
    expect(Number.isFinite(net.nodes[0].x)).toBe(true);
    expect(Number.isFinite(net.nodes[1].y)).toBe(true);
  });

  it('auto-detects Vietnam vs World regions offline for Geo/Choropleth charts', () => {
    const vn = matchGeoShapeValues(
      [
        { name: 'Hà Nội', value: 8.5 },
        { name: 'TP.HCM', value: 9.6 },
        { name: 'Đà Nẵng', value: 1.2 },
      ],
      'auto'
    );
    expect(vn.mode).toBe('vietnam');
    expect(vn.shapes.some((s) => s.id === 'VN_SE' && s.value === 9.6)).toBe(true);

    const world = matchGeoShapeValues(
      [
        { name: 'Vietnam', value: 100 },
        { name: 'Japan', value: 125 },
        { name: 'USA', value: 335 },
      ],
      'auto'
    );
    expect(world.mode).toBe('world');
    expect(world.shapes.some((s) => s.id === 'VN' && s.value === 100)).toBe(true);
  });

  it('compiles math expressions safely, infers parameters, detects parabola vertex, and computes 3D surfaces & vectors', () => {
    const fn = compileMathExpression('a*x^2 - 4x + c');
    expect(fn({ a: 1, c: 3, x: 2 })).toBe(-1);
    expect(compileMathExpression('-x^2 + 1')({ x: 3 })).toBe(-8);

    const fns = normalizeFunctions2D({ expression: 'a*x^2 + b*x + c' });
    const params = inferMathParameters({}, fns);
    expect(params.map((p) => p.name)).toEqual(['a', 'b', 'c']);

    const quad = detectQuadraticHighlights('a*x^2 + b*x + c', { a: 1, b: -4, c: 3 });
    expect(quad.vertex).toEqual([2, -1]);
    expect(quad.roots.sort((a, b) => a - b)).toEqual([1, 3]);

    expect(sampleFunction2D('tan(x)', {}, -3, 3, 120, 15).length).toBeGreaterThanOrEqual(2);

    const surf = sampleSurface3D('x^2 + y^2', {}, [-2, 2], [-2, 2], 10);
    expect(surf.zMin).toBeCloseTo(0, 5);
    expect(surf.zMax).toBeCloseTo(8, 5);

    const vecs = normalizeVectors({
      vectors: [
        { label: 'u', x: 1, y: 0, z: 0 },
        { label: 'v', x: 0, y: 2, z: 0 },
      ],
    });
    const vecStats = analyzeVectors(vecs);
    expect(vecStats.dot).toBe(0);
    expect(vecStats.angleDeg).toBeCloseTo(90, 5);
    expect(vecStats.sum).toEqual([1, 2, 0]);
    expect(vecStats.cross).toEqual([0, 0, 2]);
  });

  it('ignores chart/recharts/mathplot/plot3d blocks during workspace file extraction and documents all charts in system prompt', () => {
    const md = [
      '```chart\n{"type":"donut","data":[{"name":"A","value":10}]}\n```',
      '```mathplot\n{"type":"coordinate_2d","expression":"x^2"}\n```',
      '```plot3d\n{"type":"surface_3d","zExpression":"x^2+y^2"}\n```',
      '```recharts\n{"type":"sankey","nodes":[],"links":[]}\n```',
    ].join('\n');
    expect(extractFilesFromMarkdown(md).length).toBe(0);

    const prompt = getSystemPrompt(AIMode.MATH, Language.VIETNAMESE, '', '', false, 2);
    for (const chartKey of [
      'grouped_bar', 'stacked_bar', 'horizontal_bar', 'donut', 'combo', 'pictogram',
      'histogram', 'boxplot', 'violin', 'scatter', 'bubble', 'heatmap', 'radar',
      'waterfall', 'funnel', 'treemap', 'sunburst', 'candlestick', 'ohlc', 'gantt',
      'sankey', 'network', 'choropleth', 'coordinate_2d', 'vector_2d', 'surface_3d',
      'vector_3d', 'parametric_3d', 'scatter_3d',
    ]) {
      expect(prompt).toContain(chartKey);
    }
  });

  it('normalizes Vietnamese candlestick aliases, resolves compatible displays, and runs QuickSort / MergeSort / HeapSort accurately', () => {
    expect(normalizeChartType('sơ đồ nến')).toBe('candlestick');
    expect(normalizeChartType('biểu đồ nến')).toBe('candlestick');
    expect(normalizeChartType('vẽ nến')).toBe('candlestick');

    const rows = [
      { name: 'Tháng 3', value: 42 },
      { name: 'Tháng 1', value: 85 },
      { name: 'Tháng 2', value: 19 },
      { name: 'Tháng 4', value: 64 },
    ];

    expect(quickSortChartRows(rows, (r) => r.value, 'desc').map((r) => r.value)).toEqual([85, 64, 42, 19]);
    expect(quickSortChartRows(rows, (r) => r.value, 'asc').map((r) => r.value)).toEqual([19, 42, 64, 85]);
    expect(heapSortChartRows(rows, (r) => r.value, 'desc').map((r) => r.value)).toEqual([85, 64, 42, 19]);
    expect(mergeSortChartRows(rows, (a, b) => a.name.localeCompare(b.name, 'vi')).map((r) => r.name)).toEqual([
      'Tháng 1', 'Tháng 2', 'Tháng 3', 'Tháng 4',
    ]);

    const sortedSummary = applyChartSortAlgorithm(rows, 'heapsort_top', 'name', 'value');
    expect(sortedSummary.topLabel).toBe('Tháng 1');
    expect(sortedSummary.topValue).toBe(85);
    expect(sortedSummary.minLabel).toBe('Tháng 2');
    expect(sortedSummary.summary).toContain('HeapSort (Top-K)');

    const candles = [
      { date: 'D1', open: 100, high: 104, low: 99, close: 102 },
      { date: 'D2', open: 102, high: 120, low: 100, close: 118 },
      { date: 'D3', open: 118, high: 122, low: 115, close: 116 },
    ];
    expect(applyChartSortAlgorithm(candles, 'volatility_desc', 'date', 'close').rows[0].date).toBe('D2');
    expect(getCompatibleChartDisplayTypes('candlestick', { type: 'candlestick', data: candles })).toEqual([
      'candlestick', 'ohlc', 'line', 'area', 'bar',
    ]);
    expect(getCompatibleChartDisplayTypes('bar', { type: 'bar', data: rows })).toContain('radar');
  });
});

describe('Fullscreen Bus & Navbar Isolation', () => {
  it('ref-counts fullscreen locks and notifies subscribers accurately', () => {
    const events: Array<{ locked: boolean; count: number }> = [];
    const unsub = subscribeFullscreenLock((locked, count) => {
      events.push({ locked, count });
    });

    expect(isFullscreenLocked()).toBe(false);
    const t1 = acquireFullscreenLock();
    const t2 = acquireFullscreenLock();
    expect(isFullscreenLocked()).toBe(true);
    expect(getFullscreenLockCount()).toBe(2);

    releaseFullscreenLock(t1);
    expect(isFullscreenLocked()).toBe(true);
    expect(getFullscreenLockCount()).toBe(1);

    releaseFullscreenLock(t2);
    releaseFullscreenLock(t2);
    expect(isFullscreenLocked()).toBe(false);
    expect(getFullscreenLockCount()).toBe(0);

    unsub();
    expect(events[0]).toEqual({ locked: false, count: 0 });
    expect(events.some((e) => e.locked && e.count === 2)).toBe(true);
    expect(events[events.length - 1]).toEqual({ locked: false, count: 0 });
  });
});

describe('Big O Complexity Chart Engine & Classification', () => {
  it('recognizes big_o aliases and implicit intent', () => {
    expect(normalizeChartType('big_o')).toBe('big_o');
    expect(normalizeChartType('do_phuc_tap')).toBe('big_o');
    expect(normalizeChartType(undefined, { type: '', complexities: ['O(1)', 'O(log n)', 'O(n^2)'] })).toBe('big_o');
    expect(getCompatibleChartDisplayTypes('big_o', null)).toContain('big_o');
    expect(classifyImplicitVisualIntent('Hãy vẽ đồ thị so sánh độ phức tạp Big O của O(n log n) và O(n^2)').preferChart).toBe(true);
  });

  it('computes accurate asymptotic growth order, linear clamping, and log10 scaling', () => {
    const { specs, nMax } = parseBigOSpecsFromPayload({
      type: 'big_o',
      complexities: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)', 'O(n^2)', 'O(2^n)'],
      nMax: 50,
    });
    expect(nMax).toBe(50);
    expect(specs).toHaveLength(6);

    const linear = buildBigODataset(specs, 50, 20, false);
    const mapLin = new Map(linear.summaries.map((s) => [s.notation, s.opsAtN]));
    expect(mapLin.get('O(1)')).toBe(1);
    expect(mapLin.get('O(n)')).toBe(20);
    expect(mapLin.get('O(n²)')).toBe(400);
    expect(mapLin.get('O(2ⁿ)')).toBe(Math.pow(2, 20));
    expect(mapLin.get('O(log n)')!).toBeLessThan(mapLin.get('O(n)')!);
    expect(mapLin.get('O(n log n)')!).toBeGreaterThan(mapLin.get('O(n)')!);

    const logScaled = buildBigODataset(specs, 50, 20, true);
    expect(logScaled.rows[logScaled.rows.length - 1]['O(2ⁿ)']).toBeCloseTo(Math.log10(Math.pow(2, 50)), 4);
    expect(formatBigOOps(1_500_000)).toBe('1.50M');
    expect(estimateBigORuntime(50)).toBe('< 1 µs');
    expect(estimateBigORuntime(100)).toBe('1.0 µs');
  });
});

describe('Interactive Data Flowchart Engine', () => {
  it('detects flowchart payload variants and builds default Binary Search flowchart', () => {
    expect(normalizeChartType('flowchart')).toBe('flowchart');
    expect(normalizeChartType('so_do_luong')).toBe('flowchart');
    expect(
      normalizeChartType(undefined, {
        type: '',
        nodes: [{ id: 'a', label: 'Start', kind: 'start' }, { id: 'b', label: 'Check', kind: 'decision' }],
        edges: [['a', 'b']],
      })
    ).toBe('flowchart');
    expect(classifyImplicitVisualIntent('Vẽ sơ đồ luồng dữ liệu flowchart cho thuật toán sắp xếp').preferChart).toBe(true);

    const fallback = normalizeFlowchartPayload({ type: 'flowchart' });
    expect(fallback.nodes.some((n) => n.kind === 'decision')).toBe(true);
    expect(fallback.edges.some((e) => e.isBackEdge)).toBe(true);

    const layout = layoutFlowchartGraph(fallback.nodes, fallback.edges);
    expect(layout.nodes.length).toBe(fallback.nodes.length);
    expect(layout.edges.filter((e) => e.isBackEdge).length).toBeGreaterThanOrEqual(1);
    expect(layout.stepsOrder[0]).toBe('start');
    expect(layout.width).toBeGreaterThan(400);
    expect(layout.height).toBeGreaterThan(200);
  });

  it('lays out custom decision diamonds and loop back-edges cleanly', () => {
    const normalized = normalizeFlowchartPayload({
      type: 'flowchart',
      nodes: [
        { id: 's', label: 'Input n', kind: 'io', description: 'Read n' },
        { id: 'loop', label: 'i < n ?', kind: 'decision', description: 'Loop check' },
        { id: 'body', label: 'sum += i', kind: 'process', description: 'Accumulate' },
        { id: 'done', label: 'Return sum', kind: 'end', description: 'Finish' },
      ],
      edges: [
        { from: 's', to: 'loop' },
        { from: 'loop', to: 'body', label: 'True' },
        { from: 'body', to: 'loop', label: 'i++', isBackEdge: true },
        { from: 'loop', to: 'done', label: 'False' },
      ],
    });
    const layout = layoutFlowchartGraph(normalized.nodes, normalized.edges);
    expect(layout.nodes.find((n) => n.id === 'body')!.layer).toBeGreaterThan(layout.nodes.find((n) => n.id === 'loop')!.layer);
    const backEdge = layout.edges.find((e) => e.from === 'body' && e.to === 'loop')!;
    expect(backEdge.isBackEdge).toBe(true);
    expect(backEdge.pathD).toContain('C ');
  });
});

describe('Trading 1m/5m Intraday Formatting & Upgraded 6-Tier Quant Pipeline', () => {
  it('supports 1m and 5m intervals and preserves UTC minutes in candle timestamps', () => {
    expect(normalizeTradingViewInterval('1m')).toBe('1');
    expect(normalizeTradingViewInterval('5m')).toBe('5');
    expect(normalizeTradingViewInterval('1')).toBe('1');
    expect(normalizeTradingViewInterval('5')).toBe('5');

    const ts = Date.UTC(2026, 10, 27, 14, 37, 0);
    expect(formatCandleDate(ts, '1m')).toBe('11-27 14:37');
    expect(formatCandleDate(ts, '5m')).toBe('11-27 14:37');
    expect(formatCandleDate(ts, '1d')).toBe('2026-11-27');
  });

  it('computes Hurst, Garman-Klass vol, OU half-life, Kyle Lambda, L2 Bid/Ask % & 7-modality DL heads', () => {
    const trendingCandles: OhlcvBar[] = Array.from({ length: 120 }, (_, i) => {
      const base = 100 + i * 0.65 + Math.sin(i * 0.45) * 1.1;
      const open = Number((base - 0.25).toFixed(2));
      const close = Number((base + 0.35).toFixed(2));
      return {
        date: formatCandleDate(Date.UTC(2026, 10, 27, 0, 0) + i * 60_000, '1m'),
        open,
        high: Number((Math.max(open, close) + 0.55).toFixed(2)),
        low: Number((Math.min(open, close) - 0.45).toFixed(2)),
        close,
        volume: 1200 + (i % 7) * 180,
      };
    });

    const analysis = runSixTierTradingAnalysis(trendingCandles, {
      orderBookImbalance: 0.24,
      spreadBps: 1.4,
      takerBuyRatio: 0.61,
      estimatedSlippage10kBps: 1.9,
      bestBid: 177.5,
      bestAsk: 177.52,
      bidDepthNotional: 250000,
      askDepthNotional: 155000,
    });

    expect(analysis.tier2_quantitative.hurstExponent).not.toBeNull();
    expect(analysis.tier2_quantitative.hurstExponent!).toBeGreaterThan(0.45);
    expect(analysis.tier2_quantitative.garmanKlassVolPct).not.toBeNull();
    expect(analysis.tier2_quantitative.garmanKlassVolPct!).toBeGreaterThan(0);

    expect(analysis.tier3_microstructure.orderBookStatus).toBe('live_l2_depth');
    expect(analysis.tier3_microstructure.bidAskImbalancePct).toBeCloseTo(24, 1);
    expect(analysis.tier3_microstructure.kylesLambdaBpsPer100k).not.toBeNull();
    expect(analysis.tier3_microstructure.kylesLambdaBpsPer100k!).toBeGreaterThan(0);

    const fv = analysis.tier4_deepLearningPipeline.featureVector;
    expect(Object.keys(fv)).toEqual([
      'ohlcv', 'orderFlow', 'volume', 'volatility', 'marketStructure', 'indicators', 'multiTimeframe',
    ]);
    const heads = analysis.tier4_deepLearningPipeline.modelHeads;
    expect(Number.isFinite(heads.tcnScore)).toBe(true);
    expect(Number.isFinite(heads.patchTstScore)).toBe(true);
    expect(Number.isFinite(heads.transformerScore)).toBe(true);
    expect(heads.ensembleScore).toBeGreaterThan(0);
    expect(
      analysis.tier6_multiModelMeta.metaModel.pUp +
      analysis.tier6_multiModelMeta.metaModel.pDown +
      analysis.tier6_multiModelMeta.metaModel.pNeutral
    ).toBeCloseTo(1, 2);
  });

  it('never fabricates L2 Bid/Ask imbalance when free feed has no L2 depth and computes finite OU half-life', () => {
    const oscillatingCandles: OhlcvBar[] = Array.from({ length: 100 }, (_, i) => {
      const wave = Math.sin(i * 0.7) * 3.5;
      const open = Number((50 + wave * 0.8).toFixed(2));
      const close = Number((50 + wave).toFixed(2));
      return {
        date: formatCandleDate(Date.UTC(2026, 10, 27, 0, 0) + i * 300_000, '5m'),
        open,
        high: Number((Math.max(open, close) + 0.6).toFixed(2)),
        low: Number((Math.min(open, close) - 0.6).toFixed(2)),
        close,
        volume: 850 + (i % 5) * 90,
      };
    });

    const analysis = runSixTierTradingAnalysis(oscillatingCandles, null);
    expect(analysis.tier3_microstructure.orderBookStatus).toBe('unavailable_free_feed');
    expect(analysis.tier3_microstructure.bidAskImbalancePct).toBeNull();
    expect(analysis.tier3_microstructure.obi).toBeNull();
    expect(analysis.tier2_quantitative.meanReversionHalfLifeBars).not.toBeNull();
    expect(analysis.tier2_quantitative.meanReversionHalfLifeBars!).toBeGreaterThan(0);
  });
});

describe('TheMaster ver 2.8 — Knowledge Update: Client-Side Causal Dilated TCN Engine', () => {
  it('provides an ultra-lightweight valid TCN weight bundle (< 6 KB) and loads cleanly on client', async () => {
    expect(isValidTcnWeightBundle(DEFAULT_TCN_WEIGHT_BUNDLE)).toBe(true);
    expect(DEFAULT_TCN_WEIGHT_BUNDLE.dilations).toEqual([1, 2, 4]);
    expect(DEFAULT_TCN_WEIGHT_BUNDLE.receptiveField).toBe(15);
    expect(JSON.stringify(DEFAULT_TCN_WEIGHT_BUNDLE).length).toBeLessThan(6000);

    const loaded = await loadClientTcnWeights();
    expect(loaded.bundle.version).toBe('tcn-v2.8-lite');
    expect(loaded.meta.paramCount).toBe(DEFAULT_TCN_WEIGHT_BUNDLE.paramCount);
  });

  it('predicts directional short-term trend on client and stays consistent with server Tier 4 TCN head', () => {
    const bullishCandles: OhlcvBar[] = Array.from({ length: 60 }, (_, i) => {
      const base = 100 + i * 0.9;
      return {
        date: `2026-11-${String((i % 28) + 1).padStart(2, '0')}`,
        open: Number((base - 0.35).toFixed(2)),
        high: Number((base + 0.75).toFixed(2)),
        low: Number((base - 0.55).toFixed(2)),
        close: Number((base + 0.55).toFixed(2)),
        volume: 1000 + i * 35,
      };
    });
    const bearishCandles: OhlcvBar[] = Array.from({ length: 60 }, (_, i) => {
      const base = 200 - i * 0.9;
      return {
        date: `2026-11-${String((i % 28) + 1).padStart(2, '0')}`,
        open: Number((base + 0.35).toFixed(2)),
        high: Number((base + 0.55).toFixed(2)),
        low: Number((base - 0.75).toFixed(2)),
        close: Number((base - 0.55).toFixed(2)),
        volume: 1000 + i * 35,
      };
    });

    const bullPred = runClientTcnInference(bullishCandles);
    expect(bullPred.runtimeMode).toBe('client-browser');
    expect(bullPred.shortTermTrend).toBe('BULLISH');
    expect(bullPred.directionScore).toBeGreaterThan(0.15);
    expect(bullPred.pUp).toBeGreaterThan(bullPred.pDown);
    expect(bullPred.pUp + bullPred.pDown + bullPred.pNeutral).toBeCloseTo(1, 2);
    expect(bullPred.layerActivations.d1Norm).toBeGreaterThan(0);
    expect(bullPred.layerActivations.d2Norm).toBeGreaterThan(0);
    expect(bullPred.layerActivations.d4Norm).toBeGreaterThan(0);

    const bearPred = runClientTcnInference(bearishCandles);
    expect(bearPred.shortTermTrend).toBe('BEARISH');
    expect(bearPred.directionScore).toBeLessThan(-0.15);
    expect(bearPred.pDown).toBeGreaterThan(bearPred.pUp);

    const serverQuant = runSixTierTradingAnalysis(bullishCandles);
    expect(serverQuant.tier4_deepLearningPipeline.modelHeads.tcnScore).toBeCloseTo(bullPred.directionScore, 3);
    expect(serverQuant.tier4_deepLearningPipeline.modelHeads.tcnVersion).toBe('tcn-v2.8-lite');
  });

  it('registers TheMaster ver 2.8 — Knowledge Update in Update Log metadata', () => {
    expect(CURRENT_RELEASE_VERSION).toBe('TheMaster ver 2.8');
    expect(CURRENT_RELEASE_NAME).toBe('Knowledge Update');
    expect(UPDATE_LOG_ENTRIES[0].version).toContain('TheMaster ver 2.8');
    expect(UPDATE_LOG_ENTRIES[0].title).toContain('Knowledge Update');
  });
});

describe('Algorithm Visualizer Engine (BFS, DFS, Binary Search, Dijkstra, Two Pointers)', () => {
  const sampleNodes = ['1', '2', '3', '4', '5', '6'];
  const sampleEdges = [
    { source: '1', target: '2' },
    { source: '1', target: '3' },
    { source: '2', target: '4' },
    { source: '2', target: '5' },
    { source: '3', target: '6' },
  ];

  it('produces exact level-order BFS trace and distances', () => {
    const { steps, finalOrder } = runBfsTrace(sampleNodes, sampleEdges, '1', false);
    expect(finalOrder).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(steps[steps.length - 1].distances).toEqual({ '1': 0, '2': 1, '3': 1, '4': 2, '5': 2, '6': 2 });
  });

  it('produces exact depth-first pre-order DFS trace', () => {
    expect(runDfsTrace(sampleNodes, sampleEdges, '1', false).finalOrder).toEqual(['1', '2', '4', '5', '3', '6']);
  });

  it('computes synchronized dual BFS vs DFS comparison trace in one chart', () => {
    const res = buildAlgorithmTrace({
      type: 'algorithm_trace',
      algorithm: 'bfs_vs_dfs',
      start: '1',
      nodes: sampleNodes.map((id) => ({ id })),
      edges: sampleEdges.map((e) => [e.source, e.target]),
    });
    expect(res.kind).toBe('bfs_vs_dfs');
    expect(res.finalOrder).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(res.secondaryOrder).toEqual(['1', '2', '4', '5', '3', '6']);
    expect(res.steps[0].secondaryFrontierLabel).toBe('DFS Stack');
  });

  it('runs exact Binary Search trace for found and not-found targets', () => {
    const found = runBinarySearchTrace([23, 2, 56, 8, 12, 5, 38, 16, 72], 23);
    expect(found.sortedArray).toEqual([2, 5, 8, 12, 16, 23, 38, 56, 72]);
    expect(found.foundIndex).toBe(5);
    expect(found.steps[found.steps.length - 1].arrayPointers?.foundIdx).toBe(5);

    const missing = runBinarySearchTrace([2, 5, 8, 12, 16], 10);
    expect(missing.foundIndex).toBeNull();
    expect(missing.steps[missing.steps.length - 1].frontier).toContain('Not found (-1)');
  });

  it('computes exact shortest-path distances in Dijkstra', () => {
    const { steps } = runDijkstraTrace(
      ['A', 'B', 'C', 'D'],
      [
        { source: 'A', target: 'B', weight: 4 },
        { source: 'A', target: 'C', weight: 2 },
        { source: 'C', target: 'B', weight: 1 },
        { source: 'B', target: 'D', weight: 5 },
        { source: 'C', target: 'D', weight: 8 },
      ],
      'A',
      undefined,
      true
    );
    expect(steps[steps.length - 1].distances).toEqual({ A: 0, C: 2, B: 3, D: 8 });
  });

  it('finds exact pair in Two Pointers', () => {
    const { sortedArray, foundPair } = runTwoPointersTrace([14, 1, 8, 4, 6, 11], 15);
    expect(sortedArray).toEqual([1, 4, 6, 8, 11, 14]);
    expect(foundPair).not.toBeNull();
    expect(sortedArray[foundPair![0]] + sortedArray[foundPair![1]]).toBe(15);
  });

  it('resolves algorithm aliases and payload fallback types accurately', () => {
    expect(normalizeAlgorithmKind('Tìm kiếm nhị phân')).toBe('binary_search');
    const trace = buildAlgorithmTrace({ type: 'binary_search', array: [10, 20, 30], target: 20 });
    expect(trace.kind).toBe('binary_search');
    expect(trace.foundIndex).toBe(1);
  });
});

describe('Kinematics & Time Graph Engine (Exact Time / Speed / Distance)', () => {
  it('computes exact unit conversion factor for km/h * min -> km', () => {
    expect(getKinematicsUnitFactor('min', 'km/h', 'km')).toBeCloseTo(1 / 60, 6);
    expect(getKinematicsUnitFactor('h', 'km/h', 'km')).toBeCloseTo(1, 6);
    expect(getKinematicsUnitFactor('s', 'm/s', 'm')).toBeCloseTo(1, 6);
  });

  it('computes exact uniform acceleration v(t) = v0 + a*t and s(t) = 0.5*a*t^2', () => {
    const res = buildKinematicsTimeGraph({
      type: 'time_graph',
      timeUnit: 's',
      speedUnit: 'm/s',
      distanceUnit: 'm',
      phases: [{ duration: 5, v0: 0, a: 4 }],
    });
    const last = res.rows[res.rows.length - 1];
    expect(last.time).toBe(5);
    expect(last['Vận tốc (m/s)']).toBeCloseTo(20, 4);
    expect(last['Quãng đường (m)']).toBeCloseTo(50, 4);
  });

  it('plots multiple objects in ONE time graph and finds exact overtaking/meeting time', () => {
    const res = buildKinematicsTimeGraph({
      type: 'time_graph',
      timeUnit: 'h',
      speedUnit: 'km/h',
      distanceUnit: 'km',
      objects: [
        { name: 'Xe A', startTime: 0, startDistance: 0, phases: [{ duration: 4, v0: 40, a: 0 }] },
        { name: 'Xe B', startTime: 1, startDistance: 0, phases: [{ duration: 3, v0: 60, a: 0 }] },
      ],
    });
    expect(res.distanceSeries).toEqual(['Xe A · s (km)', 'Xe B · s (km)']);
    expect(res.speedSeries).toEqual(['Xe A · v (km/h)', 'Xe B · v (km/h)']);
    expect(res.meetings.length).toBeGreaterThanOrEqual(1);
    expect(res.meetings[0].t).toBeCloseTo(3, 2);
    expect(res.meetings[0].distance).toBeCloseTo(120, 1);
  });

  it('reconciles inconsistent tabular distance rows using exact trapezoidal integral s = ∫v dt', () => {
    const res = buildKinematicsTimeGraph({
      type: 'time_graph',
      timeUnit: 's',
      speedUnit: 'm/s',
      distanceUnit: 'm',
      data: [
        { time: 0, speed: 0, distance: 0 },
        { time: 2, speed: 10, distance: 999 },
        { time: 4, speed: 20, distance: 999 },
      ],
    });
    expect(res.rows[1].distance).toBeCloseTo(10, 4);
    expect(res.rows[2].distance).toBeCloseTo(40, 4);
    expect(res.verifiedPhysicsNote).toContain('s(t)');
  });
});

describe('Chart Type Normalization & Visual Intent Routing', () => {
  it('normalizes time_graph and algorithm_trace aliases', () => {
    expect(normalizeChartType('time_graph')).toBe('time_graph');
    expect(normalizeChartType('van_toc_quang_duong')).toBe('time_graph');
    expect(normalizeChartType('algorithm_trace')).toBe('algorithm_trace');
    expect(normalizeChartType('bfs_vs_dfs')).toBe('algorithm_trace');
    expect(getCompatibleChartDisplayTypes('time_graph', null)).toContain('line');
    expect(getCompatibleChartDisplayTypes('algorithm_trace', null)).toEqual(['algorithm_trace']);
  });

  it('routes teaching algorithm & kinematics time graph prompts to preferChart without hijacking debug tasks', () => {
    const timePrompt = classifyImplicitVisualIntent('vẽ time graph vận tốc quãng đường của 2 xe');
    expect(timePrompt.preferChart).toBe(true);
    expect(timePrompt.suppressVisuals).toBe(false);

    const algoTeach = classifyImplicitVisualIntent('dạy BFS và DFS trong lập trình thi đấu bằng ví dụ minh họa');
    expect(algoTeach.preferChart).toBe(true);
    expect(algoTeach.suppressVisuals).toBe(false);

    expect(classifyImplicitVisualIntent('vẽ ví dụ minh họa binary search từng bước').preferChart).toBe(true);

    const debugPrompt = classifyImplicitVisualIntent('fix lỗi BFS trong main.cpp bị TLE');
    expect(debugPrompt.preferChart).toBe(false);
    expect(debugPrompt.suppressVisuals).toBe(true);
  });
});

describe('mediaUtils MP3/MP4 MIME normalization & multi-variable precision', () => {
  it('normalizes missing, uppercase, and alias audio/video MIME types accurately', () => {
    expect(inferMediaMimeType('song.mp3', '')).toBe('audio/mpeg');
    expect(inferMediaMimeType('TRACK.MP3', 'audio/mp3')).toBe('audio/mpeg');
    expect(inferMediaMimeType('clip.mp4', 'application/octet-stream')).toBe('video/mp4');
    expect(inferMediaMimeType('lecture.mov', '')).toBe('video/quicktime');
    expect(inferMediaMimeType('voice.m4a', 'audio/x-m4a; codecs=mp4a')).toBe('audio/mp4');

    expect(isAudioMedia('', 'podcast.mp3')).toBe(true);
    expect(isVideoMedia('application/octet-stream', 'demo.MP4')).toBe(true);
    expect(isNativeMultimodalMedia('', 'clip.mp4')).toBe(true);
    expect(isNativeMultimodalMedia('', 'audio.mp3')).toBe(true);
    expect(isNativeMultimodalMedia('text/plain', 'notes.txt')).toBe(false);
  });

  it('evaluates time-variable t equations and finds exact multi-function intersections', () => {
    expect(normalizeMathText('s(t) = 40*t + 10')).toBe('40*t + 10');
    expect(normalizeMathText('v(t) = 12 - 2t')).toBe('12 - 2t');

    const segs = sampleFunction2D('s(t) = 40*t', {}, 0, 5, 50, 500);
    expect(segs.length).toBeGreaterThan(0);
    const lastPt = segs[0].points[segs[0].points.length - 1];
    expect(lastPt[0]).toBeCloseTo(5, 4);
    expect(lastPt[1]).toBeCloseTo(200, 4);

    const intersections = findFunctionIntersections2D(
      [
        { id: 'a', expr: '40*t', label: 'Xe A', color: '#2563eb', visible: true },
        { id: 'b', expr: '60*(t - 1)', label: 'Xe B', color: '#059669', visible: true },
      ],
      {},
      0,
      6,
      120
    );
    expect(intersections.length).toBe(1);
    expect(intersections[0].x).toBeCloseTo(3, 3);
    expect(intersections[0].y).toBeCloseTo(120, 2);
  });

  it('builds Mode C multi-function kinematics time_graph with exact crossing point', () => {
    const res = buildKinematicsTimeGraph({
      type: 'time_graph',
      timeUnit: 'h',
      speedUnit: 'km/h',
      distanceUnit: 'km',
      tRange: [0, 5],
      functions: [
        { label: 's_A (km)', expr: '40*t', kind: 'distance' },
        { label: 's_B (km)', expr: '60*(t - 1)', kind: 'distance' },
      ],
    });
    expect(res.rows.length).toBe(49);
    expect(res.distanceSeries).toEqual(['s_A (km)', 's_B (km)']);
    expect(res.meetings.length).toBe(1);
    expect(res.meetings[0].t).toBeCloseTo(3, 3);
    expect(res.meetings[0].distance).toBeCloseTo(120, 2);
  });

  it('supports switching graph traversal mode between BFS, DFS, and BFS vs DFS', () => {
    const basePayload = {
      type: 'algorithm_trace',
      start: 'A',
      nodes: ['A', 'B', 'C', 'D'],
      edges: [['A', 'B'], ['A', 'C'], ['B', 'D']],
    };
    const bfs = buildAlgorithmTrace({ ...basePayload, algorithm: 'bfs' });
    const dfs = buildAlgorithmTrace({ ...basePayload, algorithm: 'dfs' });
    const cmp = buildAlgorithmTrace({ ...basePayload, algorithm: 'bfs_vs_dfs' });

    expect(bfs.kind).toBe('bfs');
    expect(dfs.kind).toBe('dfs');
    expect(cmp.kind).toBe('bfs_vs_dfs');
    expect(bfs.steps[bfs.steps.length - 1].visited).toEqual(['A', 'B', 'C', 'D']);
    expect(dfs.steps[dfs.steps.length - 1].visited).toEqual(['A', 'B', 'D', 'C']);
  });
});

describe('Model 3D / 4D / 5D, Image-to-3D, Physics Inspector & Runtime Verifier', () => {
  it('parses composite 3D design models without requiring coordinate axes', () => {
    const spec = parseModel3DPayload(
      JSON.stringify({
        title: 'Bàn làm việc tối giản',
        category: 'design_3d',
        parts: [
          { id: 'top', label: 'Mặt bàn', type: 'box', position: [0, 0.75, 0], size: [1.8, 0.08, 0.8], color: '#e2e8f0', metalness: 0.2, roughness: 0.4, mass: 8, velocity: [1.5, 0, 0] },
          { id: 'leg1', label: 'Chân trái', type: 'cylinder', position: [-0.75, 0.37, 0], size: [0.05, 0.05, 0.74], mass: 2, velocity: [0, 0, 0] },
        ],
      })
    );

    expect(spec.category).toBe('design_3d');
    expect(spec.showFloor).toBe(false);
    expect(spec.float).toBe(true);
    expect(spec.parts).toHaveLength(2);
    expect(spec.parts[0].mass).toBe(8);
    expect(spec.parts[0].velocity).toEqual([1.5, 0, 0]);

    expect(normalizeMaterialPreset('gạch nung')).toBe('brick');
    expect(normalizeMaterialPreset('đá tự nhiên')).toBe('stone');
    expect(normalizeMaterialPreset('cẩm thạch')).toBe('marble');
    expect(normalizeMaterialPreset('bê tông')).toBe('concrete');
    expect(inferMaterialFromLabel('Tường gạch đỏ')).toBe('brick');
    expect(inferMaterialFromLabel('Cột đá granite')).toBe('stone');

    const texturedSpec = parseModel3DPayload(
      JSON.stringify({
        title: 'Tháp gạch đá',
        parts: [
          { label: 'Thân tường gạch', type: 'box', size: [1, 1, 1] },
          { label: 'Đế', type: 'box', material: 'đá tự nhiên', size: [1.4, 0.2, 1.4] },
        ],
      })
    );
    expect(texturedSpec.parts[0].material).toBe('brick');
    expect(texturedSpec.parts[1].material).toBe('stone');

    const phys = computePhysicsSummary(spec.parts);
    expect(phys.totalMassKg).toBe(10);
    expect(phys.partCount).toBe(2);
    expect(phys.dimensions[0]).toBeGreaterThan(1.5);
    expect(phys.parts[0].speed).toBe(1.5);
    expect(phys.momentOfInertia[0]).toBeGreaterThan(0);
  });

  it('parses 4D polytopes and projects tesseract, 16-cell, 5-cell geometries', () => {
    expect(normalize4DShape('Khối hypercube 4d')).toBe('tesseract');
    expect(normalize4DShape('16-cell')).toBe('16cell');
    expect(normalize4DShape('5-cell simplex')).toBe('5cell');

    const spec = parseModel3DPayload(
      JSON.stringify({ title: 'Tesseract 4D', category: 'shape_4d', model4d: { shape: 'tesseract', size: 1.5, distance4d: 3.0 } })
    );
    expect(spec.category).toBe('shape_4d');
    const f1 = generate4DPolytopeFrame(spec.model4d!, { xw: 0, yw: 0, zw: 0 });
    expect(f1.vertices).toHaveLength(16);
    expect(f1.edges).toHaveLength(32);

    const f2 = generate4DPolytopeFrame(spec.model4d!, { xw: 1.1, yw: 0.4, zw: 0.3 });
    expect(f2.vertices[0]).not.toEqual(f1.vertices[0]);

    const f16 = generate4DPolytopeFrame({ ...spec.model4d!, shape: '16cell' }, { xw: 0.2, yw: 0.1, zw: 0 });
    expect(f16.vertices).toHaveLength(8);
    expect(f16.edges).toHaveLength(24);

    const f5 = generate4DPolytopeFrame({ ...spec.model4d!, shape: '5cell' }, { xw: 0.2, yw: 0.1, zw: 0 });
    expect(f5.vertices).toHaveLength(5);
    expect(f5.edges).toHaveLength(10);
  });

  it('extracts 3D relief solid/wireframe geometry and mass from image pixel data', () => {
    const w = 16;
    const h = 16;
    const pixels = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const bright = x >= 4 && x <= 11 && y >= 4 && y <= 11 ? 240 : 20;
        pixels[idx] = bright;
        pixels[idx + 1] = bright;
        pixels[idx + 2] = 255;
        pixels[idx + 3] = 255;
      }
    }

    const relief = extractHeightmapGeometryFromPixels(pixels, w, h, 16, 16, 1.0, 3.0);
    expect(relief.positions.length).toBe(16 * 16 * 3);
    expect(relief.colors.length).toBe(16 * 16 * 3);
    expect(relief.indices.length).toBe(15 * 15 * 6);
    expect(relief.boundsMax[2]).toBeGreaterThan(relief.boundsMin[2]);
    expect(relief.estimatedMassKg).toBeGreaterThan(0);
  });

  it('extracts filenames cleanly and verifies broken imports vs valid C++ runtime', async () => {
    const md = [
      '### Cập nhật tệp `src/utils/calc.ts`',
      '```ts\nexport function add(a: number, b: number) { return a + b; }\n```',
      '```model3d\n{"title":"Khối lập phương","category":"design_3d","parts":[{"type":"box"}]}\n```',
      '```4d\n{"title":"Tesseract","shape":"tesseract"}\n```',
    ].join('\n');
    const extracted = extractFilesFromMarkdown(md);
    expect(extracted).toHaveLength(1);
    expect(extracted[0].filename).toBe('src/utils/calc.ts');

    const broken = await verifyWorkspaceExecution(
      [
        { path: 'src/App.tsx', name: 'App.tsx', mimeType: 'text/typescript', size: 80, content: `import { doesNotExist } from './helper';\nexport default function App() { return <div>{doesNotExist()}</div>; }` },
        { path: 'src/helper.ts', name: 'helper.ts', mimeType: 'text/typescript', size: 40, content: `export function realFn() { return 42; }` },
      ],
      'broken-app'
    );
    expect(broken.ok).toBe(false);
    expect(broken.stage).toBe('static');
    expect(broken.errors.some((e) => e.includes('doesNotExist'))).toBe(true);

    const validCpp = await verifyWorkspaceExecution(
      [{ path: 'main.cpp', name: 'main.cpp', mimeType: 'text/x-c++src', size: 90, content: `#include <iostream>\nint main() { std::cout << "OK"; return 0; }` }],
      'cpp-ok'
    );
    expect(validCpp.ok).toBe(true);
    expect(validCpp.stage).toBe('passed');
  });

  it('routes 3D/4D/detective intents and simulates Cannon.js gravity collisions accurately', () => {
    expect(classifyImplicitVisualIntent('vẽ mô hình thiết kế ngôi nhà 3d hiện đại')).toMatchObject({ reason: 'explicit_or_implicit_3d_4d', preferModel3D: true, preferChart: false });
    expect(classifyImplicitVisualIntent('vẽ khối tesseract 4d xoay')).toMatchObject({ reason: 'explicit_or_implicit_3d_4d', preferModel3D: true });
    expect(classifyImplicitVisualIntent('vẽ mô hình theo cái ảnh này thành wireframe 3d')).toMatchObject({ reason: 'explicit_or_implicit_3d_4d', preferModel3D: true });
    expect(classifyImplicitVisualIntent('vẽ lộ trình học lập trình web 6 tháng')).toMatchObject({ reason: 'explicit_or_implicit_math_data', preferChart: true, preferModel3D: false });
    expect(classifyImplicitVisualIntent('fix lỗi runtime TypeError is not a function trong folder').suppressVisuals).toBe(true);
    expect(classifyImplicitVisualIntent('vẽ sơ đồ nến BTC 14 ngày qua')).toMatchObject({ preferChart: true, preferModel3D: false });

    const world = new CANNON.World();
    world.gravity.set(0, -9.82, 0);
    world.broadphase = new CANNON.SAPBroadphase(world);
    const groundMat = new CANNON.Material('ground');
    const bodyMat = new CANNON.Material('part');
    world.addContactMaterial(new CANNON.ContactMaterial(groundMat, bodyMat, { restitution: 0.45, friction: 0.35 }));
    world.addContactMaterial(new CANNON.ContactMaterial(bodyMat, bodyMat, { restitution: 0.5, friction: 0.3 }));
    const floor = new CANNON.Body({ mass: 0, material: groundMat, shape: new CANNON.Plane() });
    floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    world.addBody(floor);
    const boxA = new CANNON.Body({ mass: 2, material: bodyMat, shape: new CANNON.Box(new CANNON.Vec3(0.5, 0.5, 0.5)), position: new CANNON.Vec3(0, 0.5, 0) });
    const boxB = new CANNON.Body({ mass: 2, material: bodyMat, shape: new CANNON.Box(new CANNON.Vec3(0.5, 0.5, 0.5)), position: new CANNON.Vec3(0, 2.1, 0) });
    world.addBody(boxA);
    world.addBody(boxB);

    let collisionDetected = false;
    for (let i = 0; i < 60; i++) {
      world.step(1 / 60);
      for (const c of world.contacts) {
        if ((c.bi === boxA && c.bj === boxB) || (c.bi === boxB && c.bj === boxA)) collisionDetected = true;
      }
    }
    expect(boxB.position.y).toBeLessThan(2.1);
    expect(collisionDetected).toBe(true);

    expect(detectDetectiveIntent('điều tra vụ án mất trộm đồng hồ trong phòng kín')).toBe(true);
    expect(detectDetectiveIntent('Suy luận trinh thám tìm hung thủ qua lời khai và manh mối')).toBe(true);
    expect(detectDetectiveIntent('Investigate this murder mystery alibi timeline')).toBe(true);
    expect(detectDetectiveIntent('vẽ sơ đồ nến VNINDEX')).toBe(false);
    expect(detectDetectiveIntent('tính tích phân x^2 từ 0 đến 3')).toBe(false);
    expect(detectDetectiveIntent('viết component React hiển thị bảng giá')).toBe(false);
  });
});

describe('5D Polytope & Integral Calculus Visualization Engines', () => {
  it('generates exact 5D polytope topologies and routes 5D intents', () => {
    expect(normalize5DShape('Khối 5-cube penteract 5D')).toBe('penteract');
    expect(normalize5DShape('5-orthoplex pentacross')).toBe('5orthoplex');
    expect(normalize5DShape('5-simplex hexateron')).toBe('5simplex');
    expect(normalize5DShape('demipenteract half')).toBe('demipenteract');

    const penteract = generate5DPolytopeFrame({ shape: 'penteract', size: 1.2 });
    expect(penteract.vertices).toHaveLength(32);
    expect(penteract.edges).toHaveLength(80);
    expect(penteract.faces.length).toBeGreaterThan(0);

    expect(generate5DPolytopeFrame({ shape: '5orthoplex', size: 1.2 }).vertices).toHaveLength(10);
    expect(generate5DPolytopeFrame({ shape: '5simplex', size: 1.2 }).edges).toHaveLength(15);
    expect(generate5DPolytopeFrame({ shape: 'demipenteract', size: 1.2 }).vertices).toHaveLength(16);
    expect(generate5DPolytopeFrame({ shape: '5torus', size: 1.2 }).edges).toHaveLength(200);

    const parsed = parseModel3DPayload(
      JSON.stringify({ title: 'Penteract 5D', category: 'shape_5d', model5d: { shape: 'penteract', distance5d: 3.6, distance4d: 3.1, xwAngle: 0.4, wvAngle: 0.3 } })
    );
    expect(parsed.category).toBe('shape_5d');
    expect(parsed.model5d?.distance5d).toBe(3.6);
    expect(classifyImplicitVisualIntent('vẽ hình 5 chiều penteract')).toMatchObject({ preferModel3D: true, reason: 'explicit_or_implicit_3d_4d' });
  });

  it('computes definite integral via Simpson/Riemann and repairs malformed chart payloads deterministically', () => {
    expect(integrateSimpson('x^2', {}, 0, 3, 120).signed).toBeCloseTo(9, 4);
    const resSin = integrateSimpson('sin(x)', {}, 0, Math.PI * 2, 160);
    expect(resSin.signed).toBeCloseTo(0, 3);
    expect(resSin.abs).toBeCloseTo(4, 3);
    expect(integrateSimpson('x', {}, 0, 1, 120, 'x^2').signed).toBeCloseTo(1 / 6, 4);

    const viz = computeIntegralVisualization('x^2', {}, 0, 3, 12, 'midpoint');
    expect(viz.slices).toHaveLength(12);
    expect(viz.definiteIntegral).toBeCloseTo(9, 3);
    expect(numericalDerivative('x^2', {}, 2)).toBeCloseTo(4, 3);

    expect(classifyImplicitVisualIntent('vẽ biểu đồ tích phân x^2 từ 0 đến 3').preferChart).toBe(true);
    const normalized = parseChartJsonSafe(JSON.stringify({ type: 'tich_phan', title: 'Tích phân test', functions: [{ expr: 'x^2' }], bounds: [0, 3], slices: 10, riemannMethod: 'trapezoid' }));
    expect(normalized?.type).toBe('integral');
    expect(normalized?.bounds).toEqual([0, 3]);

    const repaired = parseChartJsonSafe(`\`\`\`json\n{type: 'bar', title: 'Doanh thu', showLegend: True, data: [{name: 'Q1', value: 120}, {name: 'Q2', value: 185}]`);
    expect(repaired?.type).toBe('bar');
    expect(repaired?.data).toHaveLength(2);

    const parsedKv = parseChartJsonSafe(repairChartPayloadDeterministic('Thang 1: 40\nThang 2: 75\nThang 3: 60')!);
    expect(parsedKv?.data?.length).toBeGreaterThanOrEqual(3);
  });
});

describe('2D Shape & Geometry Studio Engine', () => {
  it('parses geometric 2D primitives, computes regular polygons, stars, right angles, and bounds', () => {
    const spec = parseShape2DPayload(`{
      // tam giác vuông 3-4-5 + hình tròn nội tiếp + lục giác
      "title": "Tam giác vuông ABC",
      "coordSystem": "cartesian",
      "unit": "cm",
      "shapes": [
        { "type": "triangle", "points": [[0, 0], [4, 0], [0, 3]], "vertexLabels": ["A", "B", "C"] },
        { "type": "right_angle", "vertex": [0, 0], "p1": [4, 0], "p2": [0, 3], "r": 0.4 },
        { "type": "regular_polygon", "cx": 8, "cy": 2, "r": 2, "sides": 6 },
        { "type": "star", "cx": -4, "cy": 2, "outerR": 2, "innerR": 0.8, "starPoints": 5 },
      ],
    }`);

    expect(spec).not.toBeNull();
    expect(spec!.shapes).toHaveLength(4);
    expect(spec!.coordSystem).toBe('cartesian');
    expect(spec!.shapes[2].points).toHaveLength(6);
    expect(spec!.shapes[3].points).toHaveLength(10);

    const triMetrics = computePolygonAreaAndPerimeter([[0, 0], [4, 0], [0, 3]]);
    expect(triMetrics.area).toBeCloseTo(6, 4);
    expect(triMetrics.perimeter).toBeCloseTo(12, 4);

    const ra = computeRightAngleMarkerPoints([0, 0], [4, 0], [0, 3], 0.5);
    expect(ra).not.toBeNull();
    expect(ra![1][0]).toBeCloseTo(0.5, 4);
    expect(ra![1][1]).toBeCloseTo(0.5, 4);

    const bounds = computeShape2DBounds(spec!);
    expect(bounds.minX).toBeLessThan(-5);
    expect(bounds.maxX).toBeGreaterThan(9);

    const summary = computeShape2DSummary(spec!);
    expect(summary.primitiveCount).toBe(4);
    expect(summary.totalArea).toBeGreaterThan(15);

    const hexPts = computeRegularPolygonPoints(0, 0, 5, 6, 0);
    expect(hexPts[0][0]).toBeCloseTo(5, 4);
    expect(computeStarPoints(0, 0, 4, 2, 5)).toHaveLength(10);
  });

  it('sanitizes raw SVG payloads and resolves shape_2d chart aliases cleanly', () => {
    const clean = sanitizeRawSvg(
      '<svg viewBox="0 0 100 100" onload="alert(1)"><script>evil()</script><circle cx="50" cy="50" r="30" fill="#38bdf8" onclick="xss()" /></svg>'
    );
    expect(clean).not.toBeNull();
    expect(clean!.innerContent).not.toContain('<script');
    expect(clean!.innerContent).not.toContain('onclick');
    expect(clean!.sanitizedSvg).toContain('<circle');
    expect(clean!.viewBox).toEqual([0, 0, 100, 100]);

    const parsedSvg = parseShape2DPayload('<svg viewBox="0 0 200 120"><rect x="10" y="10" width="80" height="40" /></svg>');
    expect(parsedSvg?.coordSystem).toBe('screen');
    expect(parsedSvg?.rawSvgViewBox).toEqual([0, 0, 200, 120]);

    expect(normalizeChartType('shape_2d')).toBe('shape_2d');
    expect(normalizeChartType('hinh_2_chieu')).toBe('shape_2d');
  });

  it('routes 2D geometry prompts without colliding with 3D models, math curves, or coding tasks', () => {
    expect(classifyImplicitVisualIntent('vẽ được hình 2 chiều nhé')).toMatchObject({
      preferShape2D: true,
      preferModel3D: false,
      preferChart: false,
      reason: 'explicit_or_implicit_2d_shape',
    });
    expect(classifyImplicitVisualIntent('vẽ hình tam giác vuông ABC cạnh 3 4 5')).toMatchObject({
      preferShape2D: true,
      reason: 'explicit_or_implicit_2d_shape',
    });
    expect(classifyImplicitVisualIntent('vẽ hình lục giác đều và đường tròn ngoại tiếp 2d')).toMatchObject({
      preferShape2D: true,
      reason: 'explicit_or_implicit_2d_shape',
    });
    expect(classifyImplicitVisualIntent('vẽ mô hình 3d hình vuông lập phương')).toMatchObject({
      preferModel3D: true,
      preferShape2D: false,
      reason: 'explicit_or_implicit_3d_4d',
    });
    expect(classifyImplicitVisualIntent('viết code python turtle vẽ hình tròn')).toMatchObject({
      suppressVisuals: true,
      reason: 'code_or_folder',
    });
  });
});

