import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DOMSerializer } from '@tiptap/pm/model';
import type { Editor } from '@tiptap/react';
import {
  ArrowLeftRight,
  Calendar,
  Clipboard,
  Copy,
  GripHorizontal,
  Maximize2,
  Paperclip,
  Pencil,
  PlusSquare,
  Redo2,
  RemoveFormatting,
  RotateCcw,
  RotateCw,
  Scissors,
  Table as TableIcon,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  dateToJalali,
  formatJalaliDate,
  jalaliWeekdayIndex,
  PERSIAN_WEEKDAYS_FULL,
} from '@core/jalali/jalali';
import { formatDigits } from '@core/i18n';
import {
  createId,
  type AttachmentRef,
  type BlockDirection,
  type CanvasImage,
  type NoteContainer,
  type Page,
} from '@core/models/types';
import { getPlatform } from '@platform/index';
import { breakHistoryCoalesce, useNotebookStore } from '@store/useNotebookStore';
import { useSettingsStore } from '@store/useSettingsStore';
import { ContextMenu, type ContextMenuItem } from '@ui/common/ContextMenu';
import { JalaliDatePicker } from '@ui/calendar/JalaliDatePicker';
import { FilePreviewModal } from '@ui/modals/FilePreviewModal';
import { RTL_INK_ANCHOR_WIDTH } from './InkCanvas';
import { AudioCardPlayer, VideoCardPlayer } from './MediaPlayers';
import { TipTapBlock } from './TipTapBlock';

export function getVisibleCanvasPoint(
  zoom = 100,
  offsetX = 24,
  offsetY = 56,
): { x: number; y: number } {
  if (typeof document === 'undefined') return { x: offsetX, y: Math.max(24, offsetY) };
  const scroller = document.querySelector<HTMLElement>('[data-canvas-scroller="true"]');
  const scale = Math.max(0.25, zoom / 100);
  if (!scroller) return { x: offsetX, y: Math.max(24, offsetY) };
  const visibleTop = scroller.scrollTop / scale;
  return {
    x: Math.max(12, offsetX),
    y: Math.max(20, Math.round(visibleTop + offsetY)),
  };
}

interface FreeformCanvasProps {
  page: Page;
  activeEditor: Editor | null;
  inkOverlay?: React.ReactNode;
  renderInkOverlay?: (onAutoExpand: (x: number, y: number) => void) => React.ReactNode;
  inkMode: boolean;
  readOnly?: boolean;
  isDark?: boolean;
  zoom?: number;
  onChangeZoom?: (zoom: number) => void;
  onAutoActivatePen?: (nativeEvent: PointerEvent) => void;
  onActiveEditorChange: (editor: Editor | null) => void;
  onActiveContainerChange?: (containerId: string | null) => void;
  resolveEditorRef?: React.MutableRefObject<(() => Editor | null) | null>;
  headerExtras?: React.ReactNode;
}

function isContainerDocEmpty(content: Record<string, unknown>): boolean {
  const nodes = content.content;
  if (!Array.isArray(nodes) || nodes.length === 0) return true;
  if (nodes.length > 1) return false;
  const first = nodes[0] as { type?: string; content?: unknown[] } | undefined;
  if (!first || first.type !== 'paragraph') return false;
  return !Array.isArray(first.content) || first.content.length === 0;
}

export function buildInitialTableDoc(
  rows: number,
  cols: number,
  withHeaderRow = true,
): Record<string, unknown> {
  const rCount = Math.max(1, rows);
  const cCount = Math.max(1, cols);
  const tableRows = Array.from({ length: rCount }, (_, rIdx) => {
    const cellType = withHeaderRow && rIdx === 0 ? 'tableHeader' : 'tableCell';
    return {
      type: 'tableRow',
      content: Array.from({ length: cCount }, () => ({
        type: cellType,
        content: [{ type: 'paragraph' }],
      })),
    };
  });
  return {
    type: 'doc',
    content: [
      {
        type: 'table',
        content: tableRows,
      },
      {
        type: 'paragraph',
      },
    ],
  };
}

interface LiveRect {
  target: 'container' | 'image' | 'attachment';
  itemId: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

const EMPTY_CANVAS_IMAGES: CanvasImage[] = [];

// In-app fallback clipboard buffer so ContextMenu Copy/Cut/Paste works even when
// browser/WebView clipboard permissions block navigator.clipboard.readText().
let appClipboardBuffer: { text: string; html?: string } | null = null;

function copyFromEditor(ed: Editor | null | undefined): boolean {
  const domSel = window.getSelection()?.toString() ?? '';
  if (ed && !ed.isDestroyed) {
    const { from, to, empty } = ed.state.selection;
    if (!empty && to > from) {
      const text = ed.state.doc.textBetween(from, to, '\n');
      const slice = ed.state.doc.slice(from, to);
      const wrap = document.createElement('div');
      const frag = DOMSerializer.fromSchema(ed.state.schema).serializeFragment(slice.content);
      wrap.appendChild(frag);
      const html = wrap.innerHTML;
      appClipboardBuffer = { text, html };
      try {
        if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
          void navigator.clipboard
            .write([
              new ClipboardItem({
                'text/plain': new Blob([text], { type: 'text/plain' }),
                'text/html': new Blob([html], { type: 'text/html' }),
              }),
            ])
            .catch(() => {
              void navigator.clipboard?.writeText?.(text).catch(() => {});
            });
        } else {
          void navigator.clipboard?.writeText?.(text).catch(() => {});
        }
      } catch {
        // ignore clipboard permission errors; appClipboardBuffer still holds the data
      }
      return true;
    }
  }
  if (domSel) {
    appClipboardBuffer = { text: domSel };
    try {
      void navigator.clipboard?.writeText?.(domSel).catch(() => {});
    } catch {
      // ignore
    }
    return true;
  }
  return false;
}

const DraggableCanvasAttachment = React.memo<{
  att: AttachmentRef;
  attKey: string;
  fallbackX: number;
  fallbackY: number;
  liveRect: LiveRect | null;
  readOnly: boolean;
  onStartDrag: (e: React.PointerEvent, rect: { x: number; y: number; width: number; height: number }) => void;
  onStartResize: (e: React.PointerEvent, rect: { x: number; y: number; width: number; height: number }) => void;
  onRename: (nextName: string) => void;
  onDownload: () => void;
  onRemove: () => void;
}>(({ att, attKey, fallbackX, fallbackY, liveRect, readOnly, onStartDrag, onStartResize, onRename, onDownload, onRemove }) => {
  const [src, setSrc] = useState<string | null>(null);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const isVideo = att.mimeType.startsWith('video/');
  const isAudio = att.mimeType.startsWith('audio/');
  const isMedia = isVideo || isAudio;
  const isDraggingThis = Boolean(
    liveRect && liveRect.target === 'attachment' && liveRect.itemId === attKey,
  );
  const showChrome = !readOnly && (hovered || pinned || isDraggingThis);

  useEffect(() => {
    if (!pinned) return;
    const onOutside = (ev: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        setPinned(false);
      }
    };
    window.addEventListener('pointerdown', onOutside, true);
    return () => window.removeEventListener('pointerdown', onOutside, true);
  }, [pinned]);

  useEffect(() => {
    if (!isMedia) return;
    let active = true;
    void getPlatform()
      .fileSystem.getAssetUrl(att.hash, att.mimeType)
      .then((url) => {
        if (active) setSrc(url);
      });
    return () => {
      active = false;
    };
  }, [att.hash, att.mimeType, isMedia]);

  const baseRect = {
    x: att.x ?? fallbackX,
    y: att.y ?? fallbackY,
    width: att.width ?? (isVideo ? 360 : isAudio ? 320 : 260),
    height: att.height ?? (isVideo ? 250 : isAudio ? 112 : 76),
  };
  const rect = isDraggingThis && liveRect ? liveRect : baseRect;

  return (
    <div
      ref={rootRef}
      data-canvas-attachment="true"
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') setHovered(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') setHovered(false);
      }}
      onPointerDown={() => {
        if (!readOnly) setPinned(true);
      }}
      style={{
        position: 'absolute',
        insetInlineStart: rect.x,
        top: rect.y,
        width: rect.width,
        minHeight: isVideo ? rect.height : undefined,
        zIndex: showChrome ? Math.max(att.zIndex ?? 5, 18) : att.zIndex ?? 5,
      }}
      className={`flex flex-col rounded-xl text-xs transition-all duration-150 ${
        isMedia
          ? 'border-0 bg-transparent'
          : showChrome
            ? 'border border-accent/65 bg-elevated/95 shadow-lg backdrop-blur-xs'
            : 'border border-transparent bg-transparent'
      }`}
    >
      {/* Floating drag/action bar — only needed for generic non-media files on hover/tap */}
      {showChrome && !isMedia && (
        <div
          onPointerDown={(e) => {
            e.stopPropagation();
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            onStartDrag(e, baseRect);
          }}
          className="no-print touch-handle absolute -top-9 start-0 end-0 z-20 flex h-9 touch-none cursor-grab items-center justify-between gap-2 rounded-t-lg border border-b-0 border-border bg-elevated/95 px-2.5 shadow-xs active:cursor-grabbing sm:-top-7 sm:h-7 sm:px-2"
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
            <span className="truncate text-[11px] font-medium text-ink">{att.name}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onDownload();
              }}
              className="flex h-6 w-6 items-center justify-center rounded text-accent hover:bg-muted"
              title="ذخیره فایل"
            >
              <Paperclip className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onRemove();
              }}
              className="flex h-6 w-6 items-center justify-center rounded text-rose-500 hover:bg-muted"
              title="حذف فایل"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Body: sleek draggable Audio/Video player or minimal file pill */}
      <div className={isMedia ? 'p-0' : 'p-1'}>
        {isVideo ? (
          src ? (
            <VideoCardPlayer
              src={src}
              name={att.name}
              height={rect.height}
              readOnly={readOnly}
              showChrome={showChrome}
              onDragHandlePointerDown={(e) => {
                e.stopPropagation();
                setPinned(true);
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
                onStartDrag(e, baseRect);
              }}
              onRename={onRename}
              onDownload={onDownload}
              onRemove={onRemove}
            />
          ) : (
            <div className="rounded-2xl border border-border/70 bg-surface py-6 text-center text-[11px] text-ink-muted">
              در حال بارگذاری ویدیو...
            </div>
          )
        ) : isAudio ? (
          src ? (
            <AudioCardPlayer
              src={src}
              name={att.name}
              readOnly={readOnly}
              showChrome={showChrome}
              onDragHandlePointerDown={(e) => {
                e.stopPropagation();
                setPinned(true);
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
                onStartDrag(e, baseRect);
              }}
              onRename={onRename}
              onDownload={onDownload}
              onRemove={onRemove}
            />
          ) : (
            <div className="rounded-2xl border border-border/70 bg-surface py-3 text-center text-[11px] text-ink-muted">
              در حال بارگذاری صدا...
            </div>
          )
        ) : (
          <button
            type="button"
            onClick={onDownload}
            className="flex w-full items-center gap-2 rounded-lg bg-surface/75 px-2.5 py-2 text-start transition-colors hover:bg-muted"
            title="کلیک برای ذخیره/بازکردن فایل"
          >
            <Paperclip className="h-4 w-4 shrink-0 text-sky-500" />
            <span className="min-w-0 flex-1 truncate font-medium text-ink">{att.name}</span>
            <span className="shrink-0 text-[10px] text-ink-muted" dir="ltr">
              {Math.max(1, Math.round(att.size / 1024))} KB
            </span>
          </button>
        )}
      </div>

      {showChrome && (
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            onStartResize(e, baseRect);
          }}
          className="no-print absolute bottom-0 end-0 z-10 flex h-6 w-6 touch-none cursor-nesw-resize items-center justify-center rounded-se-lg bg-accent/85 text-white shadow hover:bg-accent"
          title="تغییر اندازه"
          aria-label="تغییر اندازه"
        >
          <Maximize2 className="h-3 w-3" />
        </button>
      )}
    </div>
  );
});

const DraggableCanvasImage = React.memo<{
  img: CanvasImage;
  liveRect: LiveRect | null;
  readOnly?: boolean;
  onStartDrag: (e: React.PointerEvent) => void;
  onStartResize: (e: React.PointerEvent) => void;
  onTransformChange: (patch: { width?: number; height?: number; rotation?: number }) => void;
  onRemove: () => void;
}>(({ img, liveRect, readOnly = false, onStartDrag, onStartResize, onTransformChange, onRemove }) => {
  const [src, setSrc] = useState<string | null>(null);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [gestureRotation, setGestureRotation] = useState<number | null>(null);
  const [gestureScale, setGestureScale] = useState<number>(1);
  const imgRef = useRef<HTMLDivElement | null>(null);
  const touchPts = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStart = useRef<{ dist: number; angle: number; origW: number; origH: number; origRot: number } | null>(null);
  const liveGestureRef = useRef<{ width: number; height: number; rotation: number } | null>(null);

  useEffect(() => {
    if (!pinned) return;
    const onOutside = (ev: PointerEvent) => {
      if (imgRef.current && !imgRef.current.contains(ev.target as Node)) {
        setPinned(false);
      }
    };
    window.addEventListener('pointerdown', onOutside, true);
    return () => window.removeEventListener('pointerdown', onOutside, true);
  }, [pinned]);

  useEffect(() => {
    let active = true;
    void getPlatform()
      .fileSystem.getAssetUrl(img.hash, img.mimeType)
      .then((url) => {
        if (active) setSrc(url);
      });
    return () => {
      active = false;
    };
  }, [img.hash, img.mimeType]);

  const rect =
    liveRect && liveRect.target === 'image' && liveRect.itemId === img.id ? liveRect : img;
  const rotation = gestureRotation ?? img.rotation ?? 0;
  const showChrome = !readOnly && (hovered || pinned || Boolean(liveRect && liveRect.target === 'image' && liveRect.itemId === img.id));

  const finishPinch = (e: React.PointerEvent) => {
    touchPts.current.delete(e.pointerId);
    if (pinchStart.current && touchPts.current.size < 2) {
      const finalG = liveGestureRef.current;
      pinchStart.current = null;
      liveGestureRef.current = null;
      setGestureRotation(null);
      setGestureScale(1);
      if (finalG) {
        onTransformChange(finalG);
      }
    }
  };

  return (
    <div
      ref={imgRef}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') setHovered(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') setHovered(false);
      }}
      onPointerDown={(e) => {
        if (readOnly) return;
        setPinned(true);
        if (e.pointerType === 'touch') {
          touchPts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (touchPts.current.size === 2) {
            e.stopPropagation();
            const pts = Array.from(touchPts.current.values());
            const p1 = pts[0]!;
            const p2 = pts[1]!;
            pinchStart.current = {
              dist: Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
              angle: (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI,
              origW: img.width,
              origH: img.height,
              origRot: img.rotation ?? 0,
            };
            return;
          }
        }
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        onStartDrag(e);
      }}
      onPointerMove={(e) => {
        if (!pinchStart.current || !touchPts.current.has(e.pointerId)) return;
        e.stopPropagation();
        touchPts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touchPts.current.size === 2) {
          const pts = Array.from(touchPts.current.values());
          const p1 = pts[0]!;
          const p2 = pts[1]!;
          const dist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
          const angle = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
          const ratio = dist / pinchStart.current.dist;
          const nextW = Math.round(Math.max(100, Math.min(900, pinchStart.current.origW * ratio)));
          const nextH = Math.round(Math.max(90, Math.min(900, pinchStart.current.origH * ratio)));
          const nextRot = Math.round((pinchStart.current.origRot + (angle - pinchStart.current.angle)) % 360);
          liveGestureRef.current = { width: nextW, height: nextH, rotation: nextRot };
          setGestureScale(nextW / Math.max(1, img.width));
          setGestureRotation(nextRot);
        }
      }}
      onPointerUp={finishPinch}
      onPointerCancel={finishPinch}
      style={{
        position: 'absolute',
        insetInlineStart: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
        maxWidth: 'calc(100% - 24px)',
        transform:
          rotation !== 0 || gestureScale !== 1
            ? `rotate(${rotation}deg) scale(${gestureScale})`
            : undefined,
        transformOrigin: 'center center',
        zIndex: showChrome ? Math.max(img.zIndex, 18) : img.zIndex,
      }}
      className={`flex touch-none flex-col overflow-hidden rounded-xl border transition-shadow duration-150 ${
        readOnly ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'
      } ${showChrome ? 'border-accent shadow-lg' : 'border-transparent'}`}
    >
      {!readOnly && (
        <div
          className={`no-print flex h-8 shrink-0 items-center justify-between bg-black/65 px-2 text-white transition-opacity duration-150 sm:h-6 ${
            showChrome ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <div className="flex min-w-0 items-center gap-1 text-[10px]">
            <GripHorizontal className="h-3.5 w-3.5 shrink-0" />
            <span className="max-w-[100px] truncate">{img.name}</span>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onTransformChange({ rotation: ((img.rotation ?? 0) - 15 + 360) % 360 });
              }}
              className="flex h-5 w-5 items-center justify-center rounded hover:bg-black/40"
              title="چرخش ۱۵- درجه"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onTransformChange({ rotation: ((img.rotation ?? 0) + 15) % 360 });
              }}
              className="flex h-5 w-5 items-center justify-center rounded hover:bg-black/40"
              title="چرخش ۱۵+ درجه"
            >
              <RotateCw className="h-3 w-3" />
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onRemove();
              }}
              className="flex h-5 w-5 items-center justify-center rounded text-rose-300 hover:bg-black/40 hover:text-rose-200"
              title="حذف تصویر"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}

      <div className="relative min-h-0 flex-1 bg-surface/20">
        {src ? (
          <img
            src={src}
            alt={img.name}
            draggable={false}
            className="h-full w-full select-none object-contain"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs text-ink-muted">
            در حال بارگذاری...
          </div>
        )}
      </div>

      {!readOnly && (
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation();
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            onStartResize(e);
          }}
          className={`no-print absolute bottom-0 end-0 z-10 flex h-8 w-8 touch-none cursor-nesw-resize items-center justify-center rounded-se-lg bg-accent text-white shadow transition-opacity duration-150 sm:h-7 sm:w-7 ${
            showChrome ? 'opacity-100' : 'opacity-0'
          }`}
          title="تغییر اندازه"
          aria-label="تغییر اندازه"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
});

export const FreeformCanvas: React.FC<FreeformCanvasProps> = ({
  page,
  activeEditor,
  inkOverlay,
  renderInkOverlay,
  inkMode,
  readOnly = false,
  isDark = false,
  zoom = 100,
  onChangeZoom,
  onAutoActivatePen,
  onActiveEditorChange,
  onActiveContainerChange,
  resolveEditorRef,
  headerExtras,
}) => {
  const { updatePage, canUndo, canRedo, undoGlobal, redoGlobal } = useNotebookStore();
  const {
    locale,
    digitMode,
    showGregorianAlongside,
    defaultFontFamily,
    defaultFontSize,
    lineHeight,
    canvasPageSize,
  } = useSettingsStore();
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const zoomWrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasPinchRef = useRef<{
    startDist: number;
    startZoom: number;
    liveZoom: number;
    lastMidX: number;
    lastMidY: number;
  } | null>(null);
  const dragRafRef = useRef<number | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const editorsMapRef = useRef<Map<string, Editor>>(new Map());
  const containerElsMapRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const containersRef = useRef(page.containers);
  containersRef.current = page.containers;
  const activeContainerIdLocalRef = useRef<string | null>(null);
  const newlyCreatedIdRef = useRef<string | null>(null);
  const [newlyCreatedId, setNewlyCreatedId] = useState<string | null>(null);
  newlyCreatedIdRef.current = newlyCreatedId;
  const maxContentXRef = useRef(0);

  const resolverFn = useCallback(() => {
    if (activeContainerIdLocalRef.current) {
      const activeEd = editorsMapRef.current.get(activeContainerIdLocalRef.current);
      if (activeEd && !activeEd.isDestroyed && activeEd.view?.dom?.isConnected) {
        return activeEd;
      }
    }
    for (const c of containersRef.current) {
      const ed = editorsMapRef.current.get(c.id);
      if (ed && !ed.isDestroyed && ed.view?.dom?.isConnected) {
        return ed;
      }
    }
    return null;
  }, []);

  if (resolveEditorRef) {
    resolveEditorRef.current = resolverFn;
  }

  useEffect(() => {
    if (!resolveEditorRef) return;
    resolveEditorRef.current = resolverFn;
    return () => {
      if (resolveEditorRef.current === resolverFn) {
        resolveEditorRef.current = null;
      }
    };
  }, [resolveEditorRef, resolverFn]);
  const [hoveredContainerId, setHoveredContainerId] = useState<string | null>(null);
  const [focusedContainerId, setFocusedContainerId] = useState<string | null>(null);
  const [isCoarsePointer, setIsCoarsePointer] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse)');
    const onChange = (e: MediaQueryListEvent) => setIsCoarsePointer(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const [liveRect, setLiveRect] = useState<LiveRect | null>(null);
  const liveRectRef = useRef<LiveRect | null>(null);

  const [canvasCtxMenu, setCanvasCtxMenu] = useState<{
    x: number;
    y: number;
    canvasX: number;
    canvasY: number;
    containerId?: string;
    imageId?: string;
  } | null>(null);
  const [extraInkHeight, setExtraInkHeight] = useState(0);
  const [canvasClientW, setCanvasClientW] = useState(0);
  const [editingPageDate, setEditingPageDate] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<AttachmentRef | null>(null);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const measure = () => setCanvasClientW(el.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setExtraInkHeight(0);
    setNewlyCreatedId(null);
  }, [page.id]);

  const dragState = useRef<{
    target: 'container' | 'image' | 'attachment';
    type: 'move' | 'resize' | 'resize-width';
    itemId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const canvasImages = page.canvasImages ?? EMPTY_CANVAS_IMAGES;
  const latestRef = useRef({ page, zoom, readOnly, updatePage });
  latestRef.current = { page, zoom, readOnly, updatePage };

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const ds = dragState.current;
      if (!ds || latestRef.current.readOnly) return;
      if (e.buttons === 0) {
        dragState.current = null;
        return;
      }
      const scale = Math.max(0.5, latestRef.current.zoom / 100);
      const isRtl = document.documentElement.dir === 'rtl';
      const dxLogical = (isRtl ? ds.startX - e.clientX : e.clientX - ds.startX) / scale;
      const dy = (e.clientY - ds.startY) / scale;

      const next: LiveRect = {
        target: ds.target,
        itemId: ds.itemId,
        x: ds.type === 'move' ? Math.max(8, Math.round(ds.origX + dxLogical)) : ds.origX,
        y: ds.type === 'move' ? Math.max(8, Math.round(ds.origY + dy)) : ds.origY,
        width:
          ds.type === 'move'
            ? ds.origW
            : Math.max(ds.target === 'image' ? 100 : 200, Math.round(ds.origW + dxLogical)),
        height:
          ds.type === 'resize'
            ? Math.max(ds.target === 'image' ? 90 : 28, Math.round(ds.origH + dy))
            : ds.origH,
      };
      liveRectRef.current = next;
      if (dragRafRef.current === null) {
        dragRafRef.current = requestAnimationFrame(() => {
          dragRafRef.current = null;
          setLiveRect(liveRectRef.current);
        });
      }
    };

    const stopDrag = () => {
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      const ds = dragState.current;
      const finalRect = liveRectRef.current;
      dragState.current = null;
      liveRectRef.current = null;
      setLiveRect(null);

      if (!ds || !finalRect) return;
      const { page: curPage, updatePage: doUpdate } = latestRef.current;
      if (finalRect.target === 'container') {
        const containers = curPage.containers.map((c) =>
          c.id === finalRect.itemId
            ? {
                ...c,
                x: finalRect.x,
                y: finalRect.y,
                width: finalRect.width,
                height: finalRect.height,
              }
            : c,
        );
        doUpdate(curPage.id, { containers }, true);
      } else if (finalRect.target === 'image') {
        const nextImages = (curPage.canvasImages ?? []).map((img) =>
          img.id === finalRect.itemId
            ? {
                ...img,
                x: finalRect.x,
                y: finalRect.y,
                width: finalRect.width,
                height: finalRect.height,
              }
            : img,
        );
        doUpdate(curPage.id, { canvasImages: nextImages }, true);
      } else {
        const nextAttachments = curPage.attachments.map((att, idx) => {
          const key = att.id ?? `${att.hash}-${idx}`;
          return key === finalRect.itemId
            ? {
                ...att,
                id: att.id ?? key,
                x: finalRect.x,
                y: finalRect.y,
                width: finalRect.width,
                height: finalRect.height,
              }
            : att;
        });
        doUpdate(curPage.id, { attachments: nextAttachments }, true);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', stopDrag);
    window.addEventListener('pointercancel', stopDrag);
    window.addEventListener('blur', stopDrag);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', stopDrag);
      window.removeEventListener('pointercancel', stopDrag);
      window.removeEventListener('blur', stopDrag);
    };
  }, []);

  const clientToStageCoords = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } => {
      const stageEl = stageRef.current;
      if (!stageEl) return { x: 24, y: 24 };
      const rect = stageEl.getBoundingClientRect();
      const scale = Math.max(0.5, zoom / 100);
      const isRtl = document.documentElement.dir === 'rtl';
      const x = Math.max(8, Math.round((isRtl ? rect.right - clientX : clientX - rect.left) / scale));
      const y = Math.max(12, Math.round((clientY - rect.top) / scale));
      return { x, y };
    },
    [zoom],
  );

  const addContainerAt = (x: number, y: number, initialContent?: Record<string, unknown>) => {
    const curPage = latestRef.current.page;
    const retained = curPage.containers.filter((c) => !isContainerDocEmpty(c.content));
    const maxZ = retained.reduce((m, c) => Math.max(m, c.zIndex), 0);
    const id = createId();
    const isDesktopStage = (stageRef.current?.clientWidth ?? 0) >= 640;
    const blockW = initialContent ? 440 : isDesktopStage ? 480 : 340;
    const stageWidth = stageRef.current?.clientWidth ?? 0;
    const clampedX =
      stageWidth > blockW + 16
        ? Math.max(10, Math.min(x, stageWidth - Math.min(blockW, 220)))
        : Math.max(10, x);
    const next: NoteContainer = {
      id,
      x: clampedX,
      y: Math.max(14, y),
      width: blockW,
      height: 28,
      zIndex: maxZ + 1,
      dir: 'rtl',
      content: initialContent ?? { type: 'doc', content: [{ type: 'paragraph' }] },
    };
    newlyCreatedIdRef.current = id;
    activeContainerIdLocalRef.current = id;
    onActiveContainerChange?.(id);
    setNewlyCreatedId(id);
    updatePage(curPage.id, { containers: [...retained, next] }, true);
  };

  const updateContainer = (id: string, patch: Partial<NoteContainer>, immediate = false) => {
    const curPage = latestRef.current.page;
    const containers = curPage.containers.map((c) => (c.id === id ? { ...c, ...patch } : c));
    updatePage(curPage.id, { containers }, immediate);
  };

  const removeContainer = (id: string) => {
    const curPage = latestRef.current.page;
    const remaining = curPage.containers.filter((c) => c.id !== id);
    if (remaining.length === 0) {
      const resetId = createId();
      setNewlyCreatedId(resetId);
      updatePage(
        curPage.id,
        {
          containers: [
            {
              id: resetId,
              x: 12,
              y: 16,
              width: 360,
              height: 28,
              zIndex: 1,
              dir: 'rtl',
              content: { type: 'doc', content: [{ type: 'paragraph' }] },
            },
          ],
        },
        true,
      );
      return;
    }
    updatePage(curPage.id, { containers: remaining }, true);
  };

  const cycleDir = (c: NoteContainer) => {
    const order: BlockDirection[] = ['auto', 'rtl', 'ltr'];
    const next = order[(order.indexOf(c.dir) + 1) % order.length] ?? 'auto';
    updateContainer(c.id, { dir: next }, true);
  };

  const handleFilesSave = async (
    files: Array<{ name: string; mimeType: string; bytes: Uint8Array }>,
    dropPoint?: { x: number; y: number },
  ) => {
    const fs = getPlatform().fileSystem;
    const newRefs: AttachmentRef[] = [];
    const newImgs: CanvasImage[] = [];
    let maxZ = Math.max(
      page.containers.reduce((m, c) => Math.max(m, c.zIndex), 0),
      canvasImages.reduce((m, c) => Math.max(m, c.zIndex), 0),
    );

    const defaultPos = dropPoint ?? getVisibleCanvasPoint(zoom, 28, 72);
    for (const f of files) {
      const isImage = f.mimeType.startsWith('image/');
      const isVideo = f.mimeType.startsWith('video/');
      const isAudio = f.mimeType.startsWith('audio/');
      const saved = await fs.saveAsset(f.bytes, f.mimeType, isImage);
      maxZ += 1;
      newRefs.push({
        id: createId(),
        hash: saved.hash,
        name: f.name,
        mimeType: saved.mimeType,
        size: saved.size,
        x: isImage ? undefined : Math.max(12, defaultPos.x + newRefs.length * 20),
        y: isImage ? undefined : Math.max(16, defaultPos.y + newRefs.length * 24),
        width: isImage ? saved.width : isVideo ? 360 : isAudio ? 320 : 260,
        height: isImage ? saved.height : isVideo ? 250 : isAudio ? 112 : 76,
        zIndex: isImage ? undefined : maxZ,
      });
      if (isImage) {
        maxZ += 1;
        const w = Math.min(360, Math.max(180, saved.width ?? 280));
        const ratio = saved.width && saved.height ? saved.height / saved.width : 0.75;
        const h = Math.round(w * ratio) + 24;
        newImgs.push({
          id: createId(),
          hash: saved.hash,
          name: f.name,
          mimeType: saved.mimeType,
          x: Math.max(12, defaultPos.x + newImgs.length * 20),
          y: Math.max(16, defaultPos.y + newImgs.length * 24),
          width: w,
          height: Math.max(140, Math.min(380, h)),
          zIndex: maxZ,
        });
      }
    }

    if (newRefs.length > 0) {
      updatePage(
        page.id,
        {
          attachments: [...page.attachments, ...newRefs],
          canvasImages: [...canvasImages, ...newImgs],
        },
        true,
      );
    }
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    if (readOnly) return;
    const items = Array.from(e.clipboardData.items);
    const imageItems = items.filter((it) => it.type.startsWith('image/'));
    if (imageItems.length === 0) return;
    e.preventDefault();
    const collected: Array<{ name: string; mimeType: string; bytes: Uint8Array }> = [];
    for (const item of imageItems) {
      const file = item.getAsFile();
      if (!file) continue;
      collected.push({
        name: file.name || `clipboard-${Date.now()}.png`,
        mimeType: file.type,
        bytes: new Uint8Array(await file.arrayBuffer()),
      });
    }
    await handleFilesSave(collected);
  };

  const handleDrop = async (e: React.DragEvent) => {
    if (readOnly || !e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
    e.preventDefault();
    const dropPoint = clientToStageCoords(e.clientX, e.clientY);
    const files = Array.from(e.dataTransfer.files);
    const collected = await Promise.all(
      files.map(async (f) => ({
        name: f.name,
        mimeType: f.type || 'application/octet-stream',
        bytes: new Uint8Array(await f.arrayBuffer()),
      })),
    );
    await handleFilesSave(collected, dropPoint);
  };

  const downloadAttachment = async (att: AttachmentRef) => {
    const bytes = await getPlatform().fileSystem.readAsset(att.hash);
    if (!bytes) return;
    await getPlatform().dialogs.saveFile(att.name, bytes);
  };

  const renameAttachment = (hash: string, attId: string | undefined, nextName: string) => {
    if (readOnly) return;
    const trimmed = nextName.trim();
    if (!trimmed) return;
    updatePage(
      page.id,
      {
        attachments: page.attachments.map((a) =>
          (attId && a.id === attId) || a.hash === hash ? { ...a, name: trimmed } : a,
        ),
      },
      true,
    );
  };

  const removeAttachment = (hash: string) => {
    if (readOnly) return;
    updatePage(
      page.id,
      {
        attachments: page.attachments.filter((a) => a.hash !== hash),
        canvasImages: canvasImages.filter((i) => i.hash !== hash),
      },
      true,
    );
  };

  const removeCanvasImage = (imgId: string) => {
    if (readOnly) return;
    const target = canvasImages.find((i) => i.id === imgId);
    const remainingImages = canvasImages.filter((i) => i.id !== imgId);
    const hashStillUsed = target
      ? remainingImages.some((i) => i.hash === target.hash)
      : true;
    const nextAttachments =
      target && !hashStillUsed
        ? page.attachments.filter((a) => a.hash !== target.hash)
        : page.attachments;
    updatePage(
      page.id,
      { canvasImages: remainingImages, attachments: nextAttachments },
      true,
    );
  };

  const canvasAttachments = useMemo(
    () => page.attachments.filter((a) => !a.mimeType.startsWith('image/')),
    [page.attachments],
  );

  const createdDate = new Date(page.createdAt);
  const jCreated = dateToJalali(createdDate);
  const weekdayName =
    PERSIAN_WEEKDAYS_FULL[jalaliWeekdayIndex(jCreated.jy, jCreated.jm, jCreated.jd)] ?? '';
  const timeText = formatDigits(
    `${String(createdDate.getHours()).padStart(2, '0')}:${String(createdDate.getMinutes()).padStart(2, '0')}`,
    digitMode,
  );
  const dateLine = `${weekdayName}، ${formatJalaliDate(createdDate, {
    digitMode,
    showGregorian: showGregorianAlongside,
  })}   ${timeText}`;

  const lineHeightValue =
    lineHeight === 'compact' ? '1.5' : lineHeight === 'relaxed' ? '2.15' : '1.85';

  // Authentic OneNote rule lines & grid colors (scroll & scale 1:1 with canvas stage!)
  const isRuled = Boolean(page.ruleLines && page.ruleLines.startsWith('ruled-'));
  const resolvedPageBg = page.pageColor
    ? isDark
      ? `color-mix(in srgb, ${page.pageColor} 20%, var(--bg-elevated))`
      : page.pageColor
    : undefined;

  const stageLinesStyle: React.CSSProperties = useMemo(() => {
    const ruledGaps: Record<string, number> = {
      'ruled-1': 20,
      'ruled-2': 26,
      'ruled-3': 34,
      'ruled-4': 44,
    };
    const gridSteps: Record<string, number> = {
      'grid-1': 16,
      'grid-2': 22,
      'grid-3': 30,
      'grid-4': 40,
    };

    if (page.ruleLines && page.ruleLines in ruledGaps) {
      const gap = ruledGaps[page.ruleLines] ?? 26;
      return {
        backgroundImage: `repeating-linear-gradient(to bottom, transparent 0px, transparent ${gap - 1}px, rgba(59, 130, 246, 0.25) ${gap - 1}px, rgba(59, 130, 246, 0.25) ${gap}px)`,
      };
    }
    if (page.ruleLines && page.ruleLines in gridSteps) {
      const step = gridSteps[page.ruleLines] ?? 22;
      return {
        backgroundImage:
          'linear-gradient(to right, rgba(59, 130, 246, 0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(59, 130, 246, 0.22) 1px, transparent 1px)',
        backgroundSize: `${step}px ${step}px`,
      };
    }
    return {};
  }, [page.ruleLines]);

  const maxContentY = useMemo(() => {
    let maxY = 720;
    let maxX = 0;
    for (const c of page.containers) {
      const bottom = c.y + Math.max(c.height, 80);
      if (bottom > maxY) maxY = bottom;
      const rightEdge = c.x + Math.max(c.width, 240);
      if (rightEdge > maxX) maxX = rightEdge;
    }
    for (const im of canvasImages) {
      const bottom = im.y + im.height;
      if (bottom > maxY) maxY = bottom;
      const rightEdge = im.x + im.width;
      if (rightEdge > maxX) maxX = rightEdge;
    }
    for (const att of canvasAttachments) {
      const bottom = (att.y ?? 200) + (att.height ?? 140);
      if (bottom > maxY) maxY = bottom;
      const rightEdge = (att.x ?? 36) + (att.width ?? 320);
      if (rightEdge > maxX) maxX = rightEdge;
    }
    for (const s of page.inkStrokes) {
      for (const pt of s.points) {
        if (pt[1] > maxY) maxY = pt[1];
        const distFromStart = locale === 'fa' ? RTL_INK_ANCHOR_WIDTH - pt[0] : pt[0];
        if (distFromStart > maxX) maxX = distFromStart;
      }
    }
    maxContentXRef.current = maxX;
    return maxY;
  }, [page.containers, canvasImages, canvasAttachments, page.inkStrokes, locale]);

  const dynamicCanvasMinHeight = Math.max(maxContentY + 460, 960) + extraInkHeight;
  const isA4Mode = canvasPageSize === 'a4';
  // On mobile (<640px) keep width locked to viewport; visually the canvas always fills 100% width
  // with zero visible borders or page-break lines, while A4 fitting happens automatically at print/PDF time.
  const dynamicCanvasMinWidth =
    canvasClientW > 0 && canvasClientW < 640
      ? undefined
      : isA4Mode
        ? undefined
        : maxContentXRef.current > Math.max(760, canvasClientW - 80)
          ? maxContentXRef.current + 120
          : undefined;
  const handleAutoExpandInk = useCallback(
    (_x: number, y: number) => {
      if (y > dynamicCanvasMinHeight - 180) {
        setExtraInkHeight((h) => h + 420);
      }
    },
    [dynamicCanvasMinHeight],
  );
  const isRtlLayout = locale === 'fa';
  const zoomLatestRef = useRef({ zoom, onChangeZoom, dynamicCanvasMinHeight, isRtlLayout });
  zoomLatestRef.current = { zoom, onChangeZoom, dynamicCanvasMinHeight, isRtlLayout };

  // Native non-passive touch listeners for silky 60fps focal-point 2-finger pinch-zoom + pan on Android WebView
  useEffect(() => {
    const scroller = canvasRef.current;
    if (!scroller) return;

    const onTouchStart = (e: TouchEvent) => {
      const { zoom: curZoom, onChangeZoom: setZ } = zoomLatestRef.current;
      if (e.touches.length >= 2) {
        // Cancel any single-finger drag in progress when a 2nd finger lands
        dragState.current = null;
        setLiveRect(null);
      }
      if (e.touches.length !== 2 || !setZ) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-canvas-image="true"]') || target?.closest('[data-ruler="true"]')) {
        return;
      }
      const t1 = e.touches[0]!;
      const t2 = e.touches[1]!;
      canvasPinchRef.current = {
        startDist: Math.max(12, Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY)),
        startZoom: curZoom,
        liveZoom: curZoom,
        lastMidX: (t1.clientX + t2.clientX) / 2,
        lastMidY: (t1.clientY + t2.clientY) / 2,
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      const st = canvasPinchRef.current;
      const { onChangeZoom: setZ, dynamicCanvasMinHeight: minH } = zoomLatestRef.current;
      if (!st || e.touches.length !== 2 || !setZ) return;
      if (e.cancelable) e.preventDefault();

      const t1 = e.touches[0]!;
      const t2 = e.touches[1]!;
      const dist = Math.max(12, Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY));
      const midX = (t1.clientX + t2.clientX) / 2;
      const midY = (t1.clientY + t2.clientY) / 2;
      const prevZoom = st.liveZoom;
      const liveZ = Math.max(50, Math.min(250, st.startZoom * (dist / st.startDist)));
      st.liveZoom = liveZ;

      const stageEl = stageRef.current;
      if (stageEl) {
        stageEl.style.transform = Math.abs(liveZ - 100) < 0.5 ? '' : `scale(${liveZ / 100})`;
      }
      const wrapEl = zoomWrapperRef.current;
      if (wrapEl) {
        wrapEl.style.minHeight = `${Math.round(minH * (liveZ / 100))}px`;
      }

      // Focal-point scroll compensation so canvas zooms smoothly toward the midpoint of the user's fingers
      const rect = scroller.getBoundingClientRect();
      const focalY = midY - rect.top;
      const scaleRatio = liveZ / Math.max(1, prevZoom);
      const nextScrollTop = (scroller.scrollTop + focalY) * scaleRatio - focalY + (st.lastMidY - midY);
      scroller.scrollTop = Math.max(0, nextScrollTop);
      scroller.scrollLeft += st.lastMidX - midX;

      st.lastMidX = midX;
      st.lastMidY = midY;
    };

    const finishPinch = () => {
      const st = canvasPinchRef.current;
      canvasPinchRef.current = null;
      const { zoom: curZoom, onChangeZoom: setZ } = zoomLatestRef.current;
      if (st && setZ) {
        const committed = Math.round(st.liveZoom);
        if (committed !== curZoom) {
          setZ(committed);
        }
      }
    };

    scroller.addEventListener('touchstart', onTouchStart, { passive: true });
    scroller.addEventListener('touchmove', onTouchMove, { passive: false });
    scroller.addEventListener('touchend', finishPinch, { passive: true });
    scroller.addEventListener('touchcancel', finishPinch, { passive: true });
    return () => {
      scroller.removeEventListener('touchstart', onTouchStart);
      scroller.removeEventListener('touchmove', onTouchMove);
      scroller.removeEventListener('touchend', finishPinch);
      scroller.removeEventListener('touchcancel', finishPinch);
    };
  }, []);

  return (
    <div
      style={{
        backgroundColor: resolvedPageBg,
        fontFamily: defaultFontFamily,
        fontSize: defaultFontSize,
        lineHeight: lineHeightValue,
      }}
      className="relative flex h-full flex-col overflow-hidden bg-elevated transition-colors duration-200"
    >
      <div className="relative z-10 ps-5 pe-4 pt-3.5 pb-2 sm:ps-7 sm:pe-6 sm:pt-4">
        {isRuled && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 start-3 z-0 w-px bg-rose-500/45 sm:start-4"
          />
        )}
        <input
          value={page.title}
          readOnly={readOnly}
          onChange={(e) => !readOnly && updatePage(page.id, { title: e.target.value })}
          onKeyDown={(e) => {
            if (readOnly) return;
            if (e.key === 'Enter' || e.key === 'ArrowDown') {
              e.preventDefault();
              const first = page.containers[0];
              if (first) {
                const ed = editorsMapRef.current.get(first.id);
                if (ed) {
                  activeContainerIdLocalRef.current = first.id;
                  onActiveEditorChange(ed);
                  onActiveContainerChange?.(first.id);
                  ed.commands.focus('end');
                  return;
                }
              }
              addContainerAt(12, 16);
            }
          }}
          placeholder="عنوان صفحه..."
          dir="auto"
          className="w-full max-w-3xl bg-transparent text-2xl font-semibold tracking-tight text-ink outline-none placeholder:text-ink-muted/45"
        />
        <div className="mt-1.5 h-px w-80 max-w-full bg-border" />
        <div className="mt-1.5 flex items-center">
          {readOnly ? (
            <span className="text-[11px] text-ink-muted">{dateLine}</span>
          ) : (
            <button
              type="button"
              onClick={() => setEditingPageDate(true)}
              className="group -ms-1.5 inline-flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-[11px] text-ink-muted transition-colors hover:bg-muted/80 hover:text-ink"
              title="ویرایش تاریخ و ساعت یادداشت"
            >
              <Calendar className="h-3 w-3 shrink-0 text-accent/70 transition-colors group-hover:text-accent" />
              <span>{dateLine}</span>
              <Pencil className="h-2.5 w-2.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-75" />
            </button>
          )}
        </div>
        {headerExtras}
      </div>

      {editingPageDate &&
        createPortal(
          <JalaliDatePicker
            title="ویرایش تاریخ و ساعت صفحه"
            includeTime
            initialIso={page.createdAt}
            onSelect={(iso) => {
              updatePage(page.id, { createdAt: iso }, true);
            }}
            onClose={() => setEditingPageDate(false)}
          />,
          document.body,
        )}

      {/* Freeform Canvas Area */}
      <div
        ref={canvasRef}
        data-canvas-scroller="true"
        onCopy={() => {
          copyFromEditor(activeEditor);
        }}
        onCut={() => {
          copyFromEditor(activeEditor);
        }}
        onPointerDownCapture={(e) => {
          if (readOnly) return;
          if (e.pointerType === 'pen' && !inkMode && onAutoActivatePen) {
            const target = e.target as HTMLElement | null;
            if (target?.closest('button, a, input, select')) return;
            e.preventDefault();
            e.stopPropagation();
            onAutoActivatePen(e.nativeEvent);
          }
        }}
        onPaste={(e) => void handlePaste(e)}
        onDragOver={(e) => !readOnly && e.preventDefault()}
        onDrop={(e) => void handleDrop(e)}
        onWheel={(e) => {
          if (e.ctrlKey && onChangeZoom) {
            e.preventDefault();
            onChangeZoom(Math.max(50, Math.min(250, zoom + (e.deltaY < 0 ? 10 : -10))));
          }
        }}
        onContextMenu={(e) => {
          if (inkMode || readOnly || isCoarsePointer) return;
          e.preventDefault();
          const { x: cx, y: cy } = clientToStageCoords(e.clientX, e.clientY);
          setCanvasCtxMenu({ x: e.clientX, y: e.clientY, canvasX: cx, canvasY: cy });
        }}
        onClick={(e) => {
          if (readOnly || inkMode) return;
          const targetEl = e.target as HTMLElement | null;
          if (!targetEl) return;
          if (
            targetEl.closest('[data-note-container="true"]') ||
            targetEl.closest('[data-canvas-image="true"]') ||
            targetEl.closest('[data-canvas-attachment="true"]') ||
            targetEl.closest('[data-attachments-bar="true"]') ||
            targetEl.closest('button, a, input, select, textarea, [role="menu"]')
          ) {
            return;
          }
          const { x, y } = clientToStageCoords(e.clientX, e.clientY);
          const scale = Math.max(0.5, zoom / 100);
          const hitExisting = page.containers.find((c) => {
            const el = containerElsMapRef.current.get(c.id);
            const actualH = el
              ? Math.max(el.getBoundingClientRect().height / scale, 28)
              : Math.max(c.height, 28);
            const actualW = el
              ? Math.max(el.getBoundingClientRect().width / scale, 80)
              : c.width;
            return (
              x >= c.x - 8 &&
              x <= c.x + actualW + 8 &&
              y >= c.y - 6 &&
              y <= c.y + actualH + 6
            );
          });
          if (hitExisting) {
            activeContainerIdLocalRef.current = hitExisting.id;
            const ed = editorsMapRef.current.get(hitExisting.id);
            if (ed) {
              onActiveEditorChange(ed);
              onActiveContainerChange?.(hitExisting.id);
              ed.commands.focus('end');
            }
          } else {
            addContainerAt(x, Math.max(16, y - 10));
          }
        }}
        className={`relative min-h-0 flex-1 overflow-auto overscroll-contain ps-2 pe-2 py-2 sm:ps-4 sm:pe-4 sm:py-2.5 ${
          !readOnly && !inkMode ? 'cursor-text' : ''
        }`}
      >
        <div
          ref={zoomWrapperRef}
          data-canvas-bg="true"
          style={{
            minHeight: Math.round(dynamicCanvasMinHeight * (zoom / 100)),
            minWidth: dynamicCanvasMinWidth
              ? Math.round(dynamicCanvasMinWidth * (zoom / 100))
              : undefined,
          }}
          className="relative w-full"
        >
          <div
            ref={stageRef}
            data-canvas-bg="true"
            data-canvas-stage="true"
            style={{
              ...stageLinesStyle,
              transform: zoom !== 100 ? `scale(${zoom / 100})` : undefined,
              transformOrigin: isRtlLayout ? 'top right' : 'top left',
              willChange: 'transform',
              minHeight: dynamicCanvasMinHeight,
              minWidth: dynamicCanvasMinWidth,
            }}
            className="relative w-full"
          >
            {isRuled && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 start-1 z-0 w-px bg-rose-500/45 sm:start-0"
              />
            )}
          {page.containers.map((container) => {
            const isDraggingThis =
              Boolean(liveRect && liveRect.target === 'container' && liveRect.itemId === container.id);
            const rect =
              liveRect && liveRect.target === 'container' && liveRect.itemId === container.id
                ? liveRect
                : container;
            const isEmpty = isContainerDocEmpty(container.content);
            const isHovered =
              !readOnly &&
              !isEmpty &&
              (hoveredContainerId === container.id ||
                isDraggingThis ||
                (isCoarsePointer && focusedContainerId === container.id));
            const shouldAutoFocus =
              container.id === newlyCreatedId ||
              (!newlyCreatedId &&
                !readOnly &&
                !inkMode &&
                page.containers.length === 1 &&
                isEmpty &&
                page.inkStrokes.length === 0);
            return (
              <div
                key={container.id}
                ref={(el) => {
                  if (el) containerElsMapRef.current.set(container.id, el);
                  else containerElsMapRef.current.delete(container.id);
                }}
                data-note-container="true"
                onPointerEnter={() => setHoveredContainerId(container.id)}
                onPointerLeave={() =>
                  setHoveredContainerId((prev) => (prev === container.id ? null : prev))
                }
                onContextMenu={(e) => {
                  if (readOnly || isCoarsePointer) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const ed = editorsMapRef.current.get(container.id);
                  if (ed) {
                    onActiveEditorChange(ed);
                    onActiveContainerChange?.(container.id);
                  }
                  setCanvasCtxMenu({
                    x: e.clientX,
                    y: e.clientY,
                    canvasX: container.x,
                    canvasY: container.y,
                    containerId: container.id,
                  });
                }}
                style={{
                  position: 'absolute',
                  insetInlineStart:
                    canvasClientW > 0 && canvasClientW < 640 ? Math.min(rect.x, 8) : rect.x,
                  top: rect.y,
                  width:
                    canvasClientW > 0 && canvasClientW < 640
                      ? Math.min(rect.width, Math.max(200, canvasClientW - 32))
                      : rect.width,
                  minHeight: Math.min(rect.height, 28),
                  zIndex: container.zIndex,
                }}
                className={`relative flex flex-col rounded-md border transition-colors duration-150 ${
                  readOnly || isEmpty
                    ? 'border-transparent bg-transparent'
                    : isDraggingThis
                      ? 'border-accent/65 bg-elevated/85 shadow-sm'
                      : isHovered
                        ? 'border-border bg-elevated/45'
                        : 'border-transparent bg-transparent'
                }`}
              >
                {/* Compact floating drag pill (takes zero vertical space inside block; hidden when block is empty) */}
                {isHovered && (
                  <div
                    onPointerDown={(e) => {
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                      dragState.current = {
                        target: 'container',
                        type: 'move',
                        itemId: container.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        origX: container.x,
                        origY: container.y,
                        origW: container.width,
                        origH: container.height,
                      };
                    }}
                    className="no-print touch-handle absolute -top-5 start-0 z-20 flex h-5 touch-none cursor-grab items-center gap-1 rounded-t-md border border-b-0 border-border bg-elevated px-1.5 shadow-xs active:cursor-grabbing"
                  >
                    <GripHorizontal className="h-3 w-3 text-ink-muted" />
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        cycleDir(container);
                      }}
                      className="flex h-4 items-center gap-0.5 rounded px-1 text-[9px] text-ink-muted hover:bg-muted hover:text-ink"
                      title="تغییر جهت بلوک (Auto / RTL / LTR)"
                    >
                      <ArrowLeftRight className="h-2.5 w-2.5" />
                      <span>{container.dir.toUpperCase()}</span>
                    </button>
                    {page.containers.length > 1 && (
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          removeContainer(container.id);
                        }}
                        className="flex h-4 w-4 items-center justify-center rounded text-rose-500 hover:bg-muted"
                        title="حذف بلوک"
                        aria-label="حذف بلوک"
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </div>
                )}

                <div className="min-w-0 flex-1 px-1.5 py-0.5">
                  <TipTapBlock
                    content={container.content}
                    dir={container.dir}
                    editable={!readOnly}
                    autoFocus={shouldAutoFocus}
                    onChange={(json) => updateContainer(container.id, { content: json })}
                    onRegisterEditor={(ed) => {
                      if (ed) {
                        editorsMapRef.current.set(container.id, ed);
                        if (
                          container.id === newlyCreatedId ||
                          editorsMapRef.current.size === 1 ||
                          page.containers[0]?.id === container.id
                        ) {
                          activeContainerIdLocalRef.current = container.id;
                          onActiveEditorChange(ed);
                          onActiveContainerChange?.(container.id);
                        }
                      } else {
                        editorsMapRef.current.delete(container.id);
                        if (activeContainerIdLocalRef.current === container.id) {
                          const firstEntry = Array.from(editorsMapRef.current.entries()).find(
                            ([, candidate]) =>
                              candidate && !candidate.isDestroyed && candidate.view?.dom?.isConnected,
                          );
                          activeContainerIdLocalRef.current = firstEntry?.[0] ?? null;
                          onActiveEditorChange(firstEntry?.[1] ?? null);
                          onActiveContainerChange?.(firstEntry?.[0] ?? null);
                        }
                      }
                    }}
                    onFocusEditor={(ed) => {
                      activeContainerIdLocalRef.current = container.id;
                      setFocusedContainerId(container.id);
                      onActiveEditorChange(ed);
                      onActiveContainerChange?.(container.id);
                    }}
                    onBlurEmpty={() => {
                      if (
                        latestRef.current.page.containers.length > 1 &&
                        container.id !== newlyCreatedIdRef.current
                      ) {
                        removeContainer(container.id);
                      }
                    }}
                    onToggleDir={() => cycleDir(container)}
                  />
                </div>

                {/* OneNote-style sleek Edge Resize Bar */}
                {isHovered && (
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                      dragState.current = {
                        target: 'container',
                        type: 'resize-width',
                        itemId: container.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        origX: container.x,
                        origY: container.y,
                        origW: container.width,
                        origH: container.height,
                      };
                    }}
                    className="no-print touch-resize absolute inset-y-1 end-0 w-1 touch-none cursor-ew-resize rounded-full bg-accent/55"
                    title="تغییر عرض بلوک"
                  />
                )}
              </div>
            );
          })}

          {canvasImages.map((img) => (
            <div
              key={img.id}
              data-canvas-image="true"
              onContextMenu={(e) => {
                if (readOnly) return;
                e.preventDefault();
                e.stopPropagation();
                setCanvasCtxMenu({
                  x: e.clientX,
                  y: e.clientY,
                  canvasX: img.x,
                  canvasY: img.y,
                  imageId: img.id,
                });
              }}
            >
              <DraggableCanvasImage
                img={img}
                liveRect={liveRect}
                readOnly={readOnly}
                onStartDrag={(e) => {
                  dragState.current = {
                    target: 'image',
                    type: 'move',
                    itemId: img.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: img.x,
                    origY: img.y,
                    origW: img.width,
                    origH: img.height,
                  };
                }}
                onStartResize={(e) => {
                  dragState.current = {
                    target: 'image',
                    type: 'resize',
                    itemId: img.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: img.x,
                    origY: img.y,
                    origW: img.width,
                    origH: img.height,
                  };
                }}
                onTransformChange={(patch) => {
                  updatePage(
                    page.id,
                    {
                      canvasImages: canvasImages.map((im) =>
                        im.id === img.id ? { ...im, ...patch } : im,
                      ),
                    },
                    true,
                  );
                }}
                onRemove={() => removeCanvasImage(img.id)}
              />
            </div>
          ))}

          {canvasAttachments.map((att, idx) => {
            const attKey = att.id ?? `${att.hash}-${idx}`;
            return (
              <DraggableCanvasAttachment
                key={attKey}
                att={att}
                attKey={attKey}
                fallbackX={36 + (idx % 3) * 28}
                fallbackY={180 + idx * 125}
                liveRect={liveRect}
                readOnly={readOnly}
                onStartDrag={(e, r) => {
                  dragState.current = {
                    target: 'attachment',
                    type: 'move',
                    itemId: attKey,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: r.x,
                    origY: r.y,
                    origW: r.width,
                    origH: r.height,
                  };
                }}
                onStartResize={(e, r) => {
                  dragState.current = {
                    target: 'attachment',
                    type: 'resize',
                    itemId: attKey,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: r.x,
                    origY: r.y,
                    origW: r.width,
                    origH: r.height,
                  };
                }}
                onRename={(nextName) => renameAttachment(att.hash, att.id, nextName)}
                onDownload={() => setPreviewAttachment(att)}
                onRemove={() => removeAttachment(att.hash)}
              />
            );
          })}

          {renderInkOverlay ? renderInkOverlay(handleAutoExpandInk) : inkOverlay}

          {inkMode && !readOnly && (
            <button
              type="button"
              onClick={() => setExtraInkHeight((h) => h + 500)}
              className="no-print absolute bottom-3 start-4 z-[46] rounded-full border border-border bg-elevated/90 px-3 py-1.5 text-[11px] font-medium text-ink shadow-sm hover:bg-muted"
            >
              + افزایش فضای نوشتن
            </button>
          )}
          </div>
        </div>
      </div>

      {/* Bottom-end Floating Zoom Pill */}
      {onChangeZoom && (
        <div className="no-print absolute bottom-3 end-4 z-[46] flex items-center gap-1 rounded-full border border-border bg-elevated/90 px-2 py-1 text-[11px] shadow-md backdrop-blur-xs">
          <button
            type="button"
            onClick={() => onChangeZoom(Math.max(50, zoom - 10))}
            className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-muted"
            title="کوچک‌نمایی"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChangeZoom(100)}
            className="px-1 font-medium text-ink"
            title="بازنشانی زوم"
          >
            {zoom}%
          </button>
          <button
            type="button"
            onClick={() => onChangeZoom(Math.min(250, zoom + 10))}
            className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-muted"
            title="بزرگ‌نمایی"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Rich Context Menu (Clipboard, Canvas, Image, Block, and Table operations) */}
      {canvasCtxMenu && (() => {
        const targetContainer = canvasCtxMenu.containerId
          ? page.containers.find((c) => c.id === canvasCtxMenu.containerId)
          : undefined;
        const targetImage = canvasCtxMenu.imageId
          ? canvasImages.find((im) => im.id === canvasCtxMenu.imageId)
          : undefined;
        const firstConnectedEd = (() => {
          for (const ed of editorsMapRef.current.values()) {
            if (ed && !ed.isDestroyed && ed.view?.dom?.isConnected) return ed;
          }
          return null;
        })();
        const liveActiveEd =
          activeEditor && !activeEditor.isDestroyed && activeEditor.view?.dom?.isConnected
            ? activeEditor
            : firstConnectedEd;
        const targetEditor = targetContainer
          ? editorsMapRef.current.get(targetContainer.id) ?? liveActiveEd
          : liveActiveEd;
        const inTable = Boolean(targetContainer && targetEditor?.isActive('table'));

        const historyItems: ContextMenuItem[] = [];
        if (canUndo) {
          historyItems.push({
            id: 'undo',
            label: 'واگرد (Ctrl+Z)',
            icon: <Undo2 className="h-3.5 w-3.5 text-sky-600 rtl:scale-x-[-1]" />,
            onClick: () => void undoGlobal(),
          });
        }
        if (canRedo) {
          historyItems.push({
            id: 'redo',
            label: 'ازنو (Ctrl+Y)',
            icon: <Redo2 className="h-3.5 w-3.5 text-sky-600 rtl:scale-x-[-1]" />,
            onClick: () => void redoGlobal(),
          });
        }
        const hasHistoryTop = historyItems.length > 0;

        if (targetImage) {
          const maxZ = Math.max(
            page.containers.reduce((m, c) => Math.max(m, c.zIndex), 0),
            canvasImages.reduce((m, c) => Math.max(m, c.zIndex), 0),
          );
          const imageItems: ContextMenuItem[] = [
            ...historyItems,
            {
              id: 'img-bring-front',
              label: 'آوردن تصویر به رو',
              icon: <Maximize2 className="h-3.5 w-3.5 text-sky-600" />,
              dividerBefore: hasHistoryTop,
              onClick: () =>
                updatePage(
                  page.id,
                  {
                    canvasImages: canvasImages.map((im) =>
                      im.id === targetImage.id ? { ...im, zIndex: maxZ + 1 } : im,
                    ),
                  },
                  true,
                ),
            },
            {
              id: 'img-reset-size',
              label: 'بازنشانی اندازه تصویر',
              icon: <ZoomIn className="h-3.5 w-3.5 text-emerald-600" />,
              onClick: () =>
                updatePage(
                  page.id,
                  {
                    canvasImages: canvasImages.map((im) =>
                      im.id === targetImage.id ? { ...im, width: 280, height: 220 } : im,
                    ),
                  },
                  true,
                ),
            },
            {
              id: 'img-delete',
              label: 'حذف تصویر',
              icon: <Trash2 className="h-3.5 w-3.5" />,
              danger: true,
              dividerBefore: true,
              onClick: () => removeCanvasImage(targetImage.id),
            },
          ];
          return (
            <ContextMenu
              x={canvasCtxMenu.x}
              y={canvasCtxMenu.y}
              items={imageItems}
              onClose={() => setCanvasCtxMenu(null)}
            />
          );
        }

        const items: ContextMenuItem[] = [
          ...historyItems,
          {
            id: 'copy',
            label: 'کپی',
            icon: <Copy className="h-3.5 w-3.5 text-sky-600" />,
            dividerBefore: hasHistoryTop,
            onClick: () => {
              if (!copyFromEditor(targetEditor)) {
                try {
                  document.execCommand('copy');
                } catch {
                  // ignore
                }
              }
            },
          },
          {
            id: 'cut',
            label: 'برش',
            icon: <Scissors className="h-3.5 w-3.5 text-amber-600" />,
            onClick: () => {
              const copied = copyFromEditor(targetEditor);
              if (targetEditor && !targetEditor.isDestroyed && !targetEditor.state.selection.empty) {
                breakHistoryCoalesce();
                targetEditor.chain().focus().deleteSelection().run();
              } else if (!copied) {
                try {
                  document.execCommand('cut');
                } catch {
                  // ignore
                }
              }
            },
          },
          {
            id: 'paste',
            label: 'جایگذاری',
            icon: <Clipboard className="h-3.5 w-3.5 text-emerald-600" />,
            onClick: () => {
              const insertInto = (payload: { text?: string; html?: string }) => {
                const content = payload.html || payload.text;
                if (!content) return;
                if (targetEditor && !targetEditor.isDestroyed) {
                  breakHistoryCoalesce();
                  targetEditor.chain().focus().insertContent(content).run();
                } else {
                  const maxZ = page.containers.reduce((m, c) => Math.max(m, c.zIndex), 0);
                  const id = createId();
                  setNewlyCreatedId(id);
                  updatePage(
                    page.id,
                    {
                      containers: [
                        ...page.containers,
                        {
                          id,
                          x: Math.max(16, canvasCtxMenu.canvasX),
                          y: Math.max(20, canvasCtxMenu.canvasY),
                          width: 360,
                          height: 28,
                          zIndex: maxZ + 1,
                          dir: 'rtl',
                          content: {
                            type: 'doc',
                            content: [
                              {
                                type: 'paragraph',
                                content: [{ type: 'text', text: payload.text || content }],
                              },
                            ],
                          },
                        },
                      ],
                    },
                    true,
                  );
                }
              };

              void (async () => {
                try {
                  if (navigator.clipboard?.read) {
                    const clipItems = await navigator.clipboard.read();
                    for (const ci of clipItems) {
                      if (ci.types.includes('text/html')) {
                        const html = await (await ci.getType('text/html')).text();
                        const text = ci.types.includes('text/plain')
                          ? await (await ci.getType('text/plain')).text()
                          : undefined;
                        if (html || text) {
                          insertInto({ html, text });
                          return;
                        }
                      }
                      if (ci.types.includes('text/plain')) {
                        const text = await (await ci.getType('text/plain')).text();
                        if (text) {
                          insertInto({ text });
                          return;
                        }
                      }
                    }
                  }
                  if (navigator.clipboard?.readText) {
                    const txt = await navigator.clipboard.readText();
                    if (txt) {
                      insertInto({ text: txt });
                      return;
                    }
                  }
                } catch {
                  // Clipboard read denied/unavailable -> use internal appClipboardBuffer
                }
                if (appClipboardBuffer) {
                  insertInto(appClipboardBuffer);
                }
              })();
            },
          },
          {
            id: 'select-all',
            label: 'انتخاب همه',
            icon: <PlusSquare className="h-3.5 w-3.5" />,
            onClick: () => targetEditor?.chain().focus().selectAll().run(),
          },
          {
            id: 'add-block',
            label: 'افزودن بلوک متن در اینجا',
            icon: <PlusSquare className="h-3.5 w-3.5 text-violet-600" />,
            dividerBefore: true,
            onClick: () => addContainerAt(canvasCtxMenu.canvasX, canvasCtxMenu.canvasY),
          },
        ];

        if (!targetContainer) {
          items.push({
            id: 'insert-table-here',
            label: 'درج جدول در اینجا',
            icon: <TableIcon className="h-3.5 w-3.5 text-teal-600" />,
            onClick: () => {
              breakHistoryCoalesce();
              addContainerAt(
                canvasCtxMenu.canvasX,
                canvasCtxMenu.canvasY,
                buildInitialTableDoc(3, 3, true),
              );
            },
          });
        }

        if (inTable && targetEditor) {
          items.push(
            {
              id: 'tbl-row-after',
              label: 'افزودن سطر پایین',
              icon: <TableIcon className="h-3.5 w-3.5 text-teal-600" />,
              dividerBefore: true,
              onClick: () => {
                breakHistoryCoalesce();
                targetEditor.chain().focus().addRowAfter().run();
              },
            },
            {
              id: 'tbl-col-after',
              label: 'افزودن ستون بعد',
              icon: <TableIcon className="h-3.5 w-3.5 text-sky-600" />,
              onClick: () => {
                breakHistoryCoalesce();
                targetEditor.chain().focus().addColumnAfter().run();
              },
            },
            {
              id: 'tbl-del-row',
              label: 'حذف سطر فعلی',
              icon: <Trash2 className="h-3.5 w-3.5" />,
              danger: true,
              onClick: () => {
                breakHistoryCoalesce();
                targetEditor.chain().focus().deleteRow().run();
              },
            },
            {
              id: 'tbl-del-col',
              label: 'حذف ستون فعلی',
              icon: <Trash2 className="h-3.5 w-3.5" />,
              danger: true,
              onClick: () => {
                breakHistoryCoalesce();
                targetEditor.chain().focus().deleteColumn().run();
              },
            },
            {
              id: 'tbl-del-all',
              label: 'حذف جدول',
              icon: <Trash2 className="h-3.5 w-3.5" />,
              danger: true,
              onClick: () => {
                breakHistoryCoalesce();
                targetEditor.chain().focus().deleteTable().run();
              },
            },
          );
        }

        if (targetContainer) {
          items.push(
            {
              id: 'toggle-bullet',
              label: 'تبدیل به فهرست موردی',
              icon: <PlusSquare className="h-3.5 w-3.5 text-sky-600" />,
              dividerBefore: true,
              onClick: () => {
                breakHistoryCoalesce();
                targetEditor?.chain().focus().toggleBulletList().run();
              },
            },
            {
              id: 'clear-fmt',
              label: 'پاک‌کردن قالب‌بندی متن',
              icon: <RemoveFormatting className="h-3.5 w-3.5" />,
              onClick: () => {
                breakHistoryCoalesce();
                targetEditor?.chain().focus().unsetAllMarks().clearNodes().run();
              },
            },
            {
              id: 'toggle-dir',
              label: `تغییر جهت بلوک (${targetContainer.dir.toUpperCase()})`,
              icon: <ArrowLeftRight className="h-3.5 w-3.5 text-indigo-600" />,
              onClick: () => cycleDir(targetContainer),
            },
            {
              id: 'del-block',
              label: 'حذف این بلوک',
              icon: <Trash2 className="h-3.5 w-3.5" />,
              danger: true,
              dividerBefore: true,
              onClick: () => removeContainer(targetContainer.id),
            },
          );
        }

        return (
          <ContextMenu
            x={canvasCtxMenu.x}
            y={canvasCtxMenu.y}
            items={items}
            onClose={() => setCanvasCtxMenu(null)}
          />
        );
      })()}
      {previewAttachment &&
        createPortal(
          <FilePreviewModal
            att={previewAttachment}
            onDownload={() => void downloadAttachment(previewAttachment)}
            onClose={() => setPreviewAttachment(null)}
          />,
          document.body,
        )}
    </div>
  );
};
