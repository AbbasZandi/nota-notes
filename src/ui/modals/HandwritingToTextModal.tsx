import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getStroke } from 'perfect-freehand';
import {
  Brain,
  Check,
  Copy,
  Eraser,
  FileText,
  Replace,
  Sparkles,
  Trash2,
  Undo2,
  Wand2,
  X,
} from 'lucide-react';
import { createId, type InkStroke } from '@core/models/types';
import {
  computeStrokeBBox,
  mergeBBoxes,
  recognizeHandwritingPage,
} from '@core/ink/handwritingRecognizer';
import { useHandwritingStore } from '@store/useHandwritingStore';

interface HandwritingToTextModalProps {
  strokes: InkStroke[];
  initialTab?: 'convert' | 'train';
  onInsertText: (text: string, replaceInk: boolean) => void;
  onClose: () => void;
}

const TRAINING_PRESETS: { title: string; items: string[] }[] = [
  {
    title: 'واژه‌های پرکاربرد',
    items: ['سلام', 'جلسه', 'پروژه', 'یادداشت', 'مهم', 'امروز', 'فردا', 'برنامه', 'خرید', 'کار'],
  },
  {
    title: 'حروف فارسی',
    items: [
      'ا', 'آ', 'ب', 'پ', 'ت', 'ج', 'چ', 'ح', 'خ', 'د', 'ر', 'ز',
      'س', 'ش', 'ص', 'ط', 'ع', 'ف', 'ق', 'ک', 'گ', 'ل', 'م', 'ن', 'و', 'ه', 'ی',
    ],
  },
  {
    title: 'ارقام فارسی',
    items: ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'],
  },
];

function strokeToSvgPath(pts: [number, number, number][], size: number): string {
  const effective =
    pts.length === 1
      ? [pts[0]!, [pts[0]![0] + 0.2, pts[0]![1] + 0.2, pts[0]![2]] as [number, number, number]]
      : pts;
  const poly = getStroke(effective, {
    size,
    thinning: 0.5,
    smoothing: 0.5,
    streamline: 0.5,
  });
  if (!poly.length) return '';
  const d = poly.reduce<string[]>(
    (acc, [x0, y0], i, arr) => {
      const next = arr[(i + 1) % arr.length];
      if (!next) return acc;
      acc.push(
        x0!.toFixed(1),
        y0!.toFixed(1),
        ((x0! + next[0]!) / 2).toFixed(1),
        ((y0! + next[1]!) / 2).toFixed(1),
      );
      return acc;
    },
    ['M', poly[0]![0]!.toFixed(1), poly[0]![1]!.toFixed(1), 'Q'],
  );
  d.push('Z');
  return d.join(' ');
}

export const HandwritingToTextModal: React.FC<HandwritingToTextModalProps> = ({
  strokes,
  initialTab,
  onInsertText,
  onClose,
}) => {
  const { samples, loadSamples, learnSample, learnBatch, deleteSample } = useHandwritingStore();
  const penStrokes = useMemo(
    () => strokes.filter((s) => s.tool !== 'highlighter' && s.points.length > 0),
    [strokes],
  );

  const [tab, setTab] = useState<'convert' | 'train'>(
    initialTab ?? (penStrokes.length > 0 ? 'convert' : 'train'),
  );
  const [autoLearnEdits, setAutoLearnEdits] = useState(true);
  const [copied, setCopied] = useState(false);

  // Per-word user overrides in Convert tab
  const [wordOverrides, setWordOverrides] = useState<Record<string, string>>({});
  const [activeWordId, setActiveWordId] = useState<string | null>(null);
  const [manualFullText, setManualFullText] = useState<string | null>(null);

  // Training pad state in Train tab
  const [trainLabel, setTrainLabel] = useState('سلام');
  const [padStrokes, setPadStrokes] = useState<InkStroke[]>([]);
  const [padDraft, setPadDraft] = useState<[number, number, number][] | null>(null);
  const padDraftRef = useRef<[number, number, number][] | null>(null);
  const [trainToast, setTrainToast] = useState<string | null>(null);
  const padSvgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    void loadSamples();
  }, [loadSamples]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const recognition = useMemo(
    () => recognizeHandwritingPage(penStrokes, samples),
    [penStrokes, samples],
  );

  const flatWords = useMemo(
    () => recognition.lines.flatMap((l) => l.words),
    [recognition.lines],
  );

  useEffect(() => {
    setWordOverrides({});
    setManualFullText(null);
    setActiveWordId(null);
  }, [recognition]);

  const computedText = useMemo(() => {
    return recognition.lines
      .map((line) => line.words.map((w) => wordOverrides[w.id] ?? w.text).join(' '))
      .join('\n');
  }, [recognition.lines, wordOverrides]);

  const finalOutputText = manualFullText ?? computedText;

  const previewViewBox = useMemo(() => {
    if (penStrokes.length === 0) return '0 0 400 140';
    const box = mergeBBoxes(penStrokes.map(computeStrokeBBox));
    const pad = 20;
    return `${Math.floor(box.minX - pad)} ${Math.floor(box.minY - pad)} ${Math.max(
      120,
      Math.ceil(box.width + pad * 2),
    )} ${Math.max(70, Math.ceil(box.height + pad * 2))}`;
  }, [penStrokes]);

  const persistCorrectionsIfEnabled = async () => {
    if (!autoLearnEdits || flatWords.length === 0) return;
    const toLearn: Array<{ label: string; strokes: InkStroke[] }> = [];

    // 1. Explicit chip overrides
    for (const w of flatWords) {
      const override = wordOverrides[w.id]?.trim();
      if (override && override !== w.text) {
        toLearn.push({ label: override, strokes: w.strokes });
      }
    }

    // 2. If user edited textarea directly and token count matches detected words 1:1
    if (toLearn.length === 0 && manualFullText !== null) {
      const tokens = manualFullText
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      if (tokens.length === flatWords.length) {
        for (let i = 0; i < flatWords.length; i++) {
          const w = flatWords[i]!;
          const tok = tokens[i]!;
          if (tok && (tok !== w.text || !w.matchedLearned)) {
            toLearn.push({ label: tok, strokes: w.strokes });
          }
        }
      } else if (flatWords.length === 1 && manualFullText.trim()) {
        toLearn.push({ label: manualFullText.trim(), strokes: flatWords[0]!.strokes });
      }
    }

    if (toLearn.length > 0) {
      await learnBatch(toLearn);
    }
  };

  const handleFinishInsert = async (replaceInk: boolean) => {
    const clean = finalOutputText.trim();
    if (!clean) return;
    await persistCorrectionsIfEnabled();
    onInsertText(clean, replaceInk);
    onClose();
  };

  // Training Pad Pointer Handlers
  const getPadPoint = (e: React.PointerEvent): [number, number, number] => {
    const svg = padSvgRef.current!;
    const rect = svg.getBoundingClientRect();
    return [
      e.clientX - rect.left,
      e.clientY - rect.top,
      e.pressure > 0 ? e.pressure : 0.5,
    ];
  };

  const handleSaveTrainedSample = async () => {
    const clean = trainLabel.trim();
    if (!clean || padStrokes.length === 0) return;
    await learnSample(clean, padStrokes);
    setPadStrokes([]);
    setTrainToast(`دست‌خط شما برای «${clean}» در حافظه آفلاین ذخیره شد!`);
    setTimeout(() => setTrainToast(null), 3200);
  };

  const activeWord = activeWordId ? flatWords.find((w) => w.id === activeWordId) ?? null : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !padDraftRef.current) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
    >
      <div className="animate-modal-pop flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-elevated shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <Wand2 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-ink">
                تبدیل دست‌خط فارسی به متن (موتور آفلاین و قابل یادگیری)
              </h2>
              <p className="text-[11px] text-ink-muted">
                ۱۰۰٪ محلی بدون نیاز به اینترنت • حافظه شخصی شما: {samples.length} نمونه
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="flex gap-1 border-b border-border bg-surface px-5 pt-2">
          <button
            type="button"
            onClick={() => setTab('convert')}
            className={`flex items-center gap-1.5 rounded-t-lg px-3.5 py-2 text-xs font-medium transition-colors ${
              tab === 'convert'
                ? 'border border-b-0 border-border bg-elevated font-bold text-accent'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>تشخیص و تبدیل دست‌خط صفحه</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('train')}
            className={`flex items-center gap-1.5 rounded-t-lg px-3.5 py-2 text-xs font-medium transition-colors ${
              tab === 'train'
                ? 'border border-b-0 border-border bg-elevated font-bold text-accent'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Brain className="h-3.5 w-3.5" />
            <span>آموزش دست‌خط من ({samples.length})</span>
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5 text-xs">
          {tab === 'convert' ? (
            penStrokes.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-surface p-8 text-center">
                <Wand2 className="h-8 w-8 text-accent/70" />
                <div className="font-semibold text-ink">هنوز دست‌خطی روی این صفحه نوشته نشده است</div>
                <p className="max-w-md text-[11px] leading-relaxed text-ink-muted">
                  ابتدا در تب «رسم» با قلم بنویسید تا به متن تبدیل شود، یا همین حالا در تب «آموزش
                  دست‌خط من» چند نمونه از دست‌خط خودتان را به موتور محلی یاد بدهید.
                </p>
                <button
                  type="button"
                  onClick={() => setTab('train')}
                  className="rounded-xl bg-accent px-4 py-2 text-xs font-medium text-white hover:opacity-90"
                >
                  رفتن به آموزش دست‌خط من
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Segmented Ink Preview */}
                <div className="rounded-xl border border-border bg-surface p-3">
                  <div className="mb-2 flex items-center justify-between text-[11px] text-ink-muted">
                    <span>پیش‌نمایش بخش‌بندی خطوط و واژه‌ها ({flatWords.length} بخش تشخیص‌داده‌شده)</span>
                    <span>
                      دقت تخمینی: {Math.round(recognition.averageConfidence * 100)}٪
                    </span>
                  </div>
                  <div className="flex max-h-40 items-center justify-center overflow-hidden rounded-lg border border-border/70 bg-elevated p-2">
                    <svg viewBox={previewViewBox} className="h-32 w-full">
                      {flatWords.map((w, idx) => (
                        <g key={w.id}>
                          <rect
                            x={w.bbox.minX - 4}
                            y={w.bbox.minY - 4}
                            width={Math.max(12, w.bbox.width + 8)}
                            height={Math.max(12, w.bbox.height + 8)}
                            rx={6}
                            fill={
                              activeWordId === w.id
                                ? 'rgba(109, 40, 217, 0.14)'
                                : w.matchedLearned
                                  ? 'rgba(16, 185, 129, 0.08)'
                                  : 'rgba(109, 40, 217, 0.05)'
                            }
                            stroke={
                              activeWordId === w.id
                                ? '#6d28d9'
                                : w.matchedLearned
                                  ? '#10b981'
                                  : '#94a3b8'
                            }
                            strokeDasharray={activeWordId === w.id ? undefined : '4 3'}
                            strokeWidth={1.5}
                          />
                          <text
                            x={w.bbox.maxX + 2}
                            y={Math.max(12, w.bbox.minY - 6)}
                            fontSize={11}
                            fill="#6d28d9"
                          >
                            {idx + 1}
                          </text>
                        </g>
                      ))}
                      {penStrokes.map((s) => (
                        <path
                          key={s.id}
                          d={strokeToSvgPath(s.points, s.size)}
                          fill="currentColor"
                          className="text-ink"
                        />
                      ))}
                    </svg>
                  </div>
                </div>

                {/* Interactive Word Chips & Candidates */}
                {flatWords.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold text-ink-muted">
                      واژه‌های تشخیص‌داده‌شده (روی هر واژه کلیک کنید تا پیشنهادها یا اصلاح آن را ثبت کنید):
                    </div>
                    <div className="flex flex-wrap gap-1.5" dir="rtl">
                      {flatWords.map((w, idx) => {
                        const display = wordOverrides[w.id] ?? w.text;
                        const isOverridden =
                          wordOverrides[w.id] !== undefined && wordOverrides[w.id] !== w.text;
                        return (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() =>
                              setActiveWordId((prev) => (prev === w.id ? null : w.id))
                            }
                            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-all ${
                              activeWordId === w.id
                                ? 'border-accent bg-accent-soft font-semibold text-accent'
                                : isOverridden
                                  ? 'border-amber-400/70 bg-amber-500/10 text-ink'
                                  : w.matchedLearned
                                    ? 'border-emerald-500/40 bg-emerald-500/10 text-ink'
                                    : 'border-border bg-surface text-ink hover:bg-muted'
                            }`}
                          >
                            <span className="text-[10px] text-ink-muted">{idx + 1}.</span>
                            <span>{display}</span>
                            {w.matchedLearned && !isOverridden && (
                              <Sparkles
                                className="h-3 w-3 text-emerald-600"
                                aria-label="تشخیص از حافظه شخصی"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {activeWord && (
                      <div className="animate-fade-slide flex flex-wrap items-center gap-2 rounded-xl border border-accent/35 bg-accent-soft/35 p-2.5">
                        <span className="text-[11px] font-medium text-ink">پیشنهادها:</span>
                        {activeWord.candidates.map((cand) => (
                          <button
                            key={cand}
                            type="button"
                            onClick={() => {
                              setManualFullText(null);
                              setWordOverrides((prev) => ({ ...prev, [activeWord.id]: cand }));
                            }}
                            className="rounded-md border border-border bg-elevated px-2 py-0.5 text-xs hover:border-accent"
                          >
                            {cand}
                          </button>
                        ))}
                        <input
                          dir="rtl"
                          value={wordOverrides[activeWord.id] ?? activeWord.text}
                          onChange={(e) => {
                            const val = e.target.value;
                            setManualFullText(null);
                            setWordOverrides((prev) => ({ ...prev, [activeWord.id]: val }));
                          }}
                          placeholder="اصلاح این واژه..."
                          className="min-w-[130px] flex-1 rounded-lg border border-accent bg-elevated px-2.5 py-1 text-xs text-ink outline-none"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Editable Full Text Output */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold text-ink">متن نهایی قابل ویرایش:</label>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(finalOutputText);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1800);
                      }}
                      className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-accent hover:bg-accent-soft"
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copied ? 'کپی شد' : 'کپی متن'}</span>
                    </button>
                  </div>
                  <textarea
                    dir="rtl"
                    rows={3}
                    value={finalOutputText}
                    onChange={(e) => setManualFullText(e.target.value)}
                    className="w-full rounded-xl border border-border bg-surface p-3 text-sm leading-relaxed text-ink outline-none focus:border-accent"
                    placeholder="متن تبدیل‌شده..."
                  />
                </div>

                {/* Auto-Learn Checkbox */}
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={autoLearnEdits}
                    onChange={(e) => setAutoLearnEdits(e.target.checked)}
                    className="h-4 w-4 accent-accent"
                  />
                  <span className="text-[11px] text-ink">
                    <strong>یادگیری خودکار دست‌خط من:</strong> در صورت اصلاح هر واژه، شکل دست‌خط شما
                    برای آن واژه در حافظه آفلاین ذخیره شود تا دفعات بعد فوراً تشخیص داده شود.
                  </span>
                </label>

                {/* Action Buttons */}
                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={!finalOutputText.trim()}
                    onClick={() => void handleFinishInsert(false)}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-accent px-4 font-medium text-white shadow-xs transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    <FileText className="h-4 w-4" />
                    <span>درج در بلوک متن (حفظ دست‌خط)</span>
                  </button>
                  <button
                    type="button"
                    disabled={!finalOutputText.trim()}
                    onClick={() => void handleFinishInsert(true)}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-accent/40 bg-accent-soft px-4 font-medium text-accent transition-colors hover:bg-accent-soft/80 disabled:opacity-40"
                  >
                    <Replace className="h-4 w-4" />
                    <span>جایگزینی دست‌خط با متن</span>
                  </button>
                </div>
              </div>
            )
          ) : (
            /* Tab 2: Personal Handwriting Trainer */
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-surface p-3">
                <div className="mb-2 font-semibold text-ink">
                  ۱. واژه، حرف یا عدد مورد نظر برای آموزش را انتخاب یا تایپ کنید:
                </div>
                <div className="mb-2.5 flex items-center gap-2">
                  <input
                    dir="rtl"
                    value={trainLabel}
                    onChange={(e) => setTrainLabel(e.target.value)}
                    placeholder="مثلاً: سلام، پروژه، ک، ۵..."
                    className="w-48 rounded-lg border border-accent bg-elevated px-3 py-1.5 text-sm font-bold text-ink outline-none"
                  />
                  <span className="text-[11px] text-ink-muted">
                    سپس با دست‌خط خودتان در کادر زیر بنویسید و «ثبت در حافظه» را بزنید.
                  </span>
                </div>

                <div className="space-y-2">
                  {TRAINING_PRESETS.map((grp) => (
                    <div key={grp.title} className="flex flex-wrap items-center gap-1">
                      <span className="me-1 text-[11px] font-medium text-ink-muted">
                        {grp.title}:
                      </span>
                      {grp.items.map((item) => (
                        <button
                          key={item}
                          type="button"
                          onClick={() => {
                            setTrainLabel(item);
                            setPadStrokes([]);
                          }}
                          className={`rounded-md px-2 py-0.5 text-xs transition-colors ${
                            trainLabel === item
                              ? 'bg-accent font-bold text-white'
                              : 'border border-border bg-elevated text-ink hover:bg-muted'
                          }`}
                        >
                          {item}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </div>

              {/* Interactive Mini Stylus/Mouse Pad */}
              <div className="rounded-xl border border-border bg-surface p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold text-ink">
                    ۲. «{trainLabel || '...'}» را با قلم یا ماوس اینجا بنویسید:
                  </span>
                  <div className="flex items-center gap-1">
                    {padStrokes.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => setPadStrokes((prev) => prev.slice(0, -1))}
                          className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-ink-muted hover:bg-muted hover:text-ink"
                        >
                          <Undo2 className="h-3.5 w-3.5 rtl:scale-x-[-1]" />
                          <span>واگرد</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPadStrokes([])}
                          className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-rose-600 hover:bg-rose-500/10"
                        >
                          <Eraser className="h-3.5 w-3.5" />
                          <span>پاک‌کردن کادر</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="relative h-44 w-full overflow-hidden rounded-xl border-2 border-dashed border-accent/35 bg-elevated">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-6 bottom-11 border-b border-sky-500/25"
                  />
                  {padStrokes.length === 0 && !padDraft && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-2xl font-bold text-ink-muted/15">
                      {trainLabel}
                    </div>
                  )}
                  <svg
                    ref={padSvgRef}
                    aria-label="کادر آموزش دست‌خط"
                    onMouseDown={(e) => e.stopPropagation()}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                      const first = [getPadPoint(e)];
                      padDraftRef.current = first;
                      setPadDraft(first);
                    }}
                    onPointerMove={(e) => {
                      if (!padDraftRef.current) return;
                      if (e.pointerType === 'mouse' && e.buttons === 0) return;
                      const next = [...padDraftRef.current, getPadPoint(e)];
                      padDraftRef.current = next;
                      setPadDraft(next);
                    }}
                    onPointerUp={() => {
                      const draft = padDraftRef.current;
                      padDraftRef.current = null;
                      if (draft && draft.length >= 1) {
                        const pts: [number, number, number][] =
                          draft.length === 1
                            ? [
                                draft[0]!,
                                [draft[0]![0] + 0.2, draft[0]![1] + 0.2, draft[0]![2]],
                              ]
                            : draft;
                        setPadStrokes((prev) => [
                          ...prev,
                          {
                            id: createId(),
                            tool: 'pen',
                            color: '#171c26',
                            size: 4.5,
                            opacity: 1,
                            points: pts,
                          },
                        ]);
                      }
                      setPadDraft(null);
                    }}
                    onPointerCancel={() => {
                      padDraftRef.current = null;
                      setPadDraft(null);
                    }}
                    className="h-full w-full cursor-crosshair touch-none"
                  >
                    {padStrokes.map((s) => (
                      <path
                        key={s.id}
                        d={strokeToSvgPath(s.points, s.size)}
                        fill="currentColor"
                        className="text-ink"
                      />
                    ))}
                    {padDraft && padDraft.length > 0 && (
                      <path
                        d={strokeToSvgPath(padDraft, 4.5)}
                        fill="var(--accent)"
                      />
                    )}
                  </svg>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2">
                  {trainToast ? (
                    <span className="flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      <Check className="h-3.5 w-3.5" />
                      <span>{trainToast}</span>
                    </span>
                  ) : (
                    <span className="text-[11px] text-ink-muted">
                      نقطه‌ها، سرکش «ک/گ» و دو/سه‌نقطه‌های پیوسته تحریری نیز هوشمندانه ثبت می‌شوند.
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={!trainLabel.trim() || padStrokes.length === 0}
                    onClick={() => void handleSaveTrainedSample()}
                    className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-accent px-4 font-medium text-white shadow-xs transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>ثبت نمونه در حافظه یادگیری</span>
                  </button>
                </div>
              </div>

              {/* Learned Samples Memory List */}
              {samples.length > 0 && (
                <div className="rounded-xl border border-border bg-surface p-3">
                  <div className="mb-2 text-[11px] font-semibold text-ink-muted">
                    نمونه‌های ذخیره‌شده در حافظه شخصی شما ({samples.length}):
                  </div>
                  <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                    {samples.map((s) => (
                      <span
                        key={s.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-elevated px-2.5 py-1 text-xs text-ink"
                      >
                        <strong>{s.label}</strong>
                        <button
                          type="button"
                          onClick={() => void deleteSample(s.id)}
                          className="text-ink-muted hover:text-rose-600"
                          title="حذف این نمونه"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
