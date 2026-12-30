import React, { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getStroke } from 'perfect-freehand';
import { RotateCcw, RotateCw } from 'lucide-react';
import { eraseStrokesAlongSweep } from '@core/ink/inkGeometry';
import { snapInkPointsToGeometricShape } from '@core/ink/inkShapeSnap';
import { createId, type InkStroke } from '@core/models/types';
import type { InkTool } from './inkTypes';

export interface InkCanvasHandle {
  undo: () => void;
  redo: () => void;
  clearAll: () => void;
  getTargetStrokes: () => InkStroke[];
  removeStrokesByIds: (ids: Set<string>) => void;
  beginExternalPenStroke: (nativeEvent: PointerEvent) => void;
  canUndo: boolean;
  canRedo: boolean;
}

function getSvgPathFromStroke(stroke: number[][]): string {
  if (!stroke.length) return '';
  const d = stroke.reduce<string[]>(
    (acc, [x0, y0], i, arr) => {
      const next = arr[(i + 1) % arr.length];
      if (!next) return acc;
      const [x1, y1] = next;
      acc.push(
        x0!.toFixed(1),
        y0!.toFixed(1),
        ((x0! + x1!) / 2).toFixed(1),
        ((y0! + y1!) / 2).toFixed(1),
      );
      return acc;
    },
    ['M', stroke[0]![0]!.toFixed(1), stroke[0]![1]!.toFixed(1), 'Q'],
  );
  d.push('Z');
  return d.join(' ');
}

const strokePathCache = new WeakMap<InkStroke, string>();

function getCachedStrokePath(s: InkStroke): string {
  const cached = strokePathCache.get(s);
  if (cached !== undefined) return cached;
  const pts =
    s.points.length === 1
      ? [s.points[0]!, [s.points[0]![0] + 0.2, s.points[0]![1] + 0.2, s.points[0]![2]] as [number, number, number]]
      : s.points;
  const path = getSvgPathFromStroke(
    getStroke(pts, {
      size: s.size,
      thinning: 0.55,
      smoothing: 0.5,
      streamline: 0.5,
    }),
  );
  strokePathCache.set(s, path);
  return path;
}

function pointInPolygon(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]![0];
    const yi = poly[i]![1];
    const xj = poly[j]![0];
    const yj = poly[j]![1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

interface InkCanvasProps {
  pageId?: string;
  strokes: InkStroke[];
  active: boolean;
  tool: InkTool;
  color: string;
  size: number;
  palmRejection: boolean;
  showRuler: boolean;
  inkToShape?: boolean;
  isDark?: boolean;
  isRtl?: boolean;
  zoom?: number;
  onChange: (strokes: InkStroke[], immediate?: boolean) => void;
  onAutoExpand?: (x: number, y: number) => void;
}

const DEFAULT_RULER_WIDTH = 460;
const RULER_HEIGHT = 52;
export const RTL_INK_ANCHOR_WIDTH = 1200;

export const InkCanvas = React.forwardRef<InkCanvasHandle, InkCanvasProps>(
  (
    {
      pageId,
      strokes,
      active,
      tool,
      color,
      size,
      palmRejection,
      showRuler,
      inkToShape = false,
      isDark = false,
      isRtl = true,
      zoom = 100,
      onChange,
      onAutoExpand,
    },
    ref,
  ) => {
    const [draftPoints, setDraftPoints] = useState<[number, number, number][] | null>(null);
    const draftPointsRef = useRef<[number, number, number][] | null>(null);
    const [lassoPoly, setLassoPoly] = useState<[number, number][] | null>(null);
    const lassoPolyRef = useRef<[number, number][] | null>(null);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [lassoDelta, setLassoDelta] = useState<[number, number] | null>(null);
    const lassoDeltaRef = useRef<[number, number] | null>(null);
    const [eraserCursor, setEraserCursor] = useState<[number, number] | null>(null);

    // OneNote-style Ruler state (center x, y, width, angleDeg) + multi-touch two-finger gesture tracking
    const [ruler, setRuler] = useState(() => ({
      x: isRtl ? RTL_INK_ANCHOR_WIDTH - 340 : 380,
      y: 240,
      width: DEFAULT_RULER_WIDTH,
      angle: 0,
    }));
    const rulerDrag = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
    const rulerResize = useRef<{
      side: 'left' | 'right';
      startX: number;
      startY: number;
      origW: number;
    } | null>(null);
    const rulerTouches = useRef<Map<number, { x: number; y: number }>>(new Map());
    const lastTwoFingerAngle = useRef<number | null>(null);
    const lastTwoFingerDist = useRef<number | null>(null);
    const lastTwoFingerCenter = useRef<{ x: number; y: number } | null>(null);
    const lockedRulerEdge = useRef<'top' | 'bottom' | null>(null);

    const svgRef = useRef<SVGSVGElement | null>(null);
    const [svgWidth, setSvgWidth] = useState<number>(0);
    const [isPrinting, setIsPrinting] = useState(false);

    useEffect(() => {
      const enterPrint = () => setIsPrinting(true);
      const exitPrint = () => setIsPrinting(false);
      window.addEventListener('beforeprint', enterPrint);
      window.addEventListener('afterprint', exitPrint);
      window.addEventListener('nota:prepare-print', enterPrint);
      const mq = typeof window.matchMedia === 'function' ? window.matchMedia('print') : null;
      const onMqChange = (e: MediaQueryListEvent) => setIsPrinting(e.matches);
      mq?.addEventListener?.('change', onMqChange);
      return () => {
        window.removeEventListener('beforeprint', enterPrint);
        window.removeEventListener('afterprint', exitPrint);
        window.removeEventListener('nota:prepare-print', enterPrint);
        mq?.removeEventListener?.('change', onMqChange);
      };
    }, []);

    useLayoutEffect(() => {
      const el = svgRef.current;
      if (!el) return;
      const measure = () => {
        const w = el.clientWidth;
        if (w > 0) setSvgWidth(w);
      };
      measure();
      if (typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

    // Anchor RTL ink coordinates to the right edge of the stage (matching insetInlineStart text blocks & title)
    // while keeping +x increasing left-to-right so HTR, shape snapping, lasso, and ruler never mirror!
    const rtlOffsetX = isRtl && svgWidth > 0 ? svgWidth - RTL_INK_ANCHOR_WIDTH : 0;
    const rtlOffsetXRef = useRef(rtlOffsetX);
    rtlOffsetXRef.current = rtlOffsetX;
    const activePenPointerId = useRef<number | null>(null);
    const hasEverSeenPenRef = useRef<boolean>(false);
    const lastPenActivityAtRef = useRef<number>(0);
    const barrelErasingRef = useRef<boolean>(false);
    const activeTouchStrokePointerId = useRef<number | null>(null);
    const draftRafIdRef = useRef<number | null>(null);
    const movingSelectionStart = useRef<[number, number] | null>(null);
    const gestureStartStrokes = useRef<InkStroke[] | null>(null);
    const liveStrokesRef = useRef<InkStroke[]>(strokes);
    const lastErasePtRef = useRef<[number, number] | null>(null);
    const gestureDirty = useRef(false);
    const latestInkConfigRef = useRef({
      strokes,
      color,
      size,
      inkToShape,
      onChange,
      onAutoExpand,
    });
    latestInkConfigRef.current = {
      strokes,
      color,
      size,
      inkToShape,
      onChange,
      onAutoExpand,
    };

    if (!gestureStartStrokes.current) {
      liveStrokesRef.current = strokes;
    }
    const twoFingerScroll = useRef<{ pointers: Map<number, { x: number; y: number }>; lastMidY: number | null; lastMidX: number | null }>({
      pointers: new Map(),
      lastMidY: null,
      lastMidX: null,
    });

    useEffect(() => {
      if (!showRuler || !svgRef.current) return;
      const cw = svgRef.current.clientWidth;
      const scroller = svgRef.current.closest<HTMLElement>('[data-canvas-scroller="true"]');
      const scale = Math.max(0.25, zoom / 100);
      const visibleCenterY = scroller
        ? Math.round((scroller.scrollTop + scroller.clientHeight * 0.42) / scale)
        : 240;
      if (cw > 0) {
        const off = isRtl ? cw - RTL_INK_ANCHOR_WIDTH : 0;
        setRuler((r) => {
          const fitWidth = Math.max(240, Math.min(r.width, cw - 48));
          const half = fitWidth / 2 + 16;
          const visualX = r.x + off;
          const clampedVisualX = Math.max(half, Math.min(cw - half, visualX));
          return { ...r, width: fitWidth, x: clampedVisualX - off, y: Math.max(60, visibleCenterY) };
        });
      }
    }, [showRuler, isRtl, zoom]);

    useEffect(() => {
      setSelectedIds(new Set());
      setLassoDelta(null);
      lassoDeltaRef.current = null;
      draftPointsRef.current = null;
      setDraftPoints(null);
      setLassoPoly(null);
      lassoPolyRef.current = null;
      setEraserCursor(null);
      gestureStartStrokes.current = null;
      lastErasePtRef.current = null;
      gestureDirty.current = false;
    }, [pageId]);

    const commitStrokes = (next: InkStroke[]) => {
      onChange(next, true);
    };

    const clearAll = () => {
      if (strokes.length === 0) return;
      commitStrokes([]);
    };

    const beginExternalPenStroke = (nativeEvent: PointerEvent) => {
      const svgEl = svgRef.current;
      if (!svgEl) return;
      hasEverSeenPenRef.current = true;
      lastPenActivityAtRef.current = Date.now();
      // Immediately cancel any accidental palm/touch draft that landed milliseconds before the pen!
      activeTouchStrokePointerId.current = null;
      draftPointsRef.current = null;
      const computePt = (ev: PointerEvent, isStart: boolean): [number, number, number] => {
        const rect = svgEl.getBoundingClientRect();
        const scale = Math.max(0.25, zoom / 100);
        const liveOffset = isRtl && svgEl.clientWidth > 0 ? svgEl.clientWidth - RTL_INK_ANCHOR_WIDTH : 0;
        const rawX = (ev.clientX - rect.left) / scale - liveOffset;
        const rawY = (ev.clientY - rect.top) / scale;
        const [sx, sy] = projectOntoRuler(rawX, rawY, isStart);
        return [sx, sy, ev.pressure > 0 ? ev.pressure : 0.5];
      };

      const targetPointerId = nativeEvent.pointerId;
      activePenPointerId.current = targetPointerId;
      const firstPt = computePt(nativeEvent, true);
      const isBarrelErase =
        (nativeEvent.buttons & 32) !== 0 ||
        (nativeEvent.buttons & 2) !== 0 ||
        nativeEvent.button === 5 ||
        nativeEvent.button === 2;

      if (isBarrelErase) {
        barrelErasingRef.current = true;
        gestureStartStrokes.current = latestInkConfigRef.current.strokes;
        liveStrokesRef.current = latestInkConfigRef.current.strokes;
        lastErasePtRef.current = [firstPt[0], firstPt[1]];
        gestureDirty.current = false;
        setEraserCursor([firstPt[0], firstPt[1]]);
        eraseAt(firstPt[0], firstPt[1], 'eraser-point');

        const handleEraseMove = (ev: PointerEvent) => {
          if (ev.pointerId !== targetPointerId) return;
          lastPenActivityAtRef.current = Date.now();
          const pt = computePt(ev, false);
          setEraserCursor([pt[0], pt[1]]);
          eraseAt(pt[0], pt[1], 'eraser-point');
        };
        const cleanupErase = () => {
          window.removeEventListener('pointermove', handleEraseMove);
          window.removeEventListener('pointerup', handleEraseUp);
          window.removeEventListener('pointercancel', handleEraseCancel);
          barrelErasingRef.current = false;
          setEraserCursor(null);
          if (activePenPointerId.current === targetPointerId) {
            activePenPointerId.current = null;
          }
        };
        const handleEraseUp = (ev: PointerEvent) => {
          if (ev.pointerId !== targetPointerId) return;
          cleanupErase();
          if (gestureStartStrokes.current && gestureDirty.current) {
            latestInkConfigRef.current.onChange(liveStrokesRef.current, true);
          }
          gestureStartStrokes.current = null;
          lastErasePtRef.current = null;
          gestureDirty.current = false;
        };
        const handleEraseCancel = (ev: PointerEvent) => {
          if (ev.pointerId !== targetPointerId) return;
          cleanupErase();
          if (gestureStartStrokes.current && gestureDirty.current) {
            liveStrokesRef.current = gestureStartStrokes.current;
            latestInkConfigRef.current.onChange(gestureStartStrokes.current);
          }
          gestureStartStrokes.current = null;
          lastErasePtRef.current = null;
          gestureDirty.current = false;
        };
        window.addEventListener('pointermove', handleEraseMove);
        window.addEventListener('pointerup', handleEraseUp);
        window.addEventListener('pointercancel', handleEraseCancel);
        return;
      }

      latestInkConfigRef.current.onAutoExpand?.(firstPt[0], firstPt[1]);
      const collected: [number, number, number][] = [firstPt];
      draftPointsRef.current = collected;
      setDraftPoints(collected);

      let extRafId: number | null = null;
      const handleMove = (ev: PointerEvent) => {
        if (ev.pointerId !== targetPointerId) return;
        lastPenActivityAtRef.current = Date.now();
        const coalesced = typeof ev.getCoalescedEvents === 'function' ? ev.getCoalescedEvents() : [];
        if (coalesced.length > 1) {
          for (const ce of coalesced) {
            collected.push(computePt(ce, false));
          }
        } else {
          collected.push(computePt(ev, false));
        }
        const lastPt = collected[collected.length - 1]!;
        latestInkConfigRef.current.onAutoExpand?.(lastPt[0], lastPt[1]);
        draftPointsRef.current = collected;
        if (extRafId === null) {
          extRafId = requestAnimationFrame(() => {
            extRafId = null;
            if (draftPointsRef.current === collected) {
              setDraftPoints([...collected]);
            }
          });
        }
      };

      const cleanup = () => {
        if (extRafId !== null) {
          cancelAnimationFrame(extRafId);
          extRafId = null;
        }
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', handleUp);
        window.removeEventListener('pointercancel', handleCancel);
        lockedRulerEdge.current = null;
        if (activePenPointerId.current === targetPointerId) {
          activePenPointerId.current = null;
        }
      };

      const handleUp = (ev: PointerEvent) => {
        if (ev.pointerId !== targetPointerId) return;
        cleanup();
        if (collected.length >= 1) {
          const cfg = latestInkConfigRef.current;
          const snapped =
            cfg.inkToShape && collected.length >= 6
              ? snapInkPointsToGeometricShape(collected)
              : null;
          const finalPoints: [number, number, number][] =
            snapped ??
            (collected.length === 1
              ? [collected[0]!, [collected[0]![0] + 0.2, collected[0]![1] + 0.2, collected[0]![2]]]
              : collected);
          const stroke: InkStroke = {
            id: createId(),
            tool: 'pen',
            color: cfg.color,
            size: cfg.size,
            opacity: 1,
            points: finalPoints,
          };
          cfg.onChange([...cfg.strokes, stroke], true);
        }
        setDraftPoints(null);
      };

      const handleCancel = (ev: PointerEvent) => {
        if (ev.pointerId !== targetPointerId) return;
        cleanup();
        setDraftPoints(null);
      };

      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', handleUp);
      window.addEventListener('pointercancel', handleCancel);
    };

    const getTargetStrokes = (): InkStroke[] => {
      if (selectedIds.size > 0) {
        const picked = strokes.filter((s) => selectedIds.has(s.id));
        if (picked.length > 0) return picked;
      }
      return strokes;
    };

    const removeStrokesByIds = (ids: Set<string>) => {
      if (ids.size === 0) return;
      const next = strokes.filter((s) => !ids.has(s.id));
      if (next.length !== strokes.length) {
        commitStrokes(next);
        setSelectedIds(new Set());
      }
    };

    useImperativeHandle(ref, () => ({
      undo: () => {},
      redo: () => {},
      clearAll,
      getTargetStrokes,
      removeStrokesByIds,
      beginExternalPenStroke,
      canUndo: false,
      canRedo: false,
    }));

    const isDrawingToolActive = active && tool !== 'select';

    const projectOntoRuler = (x: number, y: number, isStart: boolean): [number, number] => {
      if (!showRuler) return [x, y];
      const rad = (ruler.angle * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const dx = x - ruler.x;
      const dy = y - ruler.y;
      const along = dx * cos + dy * sin;
      const perp = -dx * sin + dy * cos;
      const halfW = ruler.width / 2;
      const halfH = RULER_HEIGHT / 2;

      if (isStart) {
        if (Math.abs(along) <= halfW + 16) {
          if (Math.abs(perp - -halfH) <= 22) lockedRulerEdge.current = 'top';
          else if (Math.abs(perp - halfH) <= 22) lockedRulerEdge.current = 'bottom';
          else lockedRulerEdge.current = null;
        } else {
          lockedRulerEdge.current = null;
        }
      }

      if (lockedRulerEdge.current) {
        const clampedAlong = Math.max(-halfW, Math.min(halfW, along));
        const edgePerp = lockedRulerEdge.current === 'top' ? -halfH - 1 : halfH + 1;
        return [
          ruler.x + clampedAlong * cos - edgePerp * sin,
          ruler.y + clampedAlong * sin + edgePerp * cos,
        ];
      }
      return [x, y];
    };

    const getSvgScale = (): { scaleX: number; scaleY: number } => {
      const z = Math.max(0.25, zoom / 100);
      return { scaleX: z, scaleY: z };
    };

    const isPenBarrelEraser = (e: React.PointerEvent): boolean => {
      if (e.pointerType !== 'pen') return false;
      return (
        (e.buttons & 32) !== 0 ||
        (e.buttons & 2) !== 0 ||
        e.button === 5 ||
        e.button === 2
      );
    };

    const localPoint = (e: React.PointerEvent, isStart = false): [number, number, number] => {
      const svgEl = svgRef.current!;
      const rect = svgEl.getBoundingClientRect();
      const { scaleX, scaleY } = getSvgScale();
      const liveOffset = isRtl && svgEl.clientWidth > 0 ? svgEl.clientWidth - RTL_INK_ANCHOR_WIDTH : rtlOffsetXRef.current;
      const rawX = (e.clientX - rect.left) / scaleX - liveOffset;
      const rawY = (e.clientY - rect.top) / scaleY;
      const [sx, sy] =
        tool === 'pen' || tool === 'highlighter'
          ? projectOntoRuler(rawX, rawY, isStart)
          : [rawX, rawY];
      return [sx, sy, e.pressure > 0 ? e.pressure : 0.5];
    };

    useEffect(() => {
      if (!active || selectedIds.size === 0) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key !== 'Delete' && e.key !== 'Backspace') return;
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        const next = strokes.filter((s) => !selectedIds.has(s.id));
        if (next.length !== strokes.length) {
          commitStrokes(next);
          setSelectedIds(new Set());
        }
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [active, selectedIds, strokes]);

    useEffect(() => {
      const clearStuckPointer = (ev: PointerEvent) => {
        if (ev.pointerType === 'pen' && activePenPointerId.current === ev.pointerId) {
          activePenPointerId.current = null;
          lastPenActivityAtRef.current = Date.now();
        }
        if (ev.pointerType === 'touch') {
          twoFingerScroll.current.pointers.delete(ev.pointerId);
          if (activeTouchStrokePointerId.current === ev.pointerId) {
            activeTouchStrokePointerId.current = null;
          }
          if (twoFingerScroll.current.pointers.size === 0) {
            twoFingerScroll.current.lastMidX = null;
            twoFingerScroll.current.lastMidY = null;
          }
        }
      };
      const clearAllPointers = () => {
        activePenPointerId.current = null;
        activeTouchStrokePointerId.current = null;
        twoFingerScroll.current.pointers.clear();
        twoFingerScroll.current.lastMidX = null;
        twoFingerScroll.current.lastMidY = null;
      };
      window.addEventListener('pointerup', clearStuckPointer);
      window.addEventListener('pointercancel', clearStuckPointer);
      window.addEventListener('blur', clearAllPointers);
      return () => {
        window.removeEventListener('pointerup', clearStuckPointer);
        window.removeEventListener('pointercancel', clearStuckPointer);
        window.removeEventListener('blur', clearAllPointers);
        if (draftRafIdRef.current !== null) {
          cancelAnimationFrame(draftRafIdRef.current);
        }
      };
    }, []);

    const cancelInFlightTouchDraft = () => {
      activeTouchStrokePointerId.current = null;
      if (draftRafIdRef.current !== null) {
        cancelAnimationFrame(draftRafIdRef.current);
        draftRafIdRef.current = null;
      }
      draftPointsRef.current = null;
      setDraftPoints(null);
      lassoPolyRef.current = null;
      setLassoPoly(null);
    };

    const shouldRejectPalm = (e: React.PointerEvent): boolean => {
      if (e.pointerType === 'pen') {
        hasEverSeenPenRef.current = true;
        activePenPointerId.current = e.pointerId;
        lastPenActivityAtRef.current = Date.now();
        // If a resting palm started a bogus touch stroke right before pen contact, abort it immediately!
        if (activeTouchStrokePointerId.current !== null) {
          cancelInFlightTouchDraft();
        }
        return false;
      }
      if (e.pointerType === 'touch') {
        // Never allow simultaneous touch input while a hardware stylus is physically touching down
        if (activePenPointerId.current !== null) return true;
        // Reject only clearly oversized wrist/palm contacts (>120px) when in finger-drawing mode;
        // normal fingertips on high-DPI Android phones often report 40-65px!
        const palmLimit = palmRejection ? 42 : 120;
        if (e.width > palmLimit || e.height > palmLimit) return true;

        if (palmRejection) {
          // Strict stylus-only mode: once a stylus is detected (or recently used), fingers scroll instead of drawing
          if (hasEverSeenPenRef.current) return true;
          if (lastPenActivityAtRef.current > 0 && Date.now() - lastPenActivityAtRef.current < 8000) {
            return true;
          }
        }
      }
      return false;
    };

    const eraserRadius = barrelErasingRef.current || tool === 'eraser-point' ? 11 : 13;

    const eraseAt = (x: number, y: number, mode: 'eraser-stroke' | 'eraser-point') => {
      const prev = lastErasePtRef.current ?? [x, y];
      lastErasePtRef.current = [x, y];
      const baseRadius = mode === 'eraser-point' ? 11 : 13;
      const res = eraseStrokesAlongSweep(
        liveStrokesRef.current,
        prev[0],
        prev[1],
        x,
        y,
        mode,
        baseRadius,
      );
      if (res.changed) {
        liveStrokesRef.current = res.strokes;
        gestureDirty.current = true;
        onChange(res.strokes);
      }
    };

    const onPointerDown = (e: React.PointerEvent) => {
      if (!isDrawingToolActive) return;
      if (e.pointerType === 'touch') {
        // In Stylus-Only mode (palmRejection = true), NEVER capture touch!
        // Combined with touch-action: pan-x pan-y pinch-zoom on the SVG, Android & Windows
        // provide buttery-smooth 60fps native inertial finger scrolling while hardware stylus draws!
        if (palmRejection) {
          return;
        }
        twoFingerScroll.current.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (twoFingerScroll.current.pointers.size >= 2) {
          const pts = Array.from(twoFingerScroll.current.pointers.values());
          twoFingerScroll.current.lastMidX = (pts[0]!.x + pts[1]!.x) / 2;
          twoFingerScroll.current.lastMidY = (pts[0]!.y + pts[1]!.y) / 2;
          cancelInFlightTouchDraft();
          return;
        }
      }
      if (shouldRejectPalm(e)) return;
      if (e.pointerType === 'touch') {
        activeTouchStrokePointerId.current = e.pointerId;
      }
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      const pt = localPoint(e, true);
      onAutoExpand?.(pt[0], pt[1]);

      if (isPenBarrelEraser(e)) {
        e.preventDefault();
        barrelErasingRef.current = true;
        gestureStartStrokes.current = strokes;
        liveStrokesRef.current = strokes;
        lastErasePtRef.current = [pt[0], pt[1]];
        gestureDirty.current = false;
        setEraserCursor([pt[0], pt[1]]);
        eraseAt(pt[0], pt[1], 'eraser-point');
        return;
      }

      if (tool === 'eraser-stroke' || tool === 'eraser-point') {
        gestureStartStrokes.current = strokes;
        liveStrokesRef.current = strokes;
        lastErasePtRef.current = [pt[0], pt[1]];
        gestureDirty.current = false;
        setEraserCursor([pt[0], pt[1]]);
        eraseAt(pt[0], pt[1], tool);
        return;
      }

      if (tool === 'lasso') {
        if (selectedIds.size > 0) {
          const hitSelected = strokes.some(
            (s) =>
              selectedIds.has(s.id) &&
              s.points.some(([px, py]) => Math.hypot(px - pt[0], py - pt[1]) <= 22),
          );
          if (hitSelected) {
            movingSelectionStart.current = [pt[0], pt[1]];
            lassoDeltaRef.current = [0, 0];
            setLassoDelta([0, 0]);
            return;
          }
        }
        setSelectedIds(new Set());
        const initialPoly: [number, number][] = [[pt[0], pt[1]]];
        lassoPolyRef.current = initialPoly;
        setLassoPoly(initialPoly);
        return;
      }

      draftPointsRef.current = [pt];
      setDraftPoints([pt]);
    };

    const onPointerMove = (e: React.PointerEvent) => {
      if (!isDrawingToolActive) return;
      if (e.pointerType === 'touch') {
        if (palmRejection) return;
        if (twoFingerScroll.current.pointers.has(e.pointerId)) {
          twoFingerScroll.current.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (twoFingerScroll.current.pointers.size >= 2) {
            // Let FreeformCanvas's native non-passive 2-finger pinch-zoom + pan handler drive zoom & scroll
            cancelInFlightTouchDraft();
            return;
          }
        }
      }
      if (e.pointerType === 'touch' && (e.width > (palmRejection ? 42 : 120) || e.height > (palmRejection ? 42 : 120))) {
        // Mid-stroke palm spread detection: cancel accidental palm smear!
        if (activeTouchStrokePointerId.current === e.pointerId) {
          cancelInFlightTouchDraft();
        }
        return;
      }
      if (shouldRejectPalm(e)) return;
      const pt = localPoint(e, false);
      if (barrelErasingRef.current || isPenBarrelEraser(e)) {
        setEraserCursor([pt[0], pt[1]]);
        if (barrelErasingRef.current || e.buttons > 0 || e.pressure > 0) {
          eraseAt(pt[0], pt[1], 'eraser-point');
        }
        return;
      }
      if (tool === 'eraser-stroke' || tool === 'eraser-point') {
        setEraserCursor([pt[0], pt[1]]);
        if (e.buttons > 0 || (e.pointerType !== 'mouse' && e.pressure > 0)) {
          onAutoExpand?.(pt[0], pt[1]);
          eraseAt(pt[0], pt[1], tool);
        }
        return;
      }
      if (e.buttons === 0 && e.pointerType === 'mouse') return;
      onAutoExpand?.(pt[0], pt[1]);

      if (tool === 'lasso') {
        if (movingSelectionStart.current) {
          const [sx, sy] = movingSelectionStart.current;
          const nextDelta: [number, number] = [pt[0] - sx, pt[1] - sy];
          lassoDeltaRef.current = nextDelta;
          setLassoDelta(nextDelta);
          return;
        }
        if (lassoPolyRef.current) {
          const nextPoly: [number, number][] = [...lassoPolyRef.current, [pt[0], pt[1]]];
          lassoPolyRef.current = nextPoly;
          setLassoPoly(nextPoly);
        }
        return;
      }

      if (draftPointsRef.current) {
        const nativeEv = e.nativeEvent;
        const coalesced =
          typeof nativeEv.getCoalescedEvents === 'function' ? nativeEv.getCoalescedEvents() : [];
        let nextPts: [number, number, number][];
        if (coalesced.length > 1) {
          const svgEl = svgRef.current!;
          const rect = svgEl.getBoundingClientRect();
          const { scaleX, scaleY } = getSvgScale();
          const liveOffset =
            isRtl && svgEl.clientWidth > 0
              ? svgEl.clientWidth - RTL_INK_ANCHOR_WIDTH
              : rtlOffsetXRef.current;
          const extra: [number, number, number][] = coalesced.map((ce) => {
            const rx = (ce.clientX - rect.left) / scaleX - liveOffset;
            const ry = (ce.clientY - rect.top) / scaleY;
            const [sx, sy] =
              tool === 'pen' || tool === 'highlighter'
                ? projectOntoRuler(rx, ry, false)
                : [rx, ry];
            return [sx, sy, ce.pressure > 0 ? ce.pressure : 0.5];
          });
          nextPts = [...draftPointsRef.current, ...extra];
        } else {
          nextPts = [...draftPointsRef.current, pt];
        }
        draftPointsRef.current = nextPts;
        if (draftRafIdRef.current === null) {
          draftRafIdRef.current = requestAnimationFrame(() => {
            draftRafIdRef.current = null;
            if (draftPointsRef.current) {
              setDraftPoints(draftPointsRef.current);
            }
          });
        }
      }
    };

    const resetPointerTracking = (e: React.PointerEvent) => {
      if (e.pointerType === 'touch') {
        twoFingerScroll.current.pointers.delete(e.pointerId);
        if (activeTouchStrokePointerId.current === e.pointerId) {
          activeTouchStrokePointerId.current = null;
        }
        if (twoFingerScroll.current.pointers.size === 0) {
          twoFingerScroll.current.lastMidX = null;
          twoFingerScroll.current.lastMidY = null;
        }
      }
      lockedRulerEdge.current = null;
      if (e.pointerType === 'pen' && activePenPointerId.current === e.pointerId) {
        activePenPointerId.current = null;
        lastPenActivityAtRef.current = Date.now();
      }
    };

    const onPointerCancel = (e: React.PointerEvent) => {
      resetPointerTracking(e);
      if (gestureStartStrokes.current && gestureDirty.current) {
        liveStrokesRef.current = gestureStartStrokes.current;
        onChange(gestureStartStrokes.current);
      }
      gestureStartStrokes.current = null;
      lastErasePtRef.current = null;
      gestureDirty.current = false;
      barrelErasingRef.current = false;
      movingSelectionStart.current = null;
      lassoDeltaRef.current = null;
      lassoPolyRef.current = null;
      setEraserCursor(null);
      setLassoDelta(null);
      setLassoPoly(null);
      draftPointsRef.current = null;
      setDraftPoints(null);
    };

    const onPointerUp = (e: React.PointerEvent) => {
      resetPointerTracking(e);
      if (!isDrawingToolActive) return;

      if (barrelErasingRef.current || tool === 'eraser-stroke' || tool === 'eraser-point') {
        barrelErasingRef.current = false;
        if (gestureStartStrokes.current && gestureDirty.current) {
          onChange(liveStrokesRef.current, true);
        }
        gestureStartStrokes.current = null;
        lastErasePtRef.current = null;
        gestureDirty.current = false;
        if (e.pointerType !== 'mouse') setEraserCursor(null);
        return;
      }

      if (tool === 'lasso') {
        if (movingSelectionStart.current) {
          movingSelectionStart.current = null;
          const delta = lassoDeltaRef.current;
          lassoDeltaRef.current = null;
          if (delta && (Math.abs(delta[0]) > 0.5 || Math.abs(delta[1]) > 0.5)) {
            const [dx, dy] = delta;
            commitStrokes(
              strokes.map((s) =>
                selectedIds.has(s.id)
                  ? { ...s, points: s.points.map(([px, py, p]) => [px + dx, py + dy, p]) }
                  : s,
              ),
            );
          }
          setLassoDelta(null);
          return;
        }
        const poly = lassoPolyRef.current;
        lassoPolyRef.current = null;
        if (poly && poly.length > 2) {
          const picked = new Set<string>();
          for (const s of strokes) {
            if (s.points.some(([px, py]) => pointInPolygon(px, py, poly))) {
              picked.add(s.id);
            }
          }
          setSelectedIds(picked);
        }
        setLassoPoly(null);
        return;
      }

      const activeDraft = draftPointsRef.current ?? draftPoints;
      draftPointsRef.current = null;
      if (activeDraft && activeDraft.length >= 1) {
        const snapped =
          tool === 'pen' && inkToShape && activeDraft.length >= 6
            ? snapInkPointsToGeometricShape(activeDraft)
            : null;
        const finalPoints: [number, number, number][] =
          snapped ??
          (activeDraft.length === 1
            ? [
                activeDraft[0]!,
                [activeDraft[0]![0] + 0.2, activeDraft[0]![1] + 0.2, activeDraft[0]![2]],
              ]
            : activeDraft);
        const stroke: InkStroke = {
          id: createId(),
          tool: tool === 'highlighter' ? 'highlighter' : 'pen',
          color,
          size: tool === 'highlighter' ? Math.max(12, size * 2.5) : size,
          opacity: tool === 'highlighter' ? 0.35 : 1,
          points: finalPoints,
        };
        commitStrokes([...strokes, stroke]);
      }
      setDraftPoints(null);
    };

    const resolveDisplayColor = (c: string): string => {
      if (isDark && c.toLowerCase() === '#171c26') return '#f8fafc';
      if (!isDark && c.toLowerCase() === '#f8fafc') return '#171c26';
      return c;
    };

    const renderedPaths = useMemo(
      () =>
        strokes.map((s) => {
          const lower = s.color.toLowerCase();
          const displayColor =
            isDark && lower === '#171c26'
              ? '#f8fafc'
              : !isDark && lower === '#f8fafc'
                ? '#171c26'
                : s.color;
          return {
            stroke: s,
            displayColor,
            d: getCachedStrokePath(s),
          };
        }),
      [strokes, isDark],
    );

    const draftPath = useMemo(() => {
      if (!draftPoints || draftPoints.length === 0) return '';
      const pts =
        draftPoints.length === 1
          ? [
              draftPoints[0]!,
              [draftPoints[0]![0] + 0.2, draftPoints[0]![1] + 0.2, draftPoints[0]![2]] as [
                number,
                number,
                number,
              ],
            ]
          : draftPoints;
      return getSvgPathFromStroke(
        getStroke(pts, {
          size: tool === 'highlighter' ? Math.max(12, size * 2.5) : size,
          thinning: 0.55,
          smoothing: 0.5,
          streamline: 0.5,
        }),
      );
    }, [draftPoints, size, tool]);

    // Safe print viewBox computation: when printing or exporting PDF on Windows/Android,
    // guarantee 100% of all ink strokes fit inside the A4 sheet without left/right clipping!
    const printMetrics = useMemo(() => {
      if (!isPrinting || strokes.length === 0) return null;
      let minX = Infinity;
      let maxX = -Infinity;
      let maxY = 0;
      for (const s of strokes) {
        const pad = Math.max(8, s.size);
        for (const [x, y] of s.points) {
          if (x - pad < minX) minX = x - pad;
          if (x + pad > maxX) maxX = x + pad;
          if (y + pad > maxY) maxY = y + pad;
        }
      }
      if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;
      const printableW = 794; // exact A4 width at 96dpi
      const strokeRight = isRtl ? Math.max(maxX, RTL_INK_ANCHOR_WIDTH) : maxX;
      const strokeLeft = isRtl ? Math.min(minX, RTL_INK_ANCHOR_WIDTH - printableW) : Math.min(0, minX);
      const vbWidth = Math.max(printableW, strokeRight - strokeLeft + 24);
      const vbHeight = Math.max(600, maxY + 32);
      return {
        viewBox: `${Math.round(strokeLeft - 12)} 0 ${Math.round(vbWidth)} ${Math.round(vbHeight)}`,
        height: Math.round(vbHeight),
      };
    }, [isPrinting, strokes, isRtl]);

    return (
      <>
        <svg
          ref={svgRef}
          aria-label="بوم دست‌خط"
          viewBox={printMetrics?.viewBox}
          preserveAspectRatio={printMetrics ? 'xMaxYMin meet' : undefined}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onPointerLeave={() => setEraserCursor(null)}
          onContextMenu={(e) => {
            if (isDrawingToolActive) e.preventDefault();
          }}
          style={{
            overflow: 'visible',
            touchAction: isDrawingToolActive
              ? palmRejection
                ? 'pan-x pan-y pinch-zoom'
                : 'none'
              : undefined,
            ...(printMetrics ? { width: '100%', height: printMetrics.height } : {}),
          }}
          className={`absolute inset-0 h-full w-full ${
            isDrawingToolActive ? 'z-40 cursor-crosshair' : 'pointer-events-none z-10'
          }`}
        >
          <g transform={!printMetrics && rtlOffsetX !== 0 ? `translate(${rtlOffsetX}, 0)` : undefined}>
            {renderedPaths.map(({ stroke, displayColor, d }) => (
              <path
                key={stroke.id}
                d={d}
                fill={displayColor}
                fillOpacity={stroke.opacity}
                transform={
                  selectedIds.has(stroke.id) && lassoDelta
                    ? `translate(${lassoDelta[0]}, ${lassoDelta[1]})`
                    : undefined
                }
                stroke={selectedIds.has(stroke.id) ? '#7c3aed' : 'none'}
                strokeWidth={selectedIds.has(stroke.id) ? 1.5 : 0}
              />
            ))}
            {draftPath && (
              <path
                d={draftPath}
                fill={resolveDisplayColor(color)}
                fillOpacity={tool === 'highlighter' ? 0.35 : 1}
              />
            )}
            {lassoPoly && lassoPoly.length > 1 && (
              <polygon
                points={lassoPoly.map(([x, y]) => `${x},${y}`).join(' ')}
                fill="rgba(124, 58, 237, 0.1)"
                stroke="#7c3aed"
                strokeDasharray="4 4"
                strokeWidth={1.5}
              />
            )}
            {isDrawingToolActive &&
              (barrelErasingRef.current || tool === 'eraser-point' || tool === 'eraser-stroke') &&
              eraserCursor && (
                <circle
                  cx={eraserCursor[0]}
                  cy={eraserCursor[1]}
                  r={eraserRadius}
                  fill={
                    barrelErasingRef.current || tool === 'eraser-point'
                      ? 'rgba(236, 72, 153, 0.12)'
                      : 'rgba(244, 63, 94, 0.10)'
                  }
                  stroke={barrelErasingRef.current || tool === 'eraser-point' ? '#ec4899' : '#f43f5e'}
                  strokeWidth={1.5}
                  strokeDasharray={!barrelErasingRef.current && tool === 'eraser-stroke' ? '3 2' : undefined}
                  pointerEvents="none"
                />
              )}
          </g>
        </svg>

        {/* Interactive Translucent OneNote Straightedge Ruler (two-finger rotate/move, scroll wheel, +/-15°) */}
        {showRuler && (
          <div
            data-ruler="true"
            onWheel={(e) => {
              e.preventDefault();
              const step = e.deltaY > 0 ? 5 : -5;
              setRuler((r) => ({ ...r, angle: (r.angle + step + 360) % 360 }));
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              rulerTouches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
              if (rulerTouches.current.size === 2) {
                const pts = Array.from(rulerTouches.current.values());
                const [p1, p2] = [pts[0]!, pts[1]!];
                lastTwoFingerAngle.current = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
                lastTwoFingerDist.current = Math.hypot(p2.x - p1.x, p2.y - p1.y);
                lastTwoFingerCenter.current = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
                rulerDrag.current = null;
              } else {
                rulerDrag.current = {
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: ruler.x,
                  origY: ruler.y,
                };
              }
            }}
            onPointerMove={(e) => {
              const { scaleX, scaleY } = getSvgScale();
              if (rulerResize.current) {
                const rr = rulerResize.current;
                const dx = (e.clientX - rr.startX) / scaleX;
                const dy = (e.clientY - rr.startY) / scaleY;
                const rad = (ruler.angle * Math.PI) / 180;
                const along = dx * Math.cos(rad) + dy * Math.sin(rad);
                const delta = rr.side === 'right' ? along * 2 : -along * 2;
                setRuler((r) => ({
                  ...r,
                  width: Math.max(220, Math.min(900, rr.origW + delta)),
                }));
                return;
              }
              if (rulerTouches.current.has(e.pointerId)) {
                rulerTouches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
              }
              if (rulerTouches.current.size === 2) {
                const pts = Array.from(rulerTouches.current.values());
                const [p1, p2] = [pts[0]!, pts[1]!];
                const angle = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
                const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
                const center = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
                const dAngle =
                  lastTwoFingerAngle.current !== null ? angle - lastTwoFingerAngle.current : 0;
                const dDist =
                  lastTwoFingerDist.current !== null
                    ? (dist - lastTwoFingerDist.current) / scaleX
                    : 0;
                const dx =
                  lastTwoFingerCenter.current !== null
                    ? (center.x - lastTwoFingerCenter.current.x) / scaleX
                    : 0;
                const dy =
                  lastTwoFingerCenter.current !== null
                    ? (center.y - lastTwoFingerCenter.current.y) / scaleY
                    : 0;
                lastTwoFingerAngle.current = angle;
                lastTwoFingerDist.current = dist;
                lastTwoFingerCenter.current = center;
                setRuler((r) => ({
                  x: r.x + dx,
                  y: r.y + dy,
                  width: Math.max(220, Math.min(900, Math.round(r.width + dDist))),
                  angle: Math.round((r.angle + dAngle + 360) % 360),
                }));
                return;
              }
              const rd = rulerDrag.current;
              if (!rd) return;
              setRuler((r) => ({
                ...r,
                x: rd.origX + (e.clientX - rd.startX) / scaleX,
                y: rd.origY + (e.clientY - rd.startY) / scaleY,
              }));
            }}
            onPointerUp={(e) => {
              rulerTouches.current.delete(e.pointerId);
              if (rulerTouches.current.size < 2) {
                lastTwoFingerAngle.current = null;
                lastTwoFingerDist.current = null;
                lastTwoFingerCenter.current = null;
              }
              rulerDrag.current = null;
              rulerResize.current = null;
            }}
            onPointerCancel={(e) => {
              rulerTouches.current.delete(e.pointerId);
              lastTwoFingerAngle.current = null;
              lastTwoFingerDist.current = null;
              lastTwoFingerCenter.current = null;
              rulerDrag.current = null;
              rulerResize.current = null;
            }}
            style={{
              position: 'absolute',
              left: ruler.x + rtlOffsetX - ruler.width / 2,
              top: ruler.y - RULER_HEIGHT / 2,
              width: ruler.width,
              height: RULER_HEIGHT,
              transform: `rotate(${ruler.angle}deg)`,
            }}
            className="no-print z-[45] flex touch-none cursor-grab select-none items-center justify-between rounded-lg border border-border/80 bg-elevated/55 px-4 shadow-lg backdrop-blur-md transition-opacity duration-150 active:cursor-grabbing"
          >
            {/* Physical Left/Right Touch/Mouse Resize Handles matching Ruler physical left coord */}
            <div
              onPointerDown={(e) => {
                e.stopPropagation();
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
                rulerResize.current = {
                  side: 'left',
                  startX: e.clientX,
                  startY: e.clientY,
                  origW: ruler.width,
                };
              }}
              className="absolute inset-y-1 left-0 w-3.5 touch-none cursor-ew-resize rounded-l-lg hover:bg-accent/30"
              title="تغییر طول خط‌کش"
            />
            <div
              onPointerDown={(e) => {
                e.stopPropagation();
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
                rulerResize.current = {
                  side: 'right',
                  startX: e.clientX,
                  startY: e.clientY,
                  origW: ruler.width,
                };
              }}
              className="absolute inset-y-1 right-0 w-3.5 touch-none cursor-ew-resize rounded-r-lg hover:bg-accent/30"
              title="تغییر طول خط‌کش"
            />
            <div
              className="pointer-events-none absolute inset-x-3 top-0 h-2.5 opacity-55"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(to right, currentColor 0 1px, transparent 1px 10px)',
              }}
            />
            <div
              className="pointer-events-none absolute inset-x-3 bottom-0 h-2.5 opacity-55"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(to right, currentColor 0 1px, transparent 1px 10px)',
              }}
            />

            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setRuler((r) => ({ ...r, angle: (r.angle - 15 + 360) % 360 }))}
              className="flex h-7 w-7 items-center justify-center rounded-md bg-surface/80 text-ink hover:bg-muted"
              title="چرخش ۱۵- درجه"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>

            <div className="flex items-center gap-2 rounded-full bg-surface/85 px-3 py-0.5 text-[11px] font-medium text-ink shadow-xs">
              <span>خط‌کش</span>
              <span>•</span>
              <span dir="ltr">{ruler.angle}°</span>
            </div>

            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setRuler((r) => ({ ...r, angle: (r.angle + 15) % 360 }))}
              className="flex h-7 w-7 items-center justify-center rounded-md bg-surface/80 text-ink hover:bg-muted"
              title="چرخش ۱۵+ درجه"
            >
              <RotateCw className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </>
    );
  },
);
