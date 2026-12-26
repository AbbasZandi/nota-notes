import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  GripHorizontal,
  GripVertical,
  Pause,
  Pencil,
  Play,
  Trash2,
  Volume2,
} from 'lucide-react';

function formatTimeSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface AudioCardPlayerProps {
  src: string;
  name: string;
  readOnly: boolean;
  showChrome: boolean;
  onDragHandlePointerDown: (e: React.PointerEvent) => void;
  onRename: (nextName: string) => void;
  onDownload: () => void;
  onRemove: () => void;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 2] as const;

export const AudioCardPlayer: React.FC<AudioCardPlayerProps> = ({
  src,
  name,
  readOnly,
  showChrome,
  onDragHandlePointerDown,
  onRename,
  onDownload,
  onRemove,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(name);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
  }, [src]);

  useEffect(() => {
    setDraftName(name);
  }, [name]);

  const commitRename = () => {
    setEditing(false);
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== name) {
      onRename(trimmed);
    } else {
      setDraftName(name);
    }
  };

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => setPlaying(false));
    } else {
      el.pause();
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const el = audioRef.current;
    if (!el) return;
    const next = Number(e.target.value);
    if (Number.isFinite(next)) {
      el.currentTime = next;
      setCurrentTime(next);
    }
  };

  const cycleSpeed = () => {
    const nextIdx = (speedIdx + 1) % SPEED_OPTIONS.length;
    setSpeedIdx(nextIdx);
    if (audioRef.current) {
      audioRef.current.playbackRate = SPEED_OPTIONS[nextIdx]!;
    }
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      className={`flex flex-col gap-1.5 rounded-2xl p-2 transition-all duration-150 ${
        showChrome || editing
          ? 'border border-accent/60 bg-elevated/95 shadow-lg backdrop-blur-xs'
          : 'border border-border/40 bg-surface/75 shadow-2xs hover:bg-surface'
      }`}
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d)) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        className="hidden"
      />

      {/* Action header row — smoothly shown only on hover/tap/drag or while renaming */}
      {(showChrome || editing) && (
        <div className="no-print flex items-center gap-1 border-b border-border/50 pb-1">
          {!readOnly && (
            <button
              type="button"
              onPointerDown={onDragHandlePointerDown}
              className="flex h-6 w-6 shrink-0 touch-none cursor-grab items-center justify-center rounded-md bg-surface text-ink-muted hover:bg-muted hover:text-ink active:cursor-grabbing"
              title="نگه دارید و برای جابه‌جایی بکشید"
              aria-label="جابه‌جایی فایل صوتی"
            >
              <GripVertical className="h-3.5 w-3.5" />
            </button>
          )}
          <Volume2 className="h-3.5 w-3.5 shrink-0 text-accent" />
          {editing ? (
            <div className="flex min-w-0 flex-1 items-center gap-1">
              <input
                autoFocus
                value={draftName}
                onPointerDown={(e) => e.stopPropagation()}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRename();
                  if (e.key === 'Escape') {
                    setDraftName(name);
                    setEditing(false);
                  }
                }}
                className="min-w-0 flex-1 rounded border border-accent bg-surface px-1.5 py-0.5 text-[11px] text-ink outline-none"
              />
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={commitRename}
                className="text-emerald-600"
                title="ذخیره نام"
              >
                <Check className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <span
              onDoubleClick={() => !readOnly && setEditing(true)}
              className="min-w-0 flex-1 truncate text-[11px] font-semibold text-ink"
              title="برای تغییر نام دوبار کلیک کنید یا روی آیکن مداد بزنید"
            >
              {name}
            </span>
          )}
          {!editing && !readOnly && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setEditing(true)}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-muted hover:bg-muted hover:text-sky-600"
              title="تغییر نام فایل صوتی"
              aria-label="تغییر نام فایل صوتی"
            >
              <Pencil className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={cycleSpeed}
            className="shrink-0 rounded-md bg-surface px-1.5 py-0.5 text-[10px] font-bold text-ink-muted hover:bg-muted hover:text-ink"
            title="تغییر سرعت پخش"
          >
            {SPEED_OPTIONS[speedIdx]}×
          </button>
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onDownload}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-sky-600 hover:bg-muted"
            title="ذخیره فایل صوتی"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
          {!readOnly && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onRemove}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-rose-500 hover:bg-muted"
              title="حذف فایل صوتی"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Minimal resting controls row: play/pause + sleek seek bar + time */}
      <div className="flex items-center gap-2 px-0.5">
        <button
          type="button"
          onClick={togglePlay}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-white shadow-xs transition-transform hover:opacity-95 active:scale-95"
          aria-label={playing ? 'توقف' : 'پخش'}
        >
          {playing ? <Pause className="h-4 w-4" /> : <Play className="ms-0.5 h-4 w-4" />}
        </button>

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <input
            type="range"
            min={0}
            max={duration > 0 ? duration : 100}
            step={0.1}
            value={currentTime}
            onChange={handleSeek}
            dir="ltr"
            aria-label="موقعیت پخش صدا"
            style={{
              background: `linear-gradient(to right, var(--accent) ${progressPct}%, var(--bg-muted) ${progressPct}%)`,
            }}
            className="h-1.5 w-full cursor-pointer appearance-none rounded-full accent-accent"
          />
          <div className="flex items-center justify-between gap-2 text-[10px] font-medium text-ink-muted">
            <span className="truncate text-ink-muted/85">{!showChrome ? name : ''}</span>
            <span className="shrink-0" dir="ltr">
              {formatTimeSec(currentTime)} / {formatTimeSec(duration)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

interface VideoCardPlayerProps {
  src: string;
  name: string;
  height: number;
  readOnly: boolean;
  showChrome: boolean;
  onDragHandlePointerDown: (e: React.PointerEvent) => void;
  onRename: (nextName: string) => void;
  onDownload: () => void;
  onRemove: () => void;
}

export const VideoCardPlayer: React.FC<VideoCardPlayerProps> = ({
  src,
  name,
  height,
  readOnly,
  showChrome,
  onDragHandlePointerDown,
  onRename,
  onDownload,
  onRemove,
}) => {
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(name);

  useEffect(() => {
    setDraftName(name);
  }, [name]);

  const commitRename = () => {
    setEditing(false);
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== name) {
      onRename(trimmed);
    } else {
      setDraftName(name);
    }
  };

  return (
    <div
      className={`relative flex flex-col overflow-hidden rounded-2xl transition-all duration-150 ${
        showChrome || editing
          ? 'border border-accent/60 bg-elevated/95 shadow-lg'
          : 'border border-transparent bg-black/5'
      }`}
    >
      {/* Floating top overlay bar — visible only on hover/tap/drag or while renaming */}
      {(showChrome || editing) && (
        <div className="no-print absolute inset-x-0 top-0 z-20 flex h-8 items-center gap-1 bg-black/65 px-2 text-white backdrop-blur-xs">
          {!readOnly && (
            <button
              type="button"
              onPointerDown={onDragHandlePointerDown}
              className="flex h-6 w-7 shrink-0 touch-none cursor-grab items-center justify-center rounded-md text-white/90 hover:bg-white/15 active:cursor-grabbing"
              title="نگه دارید و برای جابه‌جایی ویدیو بکشید"
              aria-label="جابه‌جایی ویدیو"
            >
              <GripHorizontal className="h-4 w-4" />
            </button>
          )}
          {editing ? (
            <div className="flex min-w-0 flex-1 items-center gap-1">
              <input
                autoFocus
                value={draftName}
                onPointerDown={(e) => e.stopPropagation()}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRename();
                  if (e.key === 'Escape') {
                    setDraftName(name);
                    setEditing(false);
                  }
                }}
                className="min-w-0 flex-1 rounded bg-white/90 px-1.5 py-0.5 text-[11px] text-slate-900 outline-none"
              />
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={commitRename}
                className="text-emerald-300"
                title="ذخیره نام"
              >
                <Check className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <span
              onDoubleClick={() => !readOnly && setEditing(true)}
              className="min-w-0 flex-1 truncate text-[11px] font-semibold"
              title="برای تغییر نام دوبار کلیک کنید"
            >
              {name}
            </span>
          )}
          {!editing && !readOnly && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setEditing(true)}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-white/90 hover:bg-white/15"
              title="تغییر نام ویدیو"
              aria-label="تغییر نام ویدیو"
            >
              <Pencil className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onDownload}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-sky-300 hover:bg-white/15"
            title="ذخیره ویدیو"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
          {!readOnly && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onRemove}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-rose-300 hover:bg-white/15"
              title="حذف ویدیو"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
      <video
        src={src}
        controls
        playsInline
        preload="metadata"
        style={{ height: Math.max(140, height - 10) }}
        className="w-full rounded-2xl bg-black object-contain"
      />
    </div>
  );
};
