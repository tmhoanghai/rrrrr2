import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  Grid3x3,
  Maximize2,
  Minimize2,
  RotateCcw,
  Shapes,
  Tag,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  computeRightAngleMarkerPoints,
  computeShape2DBounds,
  computeShape2DSummary,
  parseShape2DPayload,
  Shape2DPrimitive,
} from '../lib/shape2dEngine';
import { acquireFullscreenLock, releaseFullscreenLock } from '../lib/appStateUtils';
import { triggerBlobDownload } from '../lib/fileGenerator';
import { getUiExtras } from '../lib/i18nExtended';
import type { Language } from '../types';

export interface Shape2DPanelProps {
  config: string;
  theme?: 'dark' | 'light';
  isStreaming?: boolean;
  language?: Language | string;
}

function niceGridStep(span: number): number {
  const rough = Math.max(1e-6, span / 8);
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / pow;
  if (norm < 1.5) return pow;
  if (norm < 3.5) return 2 * pow;
  if (norm < 7.5) return 5 * pow;
  return 10 * pow;
}

function formatTickValue(val: number): string {
  if (Math.abs(val) < 1e-9) return '0';
  if (Math.abs(val) >= 1000 || Math.abs(val) < 0.01) {
    return val.toExponential(1);
  }
  return Number(val.toFixed(2)).toString();
}

export const Shape2DPanel: React.FC<Shape2DPanelProps> = ({
  config,
  theme = 'dark',
  isStreaming = false,
  language,
}) => {
  const s2d = getUiExtras(language).shape2d;
  const spec = useMemo(() => parseShape2DPayload(config), [config]);
  const isLight = theme === 'light';

  const stageRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [viewport, setViewport] = useState<{ width: number; height: number }>({
    width: 720,
    height: 400,
  });
  const [zoom, setZoom] = useState<number>(1);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [showGrid, setShowGrid] = useState<boolean>(spec?.showGrid ?? true);
  const [showLabels, setShowLabels] = useState<boolean>(spec?.showLabels ?? true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [cursorWorld, setCursorWorld] = useState<{ x: number; y: number } | null>(null);
  const [hoveredShapeId, setHoveredShapeId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    originPanX: number;
    originPanY: number;
  }>({ active: false, startX: 0, startY: 0, originPanX: 0, originPanY: 0 });

  useEffect(() => {
    if (!spec) return;
    setShowGrid(spec.showGrid);
    setShowLabels(spec.showLabels);
    setZoom(1);
    setPanOffset({ x: 0, y: 0 });
  }, [spec?.title, spec?.coordSystem, spec?.shapes.length]);

  useEffect(() => {
    if (!isFullscreen) return;
    const lockToken = acquireFullscreenLock();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      releaseFullscreenLock(lockToken);
    };
  }, [isFullscreen]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 40) {
        setViewport({
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    };
    updateSize();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isFullscreen, spec]);

  const bounds = useMemo(
    () =>
      spec
        ? computeShape2DBounds(spec)
        : { minX: -5, minY: -4, maxX: 5, maxY: 4, width: 10, height: 8 },
    [spec]
  );

  const summary = useMemo(() => (spec ? computeShape2DSummary(spec) : null), [spec]);

  const baseScale = useMemo(() => {
    const padRatioW = 0.86;
    const padRatioH = 0.84;
    const sx = (viewport.width * padRatioW) / Math.max(1e-4, bounds.width);
    const sy = (viewport.height * padRatioH) / Math.max(1e-4, bounds.height);
    return Math.max(1e-4, Math.min(sx, sy));
  }, [viewport.width, viewport.height, bounds.width, bounds.height]);

  const scale = baseScale * zoom;
  const centerWorldX = (bounds.minX + bounds.maxX) / 2;
  const centerWorldY = (bounds.minY + bounds.maxY) / 2;
  const isCartesian = (spec?.coordSystem ?? 'cartesian') === 'cartesian';

  const toSvgX = useCallback(
    (wx: number) => viewport.width / 2 + panOffset.x + (wx - centerWorldX) * scale,
    [viewport.width, panOffset.x, centerWorldX, scale]
  );

  const toSvgY = useCallback(
    (wy: number) =>
      isCartesian
        ? viewport.height / 2 + panOffset.y - (wy - centerWorldY) * scale
        : viewport.height / 2 + panOffset.y + (wy - centerWorldY) * scale,
    [isCartesian, viewport.height, panOffset.y, centerWorldY, scale]
  );

  const toWorldX = useCallback(
    (sx: number) => centerWorldX + (sx - viewport.width / 2 - panOffset.x) / scale,
    [centerWorldX, viewport.width, panOffset.x, scale]
  );

  const toWorldY = useCallback(
    (sy: number) =>
      isCartesian
        ? centerWorldY - (sy - viewport.height / 2 - panOffset.y) / scale
        : centerWorldY + (sy - viewport.height / 2 - panOffset.y) / scale,
    [isCartesian, centerWorldY, viewport.height, panOffset.y, scale]
  );

  // Non-passive wheel zoom centered on cursor
  useEffect(() => {
    const el = stageRef.current;
    if (!el || !spec) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const rect = el.getBoundingClientRect();
      const cursorSx = e.clientX - rect.left;
      const cursorSy = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;

      setZoom((prevZoom) => {
        const nextZoom = Math.min(25, Math.max(0.15, prevZoom * factor));
        const ratio = nextZoom / prevZoom;
        if (Math.abs(ratio - 1) < 1e-5) return prevZoom;

        setPanOffset((prevPan) => {
          const dx = cursorSx - (viewport.width / 2 + prevPan.x);
          const dy = cursorSy - (viewport.height / 2 + prevPan.y);
          return {
            x: prevPan.x - dx * (ratio - 1),
            y: prevPan.y - dy * (ratio - 1),
          };
        });
        return nextZoom;
      });
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [spec, viewport.width, viewport.height]);

  const handleResetView = useCallback(() => {
    setZoom(1);
    setPanOffset({ x: 0, y: 0 });
  }, []);

  const handleZoomStep = useCallback((factor: number) => {
    setZoom((z) => Math.min(25, Math.max(0.15, Number((z * factor).toFixed(4)))));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      originPanX: panOffset.x,
      originPanY: panOffset.y,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (rect) {
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      setCursorWorld({
        x: Number(toWorldX(sx).toFixed(2)),
        y: Number(toWorldY(sy).toFixed(2)),
      });
    }

    if (!dragStateRef.current.active) return;
    const dx = e.clientX - dragStateRef.current.startX;
    const dy = e.clientY - dragStateRef.current.startY;
    setPanOffset({
      x: dragStateRef.current.originPanX + dx,
      y: dragStateRef.current.originPanY + dy,
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current.active) {
      dragStateRef.current.active = false;
      setIsDragging(false);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const handleDownloadSvg = () => {
    if (!spec) return;
    if (spec.rawSvg) {
      const blob = new Blob([spec.rawSvg], { type: 'image/svg+xml;charset=utf-8' });
      triggerBlobDownload(blob, `${spec.title.replace(/\s+/g, '_').toLowerCase() || 'shape_2d'}.svg`);
      return;
    }
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const serialized = `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
    const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
    triggerBlobDownload(blob, `${spec.title.replace(/\s+/g, '_').toLowerCase() || 'shape_2d'}.svg`);
  };

  // Grid & axes computation
  const gridLines = useMemo(() => {
    if (!showGrid) return { xTicks: [] as number[], yTicks: [] as number[] };
    const visMinX = toWorldX(0);
    const visMaxX = toWorldX(viewport.width);
    const visY0 = toWorldY(0);
    const visY1 = toWorldY(viewport.height);
    const visMinY = Math.min(visY0, visY1);
    const visMaxY = Math.max(visY0, visY1);

    const span = Math.max(visMaxX - visMinX, visMaxY - visMinY);
    const step = niceGridStep(span);

    const xTicks: number[] = [];
    const startX = Math.ceil(visMinX / step) * step;
    for (let x = startX; x <= visMaxX && xTicks.length < 40; x += step) {
      xTicks.push(Number(x.toFixed(6)));
    }

    const yTicks: number[] = [];
    const startY = Math.ceil(visMinY / step) * step;
    for (let y = startY; y <= visMaxY && yTicks.length < 40; y += step) {
      yTicks.push(Number(y.toFixed(6)));
    }

    return { xTicks, yTicks };
  }, [showGrid, viewport.width, viewport.height, toWorldX, toWorldY]);

  if (!spec) {
    if (isStreaming) {
      return (
        <div
          className={`my-3 rounded-xl border px-4 py-6 text-xs ${
            isLight
              ? 'border-slate-200 bg-slate-50 text-slate-600'
              : 'border-white/10 bg-zinc-900/50 text-zinc-400'
          }`}
        >
          {s2d.rendering}
        </div>
      );
    }
    return null;
  }

  const hoveredShape = hoveredShapeId
    ? spec.shapes.find((s) => s.id === hoveredShapeId) || null
    : null;

  const gridLineColor = isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.07)';
  const axisLineColor = isLight ? 'rgba(15, 23, 42, 0.34)' : 'rgba(255, 255, 255, 0.28)';
  const tickTextColor = isLight ? '#64748b' : '#94a3b8';
  const labelTextColor = isLight ? '#0f172a' : '#f1f5f9';
  const stageBgColor = spec.background || (isLight ? '#fcfcfd' : '#0b0f17');

  const renderPrimitive = (s: Shape2DPrimitive) => {
    const isHovered = hoveredShapeId === s.id;
    const stroke = s.stroke || '#38bdf8';
    const strokeW = (s.strokeWidth ?? 2) + (isHovered ? 1 : 0);
    const dash = s.dashed ? '6 4' : undefined;
    const fill = s.fill || 'none';
    const fillOpacity = fill === 'none' ? 0 : (s.fillOpacity ?? 0.14);
    const opacity = s.opacity ?? 1;

    const commonEvents = {
      onMouseEnter: () => setHoveredShapeId(s.id),
      onMouseLeave: () => setHoveredShapeId((prev) => (prev === s.id ? null : prev)),
    };

    const renderCenterLabel = (wx: number, wy: number) => {
      if (!showLabels || !s.label) return null;
      return (
        <text
          x={toSvgX(wx)}
          y={toSvgY(wy)}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={12}
          fontWeight={600}
          fill={labelTextColor}
          className="pointer-events-none select-none"
          style={{ paintOrder: 'stroke', stroke: stageBgColor, strokeWidth: 3 }}
        >
          {s.label}
        </text>
      );
    };

    switch (s.type) {
      case 'circle': {
        const cx = s.cx ?? s.x ?? 0;
        const cy = s.cy ?? s.y ?? 0;
        const rPx = Math.abs(s.r ?? 2) * scale;
        return (
          <g key={s.id} opacity={opacity} {...commonEvents}>
            <circle
              cx={toSvgX(cx)}
              cy={toSvgY(cy)}
              r={rPx}
              fill={fill}
              fillOpacity={fillOpacity}
              stroke={stroke}
              strokeWidth={strokeW}
              strokeDasharray={dash}
            />
            {renderCenterLabel(cx, cy)}
          </g>
        );
      }

      case 'ellipse': {
        const cx = s.cx ?? s.x ?? 0;
        const cy = s.cy ?? s.y ?? 0;
        const rxPx = Math.abs(s.rx ?? s.r ?? 3) * scale;
        const ryPx = Math.abs(s.ry ?? s.r ?? 2) * scale;
        const sx = toSvgX(cx);
        const sy = toSvgY(cy);
        const rot = s.rotation ? `rotate(${isCartesian ? -s.rotation : s.rotation} ${sx} ${sy})` : undefined;
        return (
          <g key={s.id} opacity={opacity} {...commonEvents}>
            <ellipse
              cx={sx}
              cy={sy}
              rx={rxPx}
              ry={ryPx}
              transform={rot}
              fill={fill}
              fillOpacity={fillOpacity}
              stroke={stroke}
              strokeWidth={strokeW}
              strokeDasharray={dash}
            />
            {renderCenterLabel(cx, cy)}
          </g>
        );
      }

      case 'rect':
      case 'square': {
        const wx = s.x ?? 0;
        const wy = s.y ?? 0;
        const w = Math.abs(s.width ?? 4);
        const h = Math.abs(s.height ?? (s.type === 'square' ? w : 3));
        const x1Px = toSvgX(wx);
        const x2Px = toSvgX(wx + w);
        const y1Px = toSvgY(wy);
        const y2Px = toSvgY(wy + h);
        const rectX = Math.min(x1Px, x2Px);
        const rectY = Math.min(y1Px, y2Px);
        const rectW = Math.abs(x2Px - x1Px);
        const rectH = Math.abs(y2Px - y1Px);
        const rxPx = (s.cornerRadius ?? 0) * scale;
        const cxSvg = rectX + rectW / 2;
        const cySvg = rectY + rectH / 2;
        const rot = s.rotation ? `rotate(${isCartesian ? -s.rotation : s.rotation} ${cxSvg} ${cySvg})` : undefined;
        return (
          <g key={s.id} opacity={opacity} {...commonEvents}>
            <rect
              x={rectX}
              y={rectY}
              width={rectW}
              height={rectH}
              rx={rxPx}
              ry={rxPx}
              transform={rot}
              fill={fill}
              fillOpacity={fillOpacity}
              stroke={stroke}
              strokeWidth={strokeW}
              strokeDasharray={dash}
            />
            {renderCenterLabel(wx + w / 2, wy + h / 2)}
          </g>
        );
      }

      case 'polygon':
      case 'triangle':
      case 'polyline':
      case 'regular_polygon':
      case 'star': {
        const pts = s.points || [];
        if (pts.length < 2) return null;
        const svgPts = pts.map(([px, py]) => `${toSvgX(px).toFixed(2)},${toSvgY(py).toFixed(2)}`).join(' ');
        const centroidX = pts.reduce((acc, p) => acc + p[0], 0) / pts.length;
        const centroidY = pts.reduce((acc, p) => acc + p[1], 0) / pts.length;

        return (
          <g key={s.id} opacity={opacity} {...commonEvents}>
            {s.closed === false || s.type === 'polyline' ? (
              <polyline
                points={svgPts}
                fill="none"
                stroke={stroke}
                strokeWidth={strokeW}
                strokeDasharray={dash}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ) : (
              <polygon
                points={svgPts}
                fill={fill}
                fillOpacity={fillOpacity}
                stroke={stroke}
                strokeWidth={strokeW}
                strokeDasharray={dash}
                strokeLinejoin="round"
              />
            )}
            {(s.showVertexDots || s.vertexLabels?.length) &&
              pts.map(([px, py], i) => {
                const vx = toSvgX(px);
                const vy = toSvgY(py);
                const vLabel = s.vertexLabels?.[i];
                const dx = px - centroidX;
                const dy = py - centroidY;
                const dLen = Math.hypot(dx, dy) || 1;
                const ox = (dx / dLen) * 14;
                const oy = (isCartesian ? -(dy / dLen) : dy / dLen) * 14;
                return (
                  <g key={`${s.id}-v-${i}`}>
                    <circle cx={vx} cy={vy} r={3.5} fill={stroke} />
                    {showLabels && vLabel && (
                      <text
                        x={vx + ox}
                        y={vy + oy}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize={12}
                        fontWeight={600}
                        fill={labelTextColor}
                        className="pointer-events-none select-none"
                        style={{ paintOrder: 'stroke', stroke: stageBgColor, strokeWidth: 3 }}
                      >
                        {vLabel}
                      </text>
                    )}
                  </g>
                );
              })}
            {renderCenterLabel(centroidX, centroidY)}
          </g>
        );
      }

      case 'line':
      case 'segment':
      case 'ray':
      case 'arrow':
      case 'vector': {
        const x1 = s.x1 ?? 0;
        const y1 = s.y1 ?? 0;
        const x2 = s.x2 ?? 3;
        const y2 = s.y2 ?? 2;
        const sx1 = toSvgX(x1);
        const sy1 = toSvgY(y1);
        const sx2 = toSvgX(x2);
        const sy2 = toSvgY(y2);
        const midX = (x1 + x2) / 2;
        const midY = (y1 + y2) / 2;

        // Arrow head polygon
        const angle = Math.atan2(sy2 - sy1, sx2 - sx1);
        const headLen = 10;
        const drawArrowHead = (tipX: number, tipY: number, dirAngle: number) => {
          const p1x = tipX - headLen * Math.cos(dirAngle - Math.PI / 7);
          const p1y = tipY - headLen * Math.sin(dirAngle - Math.PI / 7);
          const p2x = tipX - headLen * Math.cos(dirAngle + Math.PI / 7);
          const p2y = tipY - headLen * Math.sin(dirAngle + Math.PI / 7);
          return <polygon points={`${tipX},${tipY} ${p1x},${p1y} ${p2x},${p2y}`} fill={stroke} />;
        };

        return (
          <g key={s.id} opacity={opacity} {...commonEvents}>
            <line
              x1={sx1}
              y1={sy1}
              x2={sx2}
              y2={sy2}
              stroke={stroke}
              strokeWidth={strokeW}
              strokeDasharray={dash}
              strokeLinecap="round"
            />
            {s.arrowEnd && drawArrowHead(sx2, sy2, angle)}
            {s.arrowStart && drawArrowHead(sx1, sy1, angle + Math.PI)}
            {showLabels && s.label && (
              <text
                x={toSvgX(midX)}
                y={toSvgY(midY) - 10}
                textAnchor="middle"
                fontSize={11.5}
                fontWeight={600}
                fill={labelTextColor}
                className="pointer-events-none select-none"
                style={{ paintOrder: 'stroke', stroke: stageBgColor, strokeWidth: 3 }}
              >
                {s.label}
              </text>
            )}
          </g>
        );
      }

      case 'arc': {
        const cx = s.cx ?? s.x ?? 0;
        const cy = s.cy ?? s.y ?? 0;
        const r = Math.abs(s.r ?? 2);
        const a0 = ((s.startAngle ?? 0) * Math.PI) / 180;
        const a1 = ((s.endAngle ?? 90) * Math.PI) / 180;
        const xStart = cx + r * Math.cos(a0);
        const yStart = cy + r * Math.sin(a0);
        const xEnd = cx + r * Math.cos(a1);
        const yEnd = cy + r * Math.sin(a1);
        const deltaDeg = (((s.endAngle ?? 90) - (s.startAngle ?? 0)) % 360 + 360) % 360;
        const largeArc = deltaDeg > 180 ? 1 : 0;
        const sweep = isCartesian ? 0 : 1;
        const rPx = r * scale;
        const d = `M ${toSvgX(xStart)} ${toSvgY(yStart)} A ${rPx} ${rPx} 0 ${largeArc} ${sweep} ${toSvgX(xEnd)} ${toSvgY(yEnd)}`;
        return (
          <g key={s.id} opacity={opacity} {...commonEvents}>
            <path d={d} fill="none" stroke={stroke} strokeWidth={strokeW} strokeDasharray={dash} strokeLinecap="round" />
            {renderCenterLabel(cx, cy)}
          </g>
        );
      }

      case 'angle':
      case 'right_angle': {
        if (s.isRightAngle && s.vertex && s.p1 && s.p2) {
          const pts = computeRightAngleMarkerPoints(s.vertex, s.p1, s.p2, s.r ?? 0.5);
          if (!pts) return null;
          const d = `M ${toSvgX(pts[0][0])} ${toSvgY(pts[0][1])} L ${toSvgX(pts[1][0])} ${toSvgY(pts[1][1])} L ${toSvgX(pts[2][0])} ${toSvgY(pts[2][1])}`;
          return (
            <g key={s.id} opacity={opacity} {...commonEvents}>
              <path d={d} fill="none" stroke={stroke} strokeWidth={Math.max(1.5, strokeW * 0.85)} />
              {showLabels && s.label && (
                <text
                  x={toSvgX(pts[1][0])}
                  y={toSvgY(pts[1][1]) - 8}
                  textAnchor="middle"
                  fontSize={11}
                  fontWeight={600}
                  fill={labelTextColor}
                >
                  {s.label}
                </text>
              )}
            </g>
          );
        }

        if (s.vertex && s.p1 && s.p2) {
          const [vx, vy] = s.vertex;
          const a1 = Math.atan2(s.p1[1] - vy, s.p1[0] - vx);
          const a2 = Math.atan2(s.p2[1] - vy, s.p2[0] - vx);
          const rad = s.r ?? 0.65;
          let diff = a2 - a1;
          while (diff <= -Math.PI) diff += Math.PI * 2;
          while (diff > Math.PI) diff -= Math.PI * 2;
          const sweep = isCartesian ? (diff >= 0 ? 0 : 1) : diff >= 0 ? 1 : 0;
          const sx1 = toSvgX(vx + rad * Math.cos(a1));
          const sy1 = toSvgY(vy + rad * Math.sin(a1));
          const sx2 = toSvgX(vx + rad * Math.cos(a2));
          const sy2 = toSvgY(vy + rad * Math.sin(a2));
          const rPx = rad * scale;
          const d = `M ${sx1} ${sy1} A ${rPx} ${rPx} 0 0 ${sweep} ${sx2} ${sy2}`;
          const midA = a1 + diff / 2;
          return (
            <g key={s.id} opacity={opacity} {...commonEvents}>
              <path d={d} fill="none" stroke={stroke} strokeWidth={Math.max(1.5, strokeW * 0.85)} />
              {showLabels && s.label && (
                <text
                  x={toSvgX(vx + (rad + 0.35) * Math.cos(midA))}
                  y={toSvgY(vy + (rad + 0.35) * Math.sin(midA))}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={11}
                  fontWeight={600}
                  fill={labelTextColor}
                >
                  {s.label}
                </text>
              )}
            </g>
          );
        }
        return null;
      }

      case 'point': {
        const px = s.x ?? s.cx ?? 0;
        const py = s.y ?? s.cy ?? 0;
        const sx = toSvgX(px);
        const sy = toSvgY(py);
        const dotR = s.r && s.r < 12 ? Math.max(3.5, s.r) : 4.5;
        return (
          <g key={s.id} opacity={opacity} {...commonEvents}>
            <circle cx={sx} cy={sy} r={dotR} fill={stroke} stroke={stageBgColor} strokeWidth={1.5} />
            {showLabels && s.label && (
              <text
                x={sx + 8}
                y={sy - 8}
                fontSize={12}
                fontWeight={600}
                fill={labelTextColor}
                className="pointer-events-none select-none"
                style={{ paintOrder: 'stroke', stroke: stageBgColor, strokeWidth: 3 }}
              >
                {s.label}
              </text>
            )}
          </g>
        );
      }

      case 'text': {
        const px = s.x ?? s.cx ?? 0;
        const py = s.y ?? s.cy ?? 0;
        const anchor = s.align === 'left' ? 'start' : s.align === 'right' ? 'end' : 'middle';
        return (
          <text
            key={s.id}
            x={toSvgX(px)}
            y={toSvgY(py)}
            textAnchor={anchor}
            dominantBaseline="central"
            fontSize={s.fontSize ?? 13}
            fontWeight={600}
            fill={stroke}
            className="select-none"
            {...commonEvents}
          >
            {s.text || s.label || ''}
          </text>
        );
      }

      case 'path': {
        if (!s.d) return null;
        return (
          <g
            key={s.id}
            opacity={opacity}
            transform={`translate(${toSvgX(0)}, ${toSvgY(0)}) scale(${scale}, ${isCartesian ? -scale : scale})`}
            {...commonEvents}
          >
            <path
              d={s.d}
              fill={fill}
              fillOpacity={fillOpacity}
              stroke={stroke}
              strokeWidth={strokeW}
              strokeDasharray={dash}
              vectorEffect="non-scaling-stroke"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </g>
        );
      }

      default:
        return null;
    }
  };

  const originX = toSvgX(0);
  const originY = toSvgY(0);

  const panelNode = (
    <div
      className={
        isFullscreen
          ? `fixed inset-0 z-[9999] flex flex-col ${isLight ? 'bg-white text-slate-900' : 'bg-[#090d14] text-zinc-100'}`
          : `my-3.5 rounded-xl border overflow-hidden ${
              isLight ? 'border-slate-200 bg-white text-slate-900' : 'border-white/10 bg-[#0d111a] text-zinc-100'
            }`
      }
    >
      {/* Minimalist Top Bar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b ${
          isLight ? 'border-slate-200 bg-slate-50/70' : 'border-white/10 bg-white/[0.02]'
        }`}
      >
        <div className="min-w-0 flex items-center gap-2.5">
          <Shapes size={16} className={isLight ? 'text-sky-600 shrink-0' : 'text-sky-400 shrink-0'} />
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-semibold truncate">{spec.title}</div>
            <div className={`text-[11px] truncate ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
              {spec.rawSvg ? 'SVG 2D' : `${summary?.primitiveCount ?? 0} ${s2d.objects}`}
              {summary?.totalArea !== undefined && ` · ${s2d.areaApprox} ${summary.totalArea}`}
              {summary?.totalPerimeter !== undefined && ` · ${s2d.perimeterApprox} ${summary.totalPerimeter}`}
              {spec.unit && ` (${spec.unit})`}
              {spec.subtitle && ` · ${spec.subtitle}`}
            </div>
          </div>
        </div>

        {/* Clean Toolbar Controls */}
        <div className="flex items-center gap-1 flex-wrap">
          <div
            className={`flex items-center rounded-lg border ${
              isLight ? 'border-slate-200 bg-white' : 'border-white/10 bg-black/25'
            }`}
          >
            <button
              type="button"
              onClick={() => handleZoomStep(1 / 1.25)}
              title={s2d.zoomOutTooltip}
              className={`p-1.5 transition-colors ${isLight ? 'hover:bg-slate-100 text-slate-600' : 'hover:bg-white/10 text-zinc-300'}`}
            >
              <ZoomOut size={13} />
            </button>
            <button
              type="button"
              onClick={handleResetView}
              title={s2d.reset100Tooltip}
              className={`px-2 py-1 text-[11px] font-mono tabular-nums transition-colors ${
                isLight ? 'hover:bg-slate-100 text-slate-700' : 'hover:bg-white/10 text-zinc-200'
              }`}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => handleZoomStep(1.25)}
              title={s2d.zoomInTooltip}
              className={`p-1.5 transition-colors ${isLight ? 'hover:bg-slate-100 text-slate-600' : 'hover:bg-white/10 text-zinc-300'}`}
            >
              <ZoomIn size={13} />
            </button>
          </div>

          <button
            type="button"
            onClick={handleResetView}
            title={s2d.fitViewTooltip}
            className={`p-1.5 rounded-lg border transition-colors ${
              isLight
                ? 'border-slate-200 bg-white hover:bg-slate-100 text-slate-600'
                : 'border-white/10 bg-black/25 hover:bg-white/10 text-zinc-300'
            }`}
          >
            <RotateCcw size={13} />
          </button>

          {!spec.rawSvg && (
            <>
              <button
                type="button"
                onClick={() => setShowGrid((v) => !v)}
                title={s2d.gridTooltip}
                className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                  showGrid
                    ? isLight
                      ? 'border-sky-500/40 bg-sky-50 text-sky-700'
                      : 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                    : isLight
                      ? 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100'
                      : 'border-white/10 bg-black/25 text-zinc-400 hover:bg-white/10'
                }`}
              >
                <Grid3x3 size={12} />
                <span className="hidden sm:inline">{s2d.grid}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowLabels((v) => !v)}
                title={s2d.labelsTooltip}
                className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                  showLabels
                    ? isLight
                      ? 'border-sky-500/40 bg-sky-50 text-sky-700'
                      : 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                    : isLight
                      ? 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100'
                      : 'border-white/10 bg-black/25 text-zinc-400 hover:bg-white/10'
                }`}
              >
                <Tag size={12} />
                <span className="hidden sm:inline">{s2d.labels}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleDownloadSvg}
            title={s2d.downloadSvgTooltip}
            className={`p-1.5 rounded-lg border transition-colors ${
              isLight
                ? 'border-slate-200 bg-white hover:bg-slate-100 text-slate-600'
                : 'border-white/10 bg-black/25 hover:bg-white/10 text-zinc-300'
            }`}
          >
            <Download size={13} />
          </button>

          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            title={isFullscreen ? s2d.exitFullscreenTooltip : s2d.fullscreenTooltip}
            className={`p-1.5 rounded-lg border transition-colors ${
              isLight
                ? 'border-slate-200 bg-white hover:bg-slate-100 text-slate-600'
                : 'border-white/10 bg-black/25 hover:bg-white/10 text-zinc-300'
            }`}
          >
            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
        </div>
      </div>

      {/* Interactive 2D Canvas Viewport */}
      <div
        ref={stageRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => setCursorWorld(null)}
        onDoubleClick={handleResetView}
        style={{ background: stageBgColor }}
        className={`relative w-full overflow-hidden select-none touch-none ${
          isFullscreen ? 'flex-1 min-h-[360px]' : 'h-[360px] sm:h-[400px]'
        } ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
      >
        <svg
          ref={svgRef}
          width={viewport.width}
          height={viewport.height}
          viewBox={`0 0 ${viewport.width} ${viewport.height}`}
          className="block w-full h-full"
        >
          {/* Grid */}
          {showGrid && !spec.rawSvg && (
            <g className="pointer-events-none">
              {gridLines.xTicks.map((tx) => {
                const x = toSvgX(tx);
                return (
                  <line
                    key={`gx-${tx}`}
                    x1={x}
                    y1={0}
                    x2={x}
                    y2={viewport.height}
                    stroke={gridLineColor}
                    strokeWidth={1}
                  />
                );
              })}
              {gridLines.yTicks.map((ty) => {
                const y = toSvgY(ty);
                return (
                  <line
                    key={`gy-${ty}`}
                    x1={0}
                    y1={y}
                    x2={viewport.width}
                    y2={y}
                    stroke={gridLineColor}
                    strokeWidth={1}
                  />
                );
              })}
            </g>
          )}

          {/* Coordinate Axes */}
          {spec.showAxes && !spec.rawSvg && (
            <g className="pointer-events-none">
              <line x1={0} y1={originY} x2={viewport.width} y2={originY} stroke={axisLineColor} strokeWidth={1.25} />
              <line x1={originX} y1={0} x2={originX} y2={viewport.height} stroke={axisLineColor} strokeWidth={1.25} />
              {showGrid &&
                gridLines.xTicks
                  .filter((tx) => Math.abs(tx) > 1e-6)
                  .map((tx) => {
                    const sx = toSvgX(tx);
                    const labelY = Math.min(viewport.height - 14, Math.max(12, originY + 13));
                    return (
                      <text
                        key={`tx-${tx}`}
                        x={sx}
                        y={labelY}
                        textAnchor="middle"
                        fontSize={10}
                        fill={tickTextColor}
                      >
                        {formatTickValue(tx)}
                      </text>
                    );
                  })}
              {showGrid &&
                gridLines.yTicks
                  .filter((ty) => Math.abs(ty) > 1e-6)
                  .map((ty) => {
                    const sy = toSvgY(ty);
                    const labelX = Math.min(viewport.width - 20, Math.max(24, originX - 8));
                    return (
                      <text
                        key={`ty-${ty}`}
                        x={labelX}
                        y={sy + 3}
                        textAnchor="end"
                        fontSize={10}
                        fill={tickTextColor}
                      >
                        {formatTickValue(ty)}
                      </text>
                    );
                  })}
            </g>
          )}

          {/* Rendered 2D Geometry or Raw SVG */}
          {spec.rawSvgInner && spec.rawSvgViewBox ? (
            <g
              transform={`translate(${toSvgX(spec.rawSvgViewBox[0])}, ${toSvgY(spec.rawSvgViewBox[1])}) scale(${scale}) translate(${-spec.rawSvgViewBox[0]}, ${-spec.rawSvgViewBox[1]})`}
              dangerouslySetInnerHTML={{ __html: spec.rawSvgInner }}
            />
          ) : (
            <g>{spec.shapes.map(renderPrimitive)}</g>
          )}
        </svg>
      </div>

      {/* Minimalist Status Footer */}
      <div
        className={`flex items-center justify-between gap-3 px-3.5 py-1.5 border-t text-[11px] font-mono tabular-nums ${
          isLight
            ? 'border-slate-200 bg-slate-50/70 text-slate-500'
            : 'border-white/10 bg-white/[0.02] text-zinc-400'
        }`}
      >
        <div className="truncate">
          {hoveredShape
            ? `${hoveredShape.label || hoveredShape.type}`
            : s2d.footerHint}
        </div>
        <div className="shrink-0">
          {cursorWorld ? `x: ${cursorWorld.x}, y: ${cursorWorld.y}` : isCartesian ? s2d.coordOxy : '2D'}
        </div>
      </div>
    </div>
  );

  return isFullscreen && typeof document !== 'undefined'
    ? createPortal(panelNode, document.body)
    : panelNode;
};

export default Shape2DPanel;
