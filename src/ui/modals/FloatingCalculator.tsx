import React, { useEffect, useRef, useState } from 'react';
import { Calculator, GripHorizontal, History, Trash2, X } from 'lucide-react';
import { formatDigits } from '@core/i18n';
import { useSettingsStore } from '@store/useSettingsStore';

interface CalcHistoryEntry {
  expr: string;
  result: string;
}

interface FloatingCalculatorProps {
  onInsertResult?: (value: string) => void;
  onClose: () => void;
}

const CALC_STORAGE_KEY = 'yadnameh_calc_state_v1';

function roundCalc(n: number): number {
  if (!Number.isFinite(n)) return NaN;
  if (Math.abs(n) < 1e-14) return 0;
  return Number(n.toPrecision(12));
}

function formatOpSymbol(operator: '+' | '-' | '*' | '/'): string {
  switch (operator) {
    case '*':
      return '×';
    case '/':
      return '÷';
    case '-':
      return '−';
    default:
      return '+';
  }
}

function normalizeCalcDigitKey(key: string): string | null {
  if (/^[0-9]$/.test(key)) return key;
  const faIdx = '۰۱۲۳۴۵۶۷۸۹'.indexOf(key);
  if (faIdx !== -1) return String(faIdx);
  const arIdx = '٠١٢٣٤٥٦٧٨٩'.indexOf(key);
  if (arIdx !== -1) return String(arIdx);
  return null;
}

export const FloatingCalculator: React.FC<FloatingCalculatorProps> = ({
  onInsertResult,
  onClose,
}) => {
  const { digitMode } = useSettingsStore();

  const savedState = (() => {
    try {
      const raw = localStorage.getItem(CALC_STORAGE_KEY);
      return raw
        ? (JSON.parse(raw) as {
            display?: string;
            history?: string;
            memory?: number;
            historyList?: CalcHistoryEntry[];
          })
        : {};
    } catch {
      return {};
    }
  })();

  const [display, setDisplay] = useState(savedState.display ?? '0');
  const [prevVal, setPrevVal] = useState<number | null>(null);
  const [op, setOp] = useState<'+' | '-' | '*' | '/' | null>(null);
  const [resetNext, setResetNext] = useState(false);
  const [memory, setMemory] = useState<number>(savedState.memory ?? 0);
  const [history, setHistory] = useState<string>(savedState.history ?? '');
  const [historyList, setHistoryList] = useState<CalcHistoryEntry[]>(savedState.historyList ?? []);
  const [showHistory, setShowHistory] = useState(false);

  const [pos, setPos] = useState(() => ({
    x: typeof window !== 'undefined' ? Math.max(8, Math.min(80, window.innerWidth - 296)) : 80,
    y: 132,
  }));
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null,
  );

  useEffect(() => {
    try {
      localStorage.setItem(
        CALC_STORAGE_KEY,
        JSON.stringify({ display, history, memory, historyList: historyList.slice(0, 25) }),
      );
    } catch {
      // ignore
    }
  }, [display, history, memory, historyList]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!dragRef.current) return;
      setPos({
        x: Math.max(8, Math.min(window.innerWidth - 280, dragRef.current.origX + (e.clientX - dragRef.current.startX))),
        y: Math.max(8, Math.min(window.innerHeight - 360, dragRef.current.origY + (e.clientY - dragRef.current.startY))),
      });
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  const isError = display === 'خطا' || Number.isNaN(Number(display));
  const currentNum = isError ? 0 : Number(display) || 0;

  const clearAll = () => {
    setDisplay('0');
    setPrevVal(null);
    setOp(null);
    setHistory('');
    setResetNext(false);
  };

  const backspace = () => {
    if (isError || resetNext) {
      setDisplay('0');
      setResetNext(false);
      return;
    }
    setDisplay((d) => {
      if (d.length <= 1 || /^-\d$/.test(d)) return '0';
      return d.slice(0, -1);
    });
  };

  const applyPercent = () => {
    if (isError) return;
    const val = roundCalc(currentNum / 100);
    setDisplay(String(val));
    setResetNext(true);
  };

  const inputDigit = (d: string) => {
    if (isError || resetNext) {
      setDisplay(d === '.' ? '0.' : d);
      setResetNext(false);
      return;
    }
    if (d === '.' && display.includes('.')) return;
    if (display.replace(/[-.]/g, '').length >= 14) return;
    setDisplay(display === '0' && d !== '.' ? d : display + d);
  };

  const compute = (a: number, b: number, operator: '+' | '-' | '*' | '/'): number | null => {
    if (operator === '/') {
      if (b === 0) return null;
      return roundCalc(a / b);
    }
    const raw = operator === '+' ? a + b : operator === '-' ? a - b : a * b;
    const rounded = roundCalc(raw);
    return Number.isFinite(rounded) ? rounded : null;
  };

  const pressOp = (nextOp: '+' | '-' | '*' | '/') => {
    if (isError) {
      clearAll();
      return;
    }
    if (op && prevVal !== null && !resetNext) {
      const res = compute(prevVal, currentNum, op);
      if (res === null) {
        setDisplay('خطا');
        setHistory(`${prevVal} ${formatOpSymbol(op)} ${currentNum} =`);
        setPrevVal(null);
        setOp(null);
        setResetNext(true);
        return;
      }
      const formatted = String(res);
      const expr = `${prevVal} ${formatOpSymbol(op)} ${currentNum}`;
      setPrevVal(res);
      setDisplay(formatted);
      setHistory(`${expr} ${formatOpSymbol(nextOp)}`);
      setHistoryList((h) => [{ expr, result: formatted }, ...h.slice(0, 24)]);
    } else {
      setPrevVal(currentNum);
      setHistory(`${currentNum} ${formatOpSymbol(nextOp)}`);
    }
    setOp(nextOp);
    setResetNext(true);
  };

  const pressEquals = () => {
    if (isError || !op || prevVal === null) return;
    const res = compute(prevVal, currentNum, op);
    const expr = `${prevVal} ${formatOpSymbol(op)} ${currentNum}`;
    if (res === null) {
      setDisplay('خطا');
      setHistory(`${expr} =`);
      setPrevVal(null);
      setOp(null);
      setResetNext(true);
      return;
    }
    const formatted = String(res);
    setHistory(`${expr} =`);
    setHistoryList((h) => [{ expr, result: formatted }, ...h.slice(0, 24)]);
    setDisplay(formatted);
    setPrevVal(null);
    setOp(null);
    setResetNext(true);
  };

  const kbHandlersRef = useRef({
    inputDigit,
    pressOp,
    pressEquals,
    backspace,
    clearAll,
    applyPercent,
    onClose,
  });
  kbHandlersRef.current = {
    inputDigit,
    pressOp,
    pressEquals,
    backspace,
    clearAll,
    applyPercent,
    onClose,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      // Do not hijack keys if a full-screen dialog/modal is open above the calculator
      if (document.querySelector('[role="dialog"]')) return;

      const digit = normalizeCalcDigitKey(e.key);
      if (digit !== null) {
        e.preventDefault();
        kbHandlersRef.current.inputDigit(digit);
        return;
      }
      if (e.key === '.' || e.key === '/' && false) {
        // handled below
      }
      if (e.key === '.' || e.key === '٫') {
        e.preventDefault();
        kbHandlersRef.current.inputDigit('.');
      } else if (e.key === '+' || e.key === '-' || e.key === '*' || e.key === '/') {
        e.preventDefault();
        kbHandlersRef.current.pressOp(e.key);
      } else if (e.key === '%') {
        e.preventDefault();
        kbHandlersRef.current.applyPercent();
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        kbHandlersRef.current.pressEquals();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        kbHandlersRef.current.backspace();
      } else if (e.key === 'Delete') {
        e.preventDefault();
        kbHandlersRef.current.clearAll();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        kbHandlersRef.current.onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const btnCls =
    'flex h-10 items-center justify-center rounded-lg bg-surface text-sm font-medium text-ink transition-all duration-100 hover:bg-muted active:scale-95';

  return (
    <div
      style={{ left: pos.x, top: pos.y }}
      className="animate-modal-pop fixed z-40 w-72 max-w-[calc(100vw-16px)] overflow-hidden rounded-2xl border border-border bg-elevated shadow-2xl"
    >
      {/* Draggable Header */}
      <div
        onPointerDown={(e) => {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
          dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: pos.x,
            origY: pos.y,
          };
        }}
        className="flex h-9 touch-none cursor-grab items-center justify-between border-b border-border bg-surface px-3 active:cursor-grabbing"
      >
        <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
          <Calculator className="h-3.5 w-3.5 text-emerald-600" />
          <span>ماشین‌حساب</span>
          {memory !== 0 && (
            <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-accent">
              M: {formatDigits(memory, digitMode)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setShowHistory((v) => !v)}
            className={`flex h-6 w-6 items-center justify-center rounded ${
              showHistory ? 'bg-accent-soft text-accent' : 'text-ink-muted hover:bg-muted'
            }`}
            title="تاریخچه محاسبات"
            aria-label="تاریخچه محاسبات"
          >
            <History className="h-3.5 w-3.5" />
          </button>
          <GripHorizontal className="h-3.5 w-3.5 text-ink-muted" />
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onClose}
            className="flex h-6 w-6 items-center justify-center rounded text-ink-muted hover:bg-muted"
            aria-label="بستن ماشین‌حساب"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Display */}
      <div className="bg-surface/50 px-3 py-2.5 text-left" dir="ltr">
        <div className="h-4 truncate text-[11px] text-ink-muted">
          {formatDigits(history, digitMode)}
        </div>
        <div className={`truncate text-2xl font-bold ${isError ? 'text-rose-600' : 'text-ink'}`}>
          {isError ? display : formatDigits(display, digitMode)}
        </div>
      </div>

      {showHistory ? (
        <div className="flex h-64 flex-col border-t border-border bg-surface/40">
          <div className="flex items-center justify-between border-b border-border px-3 py-1.5 text-[11px]">
            <span className="font-semibold text-ink-muted">آخرین محاسبات</span>
            {historyList.length > 0 && (
              <button
                type="button"
                onClick={() => setHistoryList([])}
                className="flex items-center gap-1 text-rose-500 hover:underline"
              >
                <Trash2 className="h-3 w-3" />
                <span>پاک‌کردن</span>
              </button>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {historyList.length === 0 ? (
              <div className="p-4 text-center text-xs text-ink-muted">تاریخچه‌ای ثبت نشده است.</div>
            ) : (
              <div className="space-y-1">
                {historyList.map((item, idx) => (
                  <button
                    key={`${item.expr}-${idx}`}
                    type="button"
                    onClick={() => {
                      setDisplay(item.result);
                      setHistory(`${item.expr} =`);
                      setResetNext(true);
                      setShowHistory(false);
                    }}
                    className="flex w-full items-center justify-between rounded-lg bg-elevated px-2.5 py-1.5 text-xs hover:bg-muted"
                    dir="ltr"
                  >
                    <span className="text-ink-muted">{formatDigits(item.expr, digitMode)} =</span>
                    <span className="font-bold text-ink">{formatDigits(item.result, digitMode)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Memory Row */}
          <div className="grid grid-cols-4 gap-1 border-y border-border bg-surface/30 px-2 py-1.5 text-[11px]" dir="ltr">
            <button type="button" onClick={() => setMemory(0)} className="rounded py-1 hover:bg-muted" title="پاک‌کردن حافظه">
              MC
            </button>
            <button
              type="button"
              onClick={() => {
                setDisplay(String(memory));
                setResetNext(true);
              }}
              className="rounded py-1 hover:bg-muted"
              title="فراخوانی حافظه"
            >
              MR
            </button>
            <button
              type="button"
              disabled={isError}
              onClick={() => setMemory((m) => roundCalc(m + currentNum))}
              className="rounded py-1 hover:bg-muted disabled:opacity-40"
              title="افزودن به حافظه"
            >
              M+
            </button>
            <button
              type="button"
              disabled={isError}
              onClick={() => setMemory((m) => roundCalc(m - currentNum))}
              className="rounded py-1 hover:bg-muted disabled:opacity-40"
              title="کم‌کردن از حافظه"
            >
              M-
            </button>
          </div>

          {/* Keypad */}
          <div className="grid grid-cols-4 gap-1.5 p-2.5" dir="ltr">
            <button
              type="button"
              onClick={clearAll}
              className={`${btnCls} text-rose-600`}
            >
              C
            </button>
            <button
              type="button"
              onClick={backspace}
              className={btnCls}
            >
              ⌫
            </button>
            <button
              type="button"
              onClick={applyPercent}
              className={btnCls}
            >
              %
            </button>
            <button type="button" onClick={() => pressOp('/')} className={`${btnCls} bg-accent-soft text-accent`}>
              ÷
            </button>

            {['7', '8', '9'].map((d) => (
              <button key={d} type="button" onClick={() => inputDigit(d)} className={btnCls}>
                {formatDigits(d, digitMode)}
              </button>
            ))}
            <button type="button" onClick={() => pressOp('*')} className={`${btnCls} bg-accent-soft text-accent`}>
              ×
            </button>

            {['4', '5', '6'].map((d) => (
              <button key={d} type="button" onClick={() => inputDigit(d)} className={btnCls}>
                {formatDigits(d, digitMode)}
              </button>
            ))}
            <button type="button" onClick={() => pressOp('-')} className={`${btnCls} bg-accent-soft text-accent`}>
              −
            </button>

            {['1', '2', '3'].map((d) => (
              <button key={d} type="button" onClick={() => inputDigit(d)} className={btnCls}>
                {formatDigits(d, digitMode)}
              </button>
            ))}
            <button type="button" onClick={() => pressOp('+')} className={`${btnCls} bg-accent-soft text-accent`}>
              +
            </button>

            <button
              type="button"
              disabled={isError}
              onClick={() =>
                !isError &&
                setDisplay((d) => (d.startsWith('-') ? d.slice(1) : d === '0' ? '0' : `-${d}`))
              }
              className={`${btnCls} disabled:opacity-40`}
            >
              ±
            </button>
            <button type="button" onClick={() => inputDigit('0')} className={btnCls}>
              {formatDigits('0', digitMode)}
            </button>
            <button type="button" onClick={() => inputDigit('.')} className={btnCls}>
              .
            </button>
            <button
              type="button"
              onClick={pressEquals}
              className="flex h-10 items-center justify-center rounded-lg bg-accent text-sm font-bold text-white transition-all hover:opacity-90 active:scale-95"
            >
              =
            </button>
          </div>
        </>
      )}

      {onInsertResult && (
        <div className="border-t border-border p-2">
          <button
            type="button"
            disabled={isError}
            onClick={() => !isError && onInsertResult(formatDigits(display, digitMode))}
            className="w-full rounded-lg bg-muted py-1.5 text-xs font-medium text-ink transition-colors hover:bg-border disabled:opacity-40"
          >
            درج نتیجه در یادداشت
          </button>
        </div>
      )}
    </div>
  );
};
