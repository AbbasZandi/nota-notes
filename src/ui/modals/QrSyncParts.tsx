import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { Camera, ImagePlus, Loader2, X } from 'lucide-react';

interface HostQrCodeProps {
  value: string;
  size?: number;
}

export const HostQrCode: React.FC<HostQrCodeProps> = ({ value, size = 180 }) => {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) {
          setDataUrl(url);
          setError(null);
        }
      })
      .catch(() => {
        if (active) setError('ساخت کد QR ناموفق بود.');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (error) {
    return (
      <div className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-center text-[11px] text-danger">
        {error}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div
        className="flex items-center justify-center rounded-xl border border-slate-200 bg-white p-2 shadow-xs"
        style={{ width: size + 16, height: size + 16 }}
      >
        {dataUrl ? (
          <img
            src={dataUrl}
            alt="کد QR اتصال سریع"
            width={size}
            height={size}
            className="h-full w-full select-none object-contain"
          />
        ) : (
          <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
        )}
      </div>
      <span className="text-[10px] text-ink-muted">
        با دوربین گوشی داخل برنامه اسکن کنید تا فوراً متصل شوید
      </span>
    </div>
  );
};

interface QrScannerModalProps {
  onDecoded: (value: string) => void;
  onClose: () => void;
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement | HTMLCanvasElement) => Promise<Array<{ rawValue?: string }>>;
}

function getBarcodeDetector(): BarcodeDetectorLike | null {
  try {
    const win = window as unknown as {
      BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
    };
    if (win.BarcodeDetector) {
      return new win.BarcodeDetector({ formats: ['qr_code'] });
    }
  } catch {
    // ignore unsupported BarcodeDetector
  }
  return null;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({ onDecoded, onClose }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const decodedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(true);

  const stopCamera = () => {
    const st = streamRef.current;
    if (st) {
      for (const track of st.getTracks()) track.stop();
      streamRef.current = null;
    }
  };

  useEffect(() => {
    let active = true;
    let rafId: number | null = null;
    const detector = getBarcodeDetector();

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('دوربین در این دستگاه در دسترس نیست. می‌توانید تصویر QR را انتخاب کنید.');
        setScanning(false);
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (!active) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch {
        if (active) {
          setCameraError(
            'اجازه دسترسی به دوربین داده نشد یا دوربین پیدا نشد. می‌توانید اسکرین‌شات QR را بارگذاری کنید.',
          );
          setScanning(false);
        }
        return;
      }

      const tick = async () => {
        if (!active || decodedRef.current) return;
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (video && canvas && video.readyState >= 2 && video.videoWidth > 0) {
          try {
            if (detector) {
              const found = await detector.detect(video);
              const val = found[0]?.rawValue?.trim();
              if (val && !decodedRef.current) {
                decodedRef.current = true;
                stopCamera();
                onDecoded(val);
                return;
              }
            }
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              const targetW = Math.min(640, video.videoWidth);
              const scale = targetW / video.videoWidth;
              const targetH = Math.round(video.videoHeight * scale);
              canvas.width = targetW;
              canvas.height = targetH;
              ctx.drawImage(video, 0, 0, targetW, targetH);
              const imgData = ctx.getImageData(0, 0, targetW, targetH);
              const code = jsQR(imgData.data, targetW, targetH, {
                inversionAttempts: 'dontInvert',
              });
              if (code?.data?.trim() && !decodedRef.current) {
                decodedRef.current = true;
                stopCamera();
                onDecoded(code.data.trim());
                return;
              }
            }
          } catch {
            // continue scanning on transient frame errors
          }
        }
        rafId = window.requestAnimationFrame(() => {
          void tick();
        });
      };

      rafId = window.requestAnimationFrame(() => {
        void tick();
      });
    };

    void start();

    return () => {
      active = false;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      stopCamera();
    };
  }, [onDecoded]);

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(bitmap, 0, 0);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(imgData.data, canvas.width, canvas.height, {
        inversionAttempts: 'attemptBoth',
      });
      if (code?.data?.trim()) {
        decodedRef.current = true;
        stopCamera();
        onDecoded(code.data.trim());
      } else {
        setCameraError('کد QR معتبری در این تصویر پیدا نشد.');
      }
    } catch {
      setCameraError('خواندن تصویر ناموفق بود.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          stopCamera();
          onClose();
        }
      }}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
    >
      <div className="animate-modal-pop w-full max-w-sm rounded-2xl border border-border bg-elevated p-4 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-ink">
            <Camera className="h-4 w-4 text-accent" />
            <span>اسکن کد QR اتصال سریع</span>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-muted"
            aria-label="بستن اسکنر"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative overflow-hidden rounded-xl border border-border bg-black">
          <video
            ref={videoRef}
            playsInline
            muted
            className="aspect-square w-full object-cover"
          />
          <canvas ref={canvasRef} className="hidden" />
          {scanning && !cameraError && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-48 w-48 rounded-2xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
            </div>
          )}
        </div>

        {cameraError && (
          <div className="mt-2.5 rounded-lg bg-amber-500/10 p-2 text-[11px] text-amber-700 dark:text-amber-300">
            {cameraError}
          </div>
        )}

        <div className="mt-3 flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handleImageFile(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-medium text-ink hover:bg-muted"
          >
            <ImagePlus className="h-4 w-4 text-accent" />
            <span>انتخاب تصویر QR از گالری</span>
          </button>
        </div>
      </div>
    </div>
  );
};
