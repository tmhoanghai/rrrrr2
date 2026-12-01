export type Shape2DCoordSystem = 'cartesian' | 'screen';

export type Shape2DPrimitiveType =
  | 'circle'
  | 'ellipse'
  | 'rect'
  | 'square'
  | 'polygon'
  | 'triangle'
  | 'polyline'
  | 'regular_polygon'
  | 'star'
  | 'line'
  | 'segment'
  | 'ray'
  | 'arrow'
  | 'vector'
  | 'arc'
  | 'angle'
  | 'right_angle'
  | 'point'
  | 'path'
  | 'text';

export interface Shape2DPrimitive {
  id: string;
  type: Shape2DPrimitiveType;
  label?: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  fillOpacity?: number;
  opacity?: number;
  dashed?: boolean;
  // Circle / Ellipse / Arc / Regular polygon / Star center
  cx?: number;
  cy?: number;
  r?: number;
  rx?: number;
  ry?: number;
  outerR?: number;
  innerR?: number;
  sides?: number;
  starPoints?: number;
  rotation?: number; // degrees
  // Rect / Square
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  cornerRadius?: number;
  // Line / Segment / Ray / Arrow / Vector
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  arrowStart?: boolean;
  arrowEnd?: boolean;
  // Polygon / Triangle / Polyline
  points?: Array<[number, number]>;
  closed?: boolean;
  vertexLabels?: string[];
  showVertexDots?: boolean;
  // Arc & Angle
  startAngle?: number; // degrees
  endAngle?: number; // degrees
  vertex?: [number, number];
  p1?: [number, number];
  p2?: [number, number];
  isRightAngle?: boolean;
  // Path & Text
  d?: string;
  text?: string;
  fontSize?: number;
  align?: 'left' | 'center' | 'right';
}

export interface Shape2DBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export interface Shape2DSpec {
  title: string;
  subtitle?: string;
  coordSystem: Shape2DCoordSystem;
  showGrid: boolean;
  showAxes: boolean;
  showLabels: boolean;
  unit?: string;
  background?: string;
  viewBox?: [number, number, number, number];
  shapes: Shape2DPrimitive[];
  rawSvg?: string;
  rawSvgInner?: string;
  rawSvgViewBox?: [number, number, number, number];
}

export interface Shape2DGeometrySummary {
  primitiveCount: number;
  totalArea?: number;
  totalPerimeter?: number;
  primaryMeasureLabel?: string;
}

const DEFAULT_STROKE_PALETTE = [
  '#38bdf8',
  '#34d399',
  '#f59e0b',
  '#a78bfa',
  '#f472b6',
  '#22d3ee',
  '#fb7185',
];

const PRIMITIVE_TYPE_ALIAS: Record<string, Shape2DPrimitiveType> = {
  circle: 'circle',
  hinh_tron: 'circle',
  duong_tron: 'circle',
  ellipse: 'ellipse',
  elip: 'ellipse',
  oval: 'ellipse',
  rect: 'rect',
  rectangle: 'rect',
  hinh_chu_nhat: 'rect',
  square: 'square',
  hinh_vuong: 'square',
  polygon: 'polygon',
  da_giac: 'polygon',
  quad: 'polygon',
  quadrilateral: 'polygon',
  trapezoid: 'polygon',
  parallelogram: 'polygon',
  rhombus: 'polygon',
  hinh_thang: 'polygon',
  hinh_binh_hanh: 'polygon',
  hinh_thoi: 'polygon',
  triangle: 'triangle',
  tam_giac: 'triangle',
  polyline: 'polyline',
  regular_polygon: 'regular_polygon',
  regularpolygon: 'regular_polygon',
  ngon: 'regular_polygon',
  pentagon: 'regular_polygon',
  hexagon: 'regular_polygon',
  heptagon: 'regular_polygon',
  octagon: 'regular_polygon',
  ngu_giac: 'regular_polygon',
  luc_giac: 'regular_polygon',
  bat_giac: 'regular_polygon',
  star: 'star',
  ngoi_sao: 'star',
  line: 'line',
  duong_thang: 'line',
  segment: 'segment',
  doan_thang: 'segment',
  ray: 'ray',
  tia: 'ray',
  arrow: 'arrow',
  mui_ten: 'arrow',
  vector: 'vector',
  arc: 'arc',
  cung_tron: 'arc',
  angle: 'angle',
  goc: 'angle',
  right_angle: 'right_angle',
  rightangle: 'right_angle',
  goc_vuong: 'right_angle',
  point: 'point',
  diem: 'point',
  vertex: 'point',
  dot: 'point',
  path: 'path',
  text: 'text',
  label: 'text',
  chu_thich: 'text',
};

function toFiniteNumber(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function toPoint2D(val: unknown): [number, number] | undefined {
  if (Array.isArray(val) && val.length >= 2) {
    const x = toFiniteNumber(val[0]);
    const y = toFiniteNumber(val[1]);
    if (x !== undefined && y !== undefined) return [x, y];
  }
  if (val && typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    const x = toFiniteNumber(obj.x ?? obj[0]);
    const y = toFiniteNumber(obj.y ?? obj[1]);
    if (x !== undefined && y !== undefined) return [x, y];
  }
  return undefined;
}

function toPointArray(val: unknown): Array<[number, number]> | undefined {
  if (!Array.isArray(val)) return undefined;
  const pts: Array<[number, number]> = [];
  for (const item of val) {
    const pt = toPoint2D(item);
    if (pt) pts.push(pt);
  }
  return pts.length > 0 ? pts : undefined;
}

function normalizePrimitiveType(rawType: unknown, rawObj: Record<string, unknown>): Shape2DPrimitiveType {
  const key = String(rawType || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

  if (key && PRIMITIVE_TYPE_ALIAS[key]) {
    return PRIMITIVE_TYPE_ALIAS[key];
  }
  if (typeof rawObj.d === 'string' && rawObj.d.trim()) return 'path';
  if (Array.isArray(rawObj.points)) {
    return rawObj.points.length === 3 ? 'triangle' : 'polygon';
  }
  if (rawObj.r !== undefined || rawObj.radius !== undefined) return 'circle';
  if (rawObj.x1 !== undefined && rawObj.x2 !== undefined) return 'segment';
  if (rawObj.width !== undefined || rawObj.height !== undefined || rawObj.size !== undefined) return 'rect';
  if (typeof rawObj.text === 'string') return 'text';
  return 'point';
}

export function computeRegularPolygonPoints(
  cx: number,
  cy: number,
  r: number,
  sides: number,
  rotationDeg = 90
): Array<[number, number]> {
  const n = Math.max(3, Math.min(64, Math.round(sides || 6)));
  const radius = Math.max(0.05, Math.abs(r || 2));
  const baseRad = (rotationDeg * Math.PI) / 180;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const theta = baseRad + (i * 2 * Math.PI) / n;
    pts.push([
      Number((cx + radius * Math.cos(theta)).toFixed(4)),
      Number((cy + radius * Math.sin(theta)).toFixed(4)),
    ]);
  }
  return pts;
}

export function computeStarPoints(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  numTips = 5,
  rotationDeg = 90
): Array<[number, number]> {
  const tips = Math.max(3, Math.min(32, Math.round(numTips || 5)));
  const rOut = Math.max(0.1, Math.abs(outerR || 3));
  const rIn = Math.max(0.05, Math.min(rOut * 0.95, Math.abs(innerR || rOut * 0.42)));
  const baseRad = (rotationDeg * Math.PI) / 180;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < tips * 2; i++) {
    const radius = i % 2 === 0 ? rOut : rIn;
    const theta = baseRad + (i * Math.PI) / tips;
    pts.push([
      Number((cx + radius * Math.cos(theta)).toFixed(4)),
      Number((cy + radius * Math.sin(theta)).toFixed(4)),
    ]);
  }
  return pts;
}

export function computePolygonAreaAndPerimeter(points: Array<[number, number]>): {
  area: number;
  perimeter: number;
} {
  if (!points || points.length < 2) return { area: 0, perimeter: 0 };
  let perimeter = 0;
  let signedArea2 = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    perimeter += Math.hypot(x2 - x1, y2 - y1);
    signedArea2 += x1 * y2 - x2 * y1;
  }
  return {
    area: Math.abs(signedArea2) / 2,
    perimeter,
  };
}

export function computeRightAngleMarkerPoints(
  vertex: [number, number],
  p1: [number, number],
  p2: [number, number],
  markerSize = 0.45
): [[number, number], [number, number], [number, number]] | null {
  const vx1 = p1[0] - vertex[0];
  const vy1 = p1[1] - vertex[1];
  const vx2 = p2[0] - vertex[0];
  const vy2 = p2[1] - vertex[1];
  const len1 = Math.hypot(vx1, vy1);
  const len2 = Math.hypot(vx2, vy2);
  if (len1 < 1e-6 || len2 < 1e-6) return null;

  const size = Math.min(markerSize, len1 * 0.35, len2 * 0.35);
  const u1x = (vx1 / len1) * size;
  const u1y = (vy1 / len1) * size;
  const u2x = (vx2 / len2) * size;
  const u2y = (vy2 / len2) * size;

  const a: [number, number] = [vertex[0] + u1x, vertex[1] + u1y];
  const b: [number, number] = [vertex[0] + u1x + u2x, vertex[1] + u1y + u2y];
  const c: [number, number] = [vertex[0] + u2x, vertex[1] + u2y];
  return [a, b, c];
}

export function sanitizeRawSvg(rawSvg: string): {
  sanitizedSvg: string;
  innerContent: string;
  viewBox: [number, number, number, number];
} | null {
  const trimmed = String(rawSvg || '').trim();
  const svgMatch = trimmed.match(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/i);
  if (!svgMatch) return null;

  const attrs = svgMatch[1] || '';
  let inner = svgMatch[2] || '';

  // Strip dangerous script/foreignObject/event handlers/javascript hrefs
  inner = inner
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:href|xlink:href)\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '');

  let vb: [number, number, number, number] = [0, 0, 400, 300];
  const vbMatch = attrs.match(/viewBox\s*=\s*["']([^"']+)["']/i);
  if (vbMatch) {
    const nums = vbMatch[1]
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .filter((n) => Number.isFinite(n));
    if (nums.length === 4 && nums[2] > 0 && nums[3] > 0) {
      vb = [nums[0], nums[1], nums[2], nums[3]];
    }
  } else {
    const wMatch = attrs.match(/\bwidth\s*=\s*["']?(\d+(?:\.\d+)?)/i);
    const hMatch = attrs.match(/\bheight\s*=\s*["']?(\d+(?:\.\d+)?)/i);
    const w = wMatch ? Number(wMatch[1]) : 400;
    const h = hMatch ? Number(hMatch[1]) : 300;
    if (w > 0 && h > 0) vb = [0, 0, w, h];
  }

  return {
    sanitizedSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(' ')}">${inner}</svg>`,
    innerContent: inner,
    viewBox: vb,
  };
}

function repairShapeJsonText(raw: string): string {
  let s = String(raw || '').trim();
  s = s.replace(/^```(?:shape2d|2d|geometry2d|drawing2d|shape|json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  s = s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  s = s.replace(/,\s*([}\]])/g, '$1');
  s = s.replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false').replace(/\bNone\b/g, 'null');
  return s;
}

function normalizePrimitive(raw: Record<string, unknown>, idx: number): Shape2DPrimitive {
  const type = normalizePrimitiveType(raw.type ?? raw.kind ?? raw.shape, raw);
  const stroke = typeof raw.stroke === 'string' && raw.stroke.trim()
    ? raw.stroke.trim()
    : typeof raw.color === 'string' && raw.color.trim()
      ? raw.color.trim()
      : DEFAULT_STROKE_PALETTE[idx % DEFAULT_STROKE_PALETTE.length];

  const isLineLike = type === 'line' || type === 'segment' || type === 'ray' || type === 'arrow' || type === 'vector' || type === 'polyline' || type === 'arc' || type === 'angle' || type === 'right_angle';
  const fill = typeof raw.fill === 'string' && raw.fill.trim()
    ? raw.fill.trim()
    : isLineLike
      ? 'none'
      : type === 'point'
        ? stroke
        : type === 'text'
          ? stroke
          : stroke;

  const fillOpacity = toFiniteNumber(raw.fillOpacity) ?? (raw.fill && raw.fill !== 'none' ? 0.2 : 0.14);
  const strokeWidth = toFiniteNumber(raw.strokeWidth ?? raw.lineWidth) ?? 2;

  const centerPt = toPoint2D(raw.center ?? raw.at ?? raw.pos ?? raw.position);
  const fromPt = toPoint2D(raw.from ?? raw.start ?? raw.a);
  const toPt = toPoint2D(raw.to ?? raw.end ?? raw.b);
  const vertexPt = toPoint2D(raw.vertex ?? raw.corner);
  const p1Pt = toPoint2D(raw.p1 ?? raw.arm1);
  const p2Pt = toPoint2D(raw.p2 ?? raw.arm2);

  let cx = toFiniteNumber(raw.cx ?? raw.centerX) ?? centerPt?.[0];
  let cy = toFiniteNumber(raw.cy ?? raw.centerY) ?? centerPt?.[1];
  let x = toFiniteNumber(raw.x) ?? centerPt?.[0];
  let y = toFiniteNumber(raw.y) ?? centerPt?.[1];

  const diameter = toFiniteNumber(raw.diameter);
  const r = toFiniteNumber(raw.r ?? raw.radius) ?? (diameter !== undefined ? diameter / 2 : undefined);
  const sizeVal = toFiniteNumber(raw.size ?? raw.side ?? raw.sideLength);
  let width = toFiniteNumber(raw.width ?? raw.w) ?? sizeVal;
  let height = toFiniteNumber(raw.height ?? raw.h) ?? (type === 'square' ? width : sizeVal);

  if ((type === 'rect' || type === 'square') && cx !== undefined && cy !== undefined && x === undefined && y === undefined) {
    const w = width ?? 4;
    const h = height ?? (type === 'square' ? w : 3);
    x = cx - w / 2;
    y = cy - h / 2;
    width = w;
    height = h;
  }

  let points = toPointArray(raw.points ?? raw.vertices);
  let sides = toFiniteNumber(raw.sides ?? raw.n);
  const rawNameKey = String(raw.type ?? raw.kind ?? raw.shape ?? '').toLowerCase();
  if (!sides) {
    if (rawNameKey.includes('pentagon') || rawNameKey.includes('ngu_giac')) sides = 5;
    else if (rawNameKey.includes('hexagon') || rawNameKey.includes('luc_giac')) sides = 6;
    else if (rawNameKey.includes('heptagon')) sides = 7;
    else if (rawNameKey.includes('octagon') || rawNameKey.includes('bat_giac')) sides = 8;
  }

  const rotation = toFiniteNumber(raw.rotation ?? raw.angleDeg) ?? (type === 'star' || type === 'regular_polygon' ? 90 : 0);

  if (type === 'regular_polygon' && (!points || points.length < 3)) {
    const polyCx = cx ?? x ?? 0;
    const polyCy = cy ?? y ?? 0;
    const nSides = sides ?? 6;
    const polyR = r ?? (sizeVal ? sizeVal / (2 * Math.sin(Math.PI / Math.max(3, nSides))) : 3);
    points = computeRegularPolygonPoints(polyCx, polyCy, polyR, nSides, rotation);
    cx = polyCx;
    cy = polyCy;
  } else if (type === 'star' && (!points || points.length < 6)) {
    const starCx = cx ?? x ?? 0;
    const starCy = cy ?? y ?? 0;
    const outerR = toFiniteNumber(raw.outerR) ?? r ?? 3;
    const innerR = toFiniteNumber(raw.innerR) ?? outerR * 0.42;
    const tips = toFiniteNumber(raw.starPoints ?? raw.tips ?? raw.pointsCount) ?? 5;
    points = computeStarPoints(starCx, starCy, outerR, innerR, tips, rotation);
    cx = starCx;
    cy = starCy;
  }

  const vertexLabels = Array.isArray(raw.vertexLabels)
    ? raw.vertexLabels.map((v) => String(v))
    : typeof raw.vertexLabels === 'string'
      ? raw.vertexLabels.split(/[\s,]+/).filter(Boolean)
      : undefined;

  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `shape-${idx + 1}`,
    type,
    label: typeof raw.label === 'string' ? raw.label : typeof raw.name === 'string' ? raw.name : undefined,
    fill,
    stroke,
    strokeWidth,
    fillOpacity,
    opacity: toFiniteNumber(raw.opacity) ?? 1,
    dashed: Boolean(raw.dashed || raw.style === 'dashed'),
    cx,
    cy,
    r,
    rx: toFiniteNumber(raw.rx),
    ry: toFiniteNumber(raw.ry),
    outerR: toFiniteNumber(raw.outerR),
    innerR: toFiniteNumber(raw.innerR),
    sides,
    starPoints: toFiniteNumber(raw.starPoints ?? raw.tips),
    rotation,
    x,
    y,
    width,
    height,
    cornerRadius: toFiniteNumber(raw.cornerRadius ?? (type === 'rect' ? raw.rx : undefined)),
    x1: toFiniteNumber(raw.x1) ?? fromPt?.[0],
    y1: toFiniteNumber(raw.y1) ?? fromPt?.[1],
    x2: toFiniteNumber(raw.x2) ?? toPt?.[0],
    y2: toFiniteNumber(raw.y2) ?? toPt?.[1],
    arrowStart: Boolean(raw.arrowStart),
    arrowEnd: Boolean(raw.arrowEnd ?? (type === 'arrow' || type === 'vector' || type === 'ray')),
    points,
    closed: raw.closed !== undefined ? Boolean(raw.closed) : type !== 'polyline',
    vertexLabels,
    showVertexDots: raw.showVertexDots !== undefined ? Boolean(raw.showVertexDots) : Boolean(vertexLabels?.length),
    startAngle: toFiniteNumber(raw.startAngle) ?? 0,
    endAngle: toFiniteNumber(raw.endAngle) ?? 90,
    vertex: vertexPt,
    p1: p1Pt,
    p2: p2Pt,
    isRightAngle: Boolean(raw.isRightAngle ?? (type === 'right_angle')),
    d: typeof raw.d === 'string' ? raw.d : undefined,
    text: typeof raw.text === 'string' ? raw.text : typeof raw.content === 'string' ? raw.content : undefined,
    fontSize: toFiniteNumber(raw.fontSize),
    align: raw.align === 'left' || raw.align === 'right' || raw.align === 'center' ? raw.align : 'center',
  };
}

export function parseShape2DPayload(raw: string): Shape2DSpec | null {
  const input = String(raw || '').trim();
  if (!input) return null;

  // Direct SVG string fallback
  if (/<svg[\s>]/i.test(input) && !input.startsWith('{')) {
    const svgInfo = sanitizeRawSvg(input);
    if (!svgInfo) return null;
    return {
      title: '2D Drawing (SVG)',
      coordSystem: 'screen',
      showGrid: false,
      showAxes: false,
      showLabels: true,
      shapes: [],
      rawSvg: svgInfo.sanitizedSvg,
      rawSvgInner: svgInfo.innerContent,
      rawSvgViewBox: svgInfo.viewBox,
      viewBox: svgInfo.viewBox,
    };
  }

  let parsed: any = null;
  const cleaned = repairShapeJsonText(input);
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
      } catch {
        return null;
      }
    } else {
      return null;
    }
  }

  if (!parsed || typeof parsed !== 'object') return null;

  if (typeof parsed.svg === 'string' && /<svg[\s>]/i.test(parsed.svg)) {
    const svgInfo = sanitizeRawSvg(parsed.svg);
    if (svgInfo) {
      return {
        title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : '2D Drawing (SVG)',
        subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle.trim() : undefined,
        coordSystem: 'screen',
        showGrid: Boolean(parsed.showGrid),
        showAxes: Boolean(parsed.showAxes),
        showLabels: parsed.showLabels !== false,
        unit: typeof parsed.unit === 'string' ? parsed.unit : undefined,
        background: typeof parsed.background === 'string' ? parsed.background : undefined,
        shapes: [],
        rawSvg: svgInfo.sanitizedSvg,
        rawSvgInner: svgInfo.innerContent,
        rawSvgViewBox: svgInfo.viewBox,
        viewBox: svgInfo.viewBox,
      };
    }
  }

  const rawList = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed.shapes)
      ? parsed.shapes
      : Array.isArray(parsed.elements)
        ? parsed.elements
        : Array.isArray(parsed.primitives)
          ? parsed.primitives
          : Array.isArray(parsed.items)
            ? parsed.items
            : Array.isArray(parsed.objects)
              ? parsed.objects
              : Array.isArray(parsed.parts)
                ? parsed.parts
                : [];

  const shapes: Shape2DPrimitive[] = rawList
    .filter((item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => normalizePrimitive(item, idx));

  if (shapes.length === 0) return null;

  const coordSystem: Shape2DCoordSystem =
    parsed.coordSystem === 'screen' || parsed.coordinateSystem === 'screen'
      ? 'screen'
      : 'cartesian';

  let explicitViewBox: [number, number, number, number] | undefined;
  if (Array.isArray(parsed.viewBox) && parsed.viewBox.length === 4) {
    const nums = parsed.viewBox.map(Number);
    if (nums.every(Number.isFinite) && nums[2] > 0 && nums[3] > 0) {
      explicitViewBox = [nums[0], nums[1], nums[2], nums[3]];
    }
  }

  return {
    title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : '2D Geometry',
    subtitle: typeof parsed.subtitle === 'string' && parsed.subtitle.trim() ? parsed.subtitle.trim() : undefined,
    coordSystem,
    showGrid: parsed.showGrid !== undefined ? Boolean(parsed.showGrid) : coordSystem === 'cartesian',
    showAxes: parsed.showAxes !== undefined ? Boolean(parsed.showAxes) : coordSystem === 'cartesian',
    showLabels: parsed.showLabels !== undefined ? Boolean(parsed.showLabels) : true,
    unit: typeof parsed.unit === 'string' && parsed.unit.trim() ? parsed.unit.trim() : undefined,
    background: typeof parsed.background === 'string' ? parsed.background : undefined,
    viewBox: explicitViewBox,
    shapes,
  };
}

function parseSvgPathNumbers(d: string): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const nums = (d.match(/-?\d+(?:\.\d+)?/g) || []).map(Number).filter(Number.isFinite);
  for (let i = 0; i + 1 < nums.length; i += 2) {
    pts.push([nums[i], nums[i + 1]]);
  }
  return pts;
}

export function computeShape2DBounds(spec: Shape2DSpec): Shape2DBounds {
  if (spec.rawSvgViewBox) {
    const [vx, vy, vw, vh] = spec.rawSvgViewBox;
    return { minX: vx, minY: vy, maxX: vx + vw, maxY: vy + vh, width: vw, height: vh };
  }
  if (spec.viewBox) {
    const [vx, vy, vw, vh] = spec.viewBox;
    return { minX: vx, minY: vy, maxX: vx + vw, maxY: vy + vh, width: vw, height: vh };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const expand = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };

  for (const s of spec.shapes) {
    switch (s.type) {
      case 'circle': {
        const cx = s.cx ?? s.x ?? 0;
        const cy = s.cy ?? s.y ?? 0;
        const r = Math.abs(s.r ?? 2);
        expand(cx - r, cy - r);
        expand(cx + r, cy + r);
        break;
      }
      case 'ellipse': {
        const cx = s.cx ?? s.x ?? 0;
        const cy = s.cy ?? s.y ?? 0;
        const rx = Math.abs(s.rx ?? s.r ?? 3);
        const ry = Math.abs(s.ry ?? s.r ?? 2);
        expand(cx - rx, cy - ry);
        expand(cx + rx, cy + ry);
        break;
      }
      case 'rect':
      case 'square': {
        const x = s.x ?? 0;
        const y = s.y ?? 0;
        const w = Math.abs(s.width ?? 4);
        const h = Math.abs(s.height ?? (s.type === 'square' ? w : 3));
        expand(x, y);
        expand(x + w, y + h);
        break;
      }
      case 'polygon':
      case 'triangle':
      case 'polyline':
      case 'regular_polygon':
      case 'star': {
        for (const pt of s.points || []) {
          expand(pt[0], pt[1]);
        }
        break;
      }
      case 'line':
      case 'segment':
      case 'ray':
      case 'arrow':
      case 'vector': {
        expand(s.x1 ?? 0, s.y1 ?? 0);
        expand(s.x2 ?? 3, s.y2 ?? 2);
        break;
      }
      case 'arc': {
        const cx = s.cx ?? s.x ?? 0;
        const cy = s.cy ?? s.y ?? 0;
        const r = Math.abs(s.r ?? 2);
        expand(cx - r, cy - r);
        expand(cx + r, cy + r);
        break;
      }
      case 'angle':
      case 'right_angle': {
        if (s.vertex) expand(s.vertex[0], s.vertex[1]);
        if (s.p1) expand(s.p1[0], s.p1[1]);
        if (s.p2) expand(s.p2[0], s.p2[1]);
        if (s.cx !== undefined && s.cy !== undefined) {
          const r = Math.abs(s.r ?? 1);
          expand(s.cx - r, s.cy - r);
          expand(s.cx + r, s.cy + r);
        }
        break;
      }
      case 'point':
      case 'text': {
        expand(s.x ?? s.cx ?? 0, s.y ?? s.cy ?? 0);
        break;
      }
      case 'path': {
        if (s.d) {
          for (const [px, py] of parseSvgPathNumbers(s.d)) {
            expand(px, py);
          }
        }
        break;
      }
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return { minX: -5, minY: -4, maxX: 5, maxY: 4, width: 10, height: 8 };
  }

  const rawW = Math.max(1, maxX - minX);
  const rawH = Math.max(1, maxY - minY);
  const padX = Math.max(0.8, rawW * 0.16);
  const padY = Math.max(0.8, rawH * 0.16);

  const bx0 = minX - padX;
  const by0 = minY - padY;
  const bx1 = maxX + padX;
  const by1 = maxY + padY;

  return {
    minX: bx0,
    minY: by0,
    maxX: bx1,
    maxY: by1,
    width: bx1 - bx0,
    height: by1 - by0,
  };
}

export function computeShape2DSummary(spec: Shape2DSpec): Shape2DGeometrySummary {
  const closedShapes = spec.shapes.filter((s) =>
    ['circle', 'ellipse', 'rect', 'square', 'polygon', 'triangle', 'regular_polygon', 'star'].includes(s.type)
  );

  let totalArea = 0;
  let totalPerimeter = 0;
  let hasMeasurements = false;

  for (const s of closedShapes) {
    if (s.type === 'circle') {
      const r = Math.abs(s.r ?? 2);
      totalArea += Math.PI * r * r;
      totalPerimeter += 2 * Math.PI * r;
      hasMeasurements = true;
    } else if (s.type === 'ellipse') {
      const rx = Math.abs(s.rx ?? s.r ?? 3);
      const ry = Math.abs(s.ry ?? s.r ?? 2);
      totalArea += Math.PI * rx * ry;
      // Ramanujan approximation
      const h = ((rx - ry) * (rx - ry)) / ((rx + ry) * (rx + ry));
      totalPerimeter += Math.PI * (rx + ry) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
      hasMeasurements = true;
    } else if (s.type === 'rect' || s.type === 'square') {
      const w = Math.abs(s.width ?? 4);
      const h = Math.abs(s.height ?? (s.type === 'square' ? w : 3));
      totalArea += w * h;
      totalPerimeter += 2 * (w + h);
      hasMeasurements = true;
    } else if (s.points && s.points.length >= 3 && s.closed !== false) {
      const metrics = computePolygonAreaAndPerimeter(s.points);
      totalArea += metrics.area;
      totalPerimeter += metrics.perimeter;
      hasMeasurements = true;
    }
  }

  return {
    primitiveCount: spec.shapes.length,
    totalArea: hasMeasurements ? Number(totalArea.toFixed(2)) : undefined,
    totalPerimeter: hasMeasurements ? Number(totalPerimeter.toFixed(2)) : undefined,
  };
}
