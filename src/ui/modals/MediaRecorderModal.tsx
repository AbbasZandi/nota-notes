import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Download,
  Mic,
  Pause,
  Play,
  RefreshCw,
  Square,
  Video,
  X,
} from 'lucide-react';

export type MediaCaptureMode = 'audio' | 'video';

interface MediaRecorderModalProps {
  mode: MediaCaptureMode;
  onSave: (file: { name: string; mimeType: string; bytes: Uint8Array }) => Promise<void> | void;
  onClose: () => void;
}

function pickSupportedMime(mode: MediaCaptureMode): string {
  if (typeof MediaRecorder === 'undefined') return mode === 'audio' ? 'audio/webm' : 'video/webm';
  const candidates =
    mode === 'audio'
      ? ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg']
      : [
          'video/webm;codecs=vp9,opus',
          'video/webm;codecs=vp8,opus',
          'video/webm',
          'video/mp4',
        ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c)) return c;
  }
  return mode === 'audio' ? 'audio/webm' : 'video/webm';
}

function defaultRecordingTitle(mode: MediaCaptureMode): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return mode === 'audio' ? `ضبط-صدا-${hh}-${mm}` : `ضبط-ویدیو-${hh}-${mm}`;
}

export const MediaRecorderModal: React.FC<MediaRecorderModalProps> = ({
  mode,
  onSave,
  onClose,
}) => {
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(20).fill(0.08));
  const [error, setError] = useState<string | null>(null);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState(() => defaultRecordingTitle(mode));
  const [saving, setSaving] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const pausedRef = useRef(false);

  const stopVisualizer = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setLevels(Array(20).fill(0.08));
  };

  const stopStream = () => {
    stopVisualizer();
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
  };

  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    void navigator.mediaDevices
      .enumerateDevices()
      .then((list) => {
        const kind = mode === 'audio' ? 'audioinput' : 'videoinput';
        setDevices(list.filter((d) => d.kind === kind));
      })
      .catch(() => {});
  }, [mode, recording]);

  useEffect(() => {
    return () => {
      stopStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const startVisualizer = (stream: MediaStream) => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.78;
      source.connect(analyser);
      audioCtxRef.current = ctx;
      const bins = new Uint8Array(analyser.frequencyBinCount);

      const draw = () => {
        if (!pausedRef.current) {
          analyser.getByteFrequencyData(bins);
          const next = Array.from({ length: 20 }, (_, i) => {
            const raw = bins[i % bins.length] ?? 0;
            return Math.max(0.08, Math.min(1, raw / 220));
          });
          setLevels(next);
        }
        rafRef.current = requestAnimationFrame(draw);
      };
      rafRef.current = requestAnimationFrame(draw);
    } catch {
      // ignore if AudioContext unavailable
    }
  };

  const startCapture = async (nextFacing: 'user' | 'environment' = facingMode) => {
    setError(null);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    setRecordedBlob(null);
    setPaused(false);
    pausedRef.current = false;
    stopStream();

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('دسترسی به میکروفون یا دوربین در این مرورگر/دستگاه پشتیبانی نمی‌شود.');
      return;
    }

    try {
      const audioConstraint: MediaTrackConstraints | boolean =
        mode === 'audio' && selectedDeviceId
          ? { deviceId: { exact: selectedDeviceId }, echoCancellation: true, noiseSuppression: true }
          : { echoCancellation: true, noiseSuppression: true };

      const constraints: MediaStreamConstraints =
        mode === 'audio'
          ? { audio: audioConstraint, video: false }
          : {
              audio: { echoCancellation: true, noiseSuppression: true },
              video: selectedDeviceId
                ? {
                    deviceId: { exact: selectedDeviceId },
                    width: { ideal: 1280 },
                    height: { ideal: 720 },
                  }
                : { facingMode: nextFacing, width: { ideal: 1280 }, height: { ideal: 720 } },
            };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;

      if (mode === 'video' && liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        void liveVideoRef.current.play().catch(() => {});
      }

      startVisualizer(stream);

      const mimeType = pickSupportedMime(mode);
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const finalType =
          recorder.mimeType || mimeType || (mode === 'audio' ? 'audio/webm' : 'video/webm');
        const blob = new Blob(chunksRef.current, { type: finalType });
        setRecordedBlob(blob);
        setPreviewUrl(URL.createObjectURL(blob));
        setRecording(false);
        setPaused(false);
        pausedRef.current = false;
        stopVisualizer();
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        if (streamRef.current) {
          for (const track of streamRef.current.getTracks()) track.stop();
          streamRef.current = null;
        }
      };

      recorderRef.current = recorder;
      recorder.start(250);
      setRecording(true);
      setSeconds(0);
      timerRef.current = setInterval(() => {
        if (!pausedRef.current) setSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      setError(
        err instanceof Error
          ? `خطا در دسترسی به ${mode === 'audio' ? 'میکروفون' : 'دوربین و میکروفون'}: ${err.message}`
          : 'مجوز دسترسی به میکروفون یا دوربین داده نشد.',
      );
    }
  };

  const togglePause = () => {
    const rec = recorderRef.current;
    if (!rec || !recording) return;
    if (rec.state === 'recording') {
      try {
        rec.pause();
        setPaused(true);
        pausedRef.current = true;
      } catch {
        // ignore unsupported pause
      }
    } else if (rec.state === 'paused') {
      try {
        rec.resume();
        setPaused(false);
        pausedRef.current = false;
      } catch {
        // ignore
      }
    }
  };

  const stopCapture = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const getExt = () => {
    const cleanMime = (
      recordedBlob?.type || (mode === 'audio' ? 'audio/webm' : 'video/webm')
    ).split(';')[0]!;
    return cleanMime.includes('mp4') ? 'mp4' : cleanMime.includes('ogg') ? 'ogg' : 'webm';
  };

  const handleSave = async () => {
    if (!recordedBlob || saving) return;
    setSaving(true);
    try {
      const bytes = new Uint8Array(await recordedBlob.arrayBuffer());
      const cleanMime = (
        recordedBlob.type || (mode === 'audio' ? 'audio/webm' : 'video/webm')
      ).split(';')[0]!;
      const ext = getExt();
      const safeTitle = (fileName.trim() || defaultRecordingTitle(mode)).replace(
        /[\\/:*?"<>|]/g,
        '-',
      );
      const name = safeTitle.endsWith(`.${ext}`) ? safeTitle : `${safeTitle}.${ext}`;
      await onSave({ name, mimeType: cleanMime, bytes });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadCopy = () => {
    if (!previewUrl) return;
    const ext = getExt();
    const safeTitle = (fileName.trim() || defaultRecordingTitle(mode)).replace(
      /[\\/:*?"<>|]/g,
      '-',
    );
    const a = document.createElement('a');
    a.href = previewUrl;
    a.download = safeTitle.endsWith(`.${ext}`) ? safeTitle : `${safeTitle}.${ext}`;
    a.click();
  };

  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  const sizeKb = recordedBlob ? Math.max(1, Math.round(recordedBlob.size / 1024)) : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !recording) onClose();
      }}
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
    >
      <div className="animate-modal-pop w-full max-w-md rounded-2xl border border-border bg-elevated p-4 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-ink">
            {mode === 'audio' ? (
              <Mic className="h-4 w-4 text-rose-600" />
            ) : (
              <Video className="h-4 w-4 text-sky-600" />
            )}
            <span>{mode === 'audio' ? 'ضبط صدا' : 'ضبط ویدیو'}</span>
            {recording && (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  paused ? 'bg-amber-500/15 text-amber-600' : 'bg-rose-500/15 text-rose-600'
                }`}
              >
                {paused ? 'مکث' : 'در حال ضبط'}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              stopStream();
              onClose();
            }}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-muted"
            aria-label="بستن"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600">
            {error}
          </div>
        )}

        {/* Device selector (when multiple mics/cameras exist) */}
        {!recording && !previewUrl && devices.length > 1 && (
          <div className="mb-3">
            <select
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              className="w-full rounded-xl border border-border bg-surface px-2.5 py-2 text-xs text-ink outline-none focus:border-accent"
            >
              <option value="">
                {mode === 'audio' ? 'میکروفون پیش‌فرض' : 'دوربین پیش‌فرض'}
              </option>
              {devices.map((d, idx) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `${mode === 'audio' ? 'میکروفون' : 'دوربین'} ${idx + 1}`}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Video preview / live camera */}
        {mode === 'video' && (
          <div className="relative mb-3 aspect-video w-full overflow-hidden rounded-xl border border-border bg-black">
            {previewUrl ? (
              <video
                src={previewUrl}
                controls
                playsInline
                className="h-full w-full object-contain"
              />
            ) : (
              <video
                ref={liveVideoRef}
                muted
                playsInline
                autoPlay
                className="h-full w-full object-cover"
              />
            )}
            {recording && (
              <div className="pointer-events-none absolute top-2.5 start-2.5 flex items-center gap-1.5 rounded-full bg-black/65 px-2.5 py-1 font-mono text-[11px] font-semibold text-white">
                <span
                  className={`h-2 w-2 rounded-full ${
                    paused ? 'bg-amber-400' : 'animate-pulse bg-rose-500'
                  }`}
                />
                <span dir="ltr">
                  {mm}:{ss}
                </span>
              </div>
            )}
            {!recording && !previewUrl && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-white/75">
                <Camera className="h-8 w-8 opacity-75" />
                <span>آماده ضبط ویدیو با کیفیت HD</span>
              </div>
            )}
          </div>
        )}

        {/* Audio Live Waveform Visualizer */}
        {mode === 'audio' && (
          <div className="mb-3 flex flex-col items-center justify-center gap-3 rounded-xl border border-border bg-surface p-4">
            <div className="flex h-16 w-full items-center justify-center gap-1">
              {levels.map((lv, i) => (
                <div
                  key={i}
                  style={{ height: `${Math.round(lv * 56)}px` }}
                  className={`w-1.5 rounded-full transition-all duration-75 ${
                    recording
                      ? paused
                        ? 'bg-amber-400/70'
                        : 'bg-rose-500'
                      : 'bg-accent/35'
                  }`}
                />
              ))}
            </div>
            <div className="font-mono text-lg font-bold text-ink" dir="ltr">
              {mm}:{ss}
            </div>
            {previewUrl && <audio src={previewUrl} controls className="w-full" />}
          </div>
        )}

        {/* File name & size when recorded */}
        {previewUrl && (
          <div className="mb-3 space-y-1.5">
            <label className="block text-[11px] font-medium text-ink-muted">
              نام فایل ({sizeKb} KB)
            </label>
            <input
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              placeholder="نام فایل ضبط‌شده..."
              className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-ink outline-none focus:border-accent"
            />
          </div>
        )}

        {/* Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {mode === 'video' && !recording && !previewUrl && !selectedDeviceId && (
            <button
              type="button"
              onClick={() => setFacingMode((f) => (f === 'user' ? 'environment' : 'user'))}
              className="flex h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs text-ink hover:bg-muted"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{facingMode === 'user' ? 'دوربین جلو' : 'دوربین عقب'}</span>
            </button>
          )}

          {previewUrl && (
            <button
              type="button"
              onClick={handleDownloadCopy}
              className="flex h-9 items-center gap-1 rounded-xl border border-border bg-surface px-2.5 text-xs text-ink hover:bg-muted"
              title="دانلود یک نسخه"
            >
              <Download className="h-3.5 w-3.5 text-sky-600" />
              <span>دانلود</span>
            </button>
          )}

          <div className="ms-auto flex items-center gap-2">
            {recording ? (
              <>
                <button
                  type="button"
                  onClick={togglePause}
                  className="flex h-10 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-medium text-ink hover:bg-muted"
                >
                  {paused ? (
                    <Play className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Pause className="h-3.5 w-3.5 text-amber-600" />
                  )}
                  <span>{paused ? 'ادامه' : 'مکث'}</span>
                </button>
                <button
                  type="button"
                  onClick={stopCapture}
                  className="flex h-10 items-center gap-1.5 rounded-xl bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>توقف</span>
                </button>
              </>
            ) : previewUrl ? (
              <>
                <button
                  type="button"
                  onClick={() => void startCapture()}
                  className="flex h-10 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs text-ink hover:bg-muted"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>ضبط مجدد</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="flex h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Check className="h-4 w-4" />
                  <span>{saving ? 'در حال ذخیره...' : 'ذخیره در صفحه'}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void startCapture()}
                className="flex h-10 items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-white hover:opacity-90"
              >
                {mode === 'audio' ? <Mic className="h-4 w-4" /> : <Video className="h-4 w-4" />}
                <span>شروع ضبط</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
