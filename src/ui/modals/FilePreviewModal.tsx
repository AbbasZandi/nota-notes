import React, { useEffect, useState } from 'react';
import { Download, FileText, X } from 'lucide-react';
import type { AttachmentRef } from '@core/models/types';
import { getPlatform } from '@platform/index';

interface FilePreviewModalProps {
  att: AttachmentRef;
  onDownload: () => void;
  onClose: () => void;
}

const TEXT_EXT_RE = /\.(txt|md|markdown|csv|tsv|json|log|xml|yaml|yml|ini|conf|js|ts|tsx|jsx|css|html|htm|py|rs|sql)$/i;

function isPdfAttachment(att: AttachmentRef): boolean {
  return (
    att.mimeType === 'application/pdf' || att.name.toLowerCase().endsWith('.pdf')
  );
}

function isTextAttachment(att: AttachmentRef): boolean {
  return (
    att.mimeType.startsWith('text/') ||
    att.mimeType === 'application/json' ||
    att.mimeType === 'application/xml' ||
    TEXT_EXT_RE.test(att.name)
  );
}

function isImageAttachment(att: AttachmentRef): boolean {
  return att.mimeType.startsWith('image/') || att.name.toLowerCase().endsWith('.svg');
}

export const FilePreviewModal: React.FC<FilePreviewModalProps> = ({
  att,
  onDownload,
  onClose,
}) => {
  const [loading, setLoading] = useState(true);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isPdf = isPdfAttachment(att);
  const isText = !isPdf && isTextAttachment(att);
  const isImage = !isPdf && !isText && isImageAttachment(att);
  const canPreview = isPdf || isText || isImage;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setLoading(true);
    setErrorMsg(null);
    setPreviewUrl(null);
    setTextContent(null);

    void (async () => {
      try {
        if (!canPreview) {
          setLoading(false);
          return;
        }
        const bytes = await getPlatform().fileSystem.readAsset(att.hash);
        if (!active) return;
        if (!bytes) {
          setErrorMsg('فایل مورد نظر در حافظه محلی یافت نشد.');
          setLoading(false);
          return;
        }
        if (isText) {
          const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
          setTextContent(decoded.slice(0, 200_000));
        } else {
          const copy = new Uint8Array(bytes.byteLength);
          copy.set(bytes);
          const mime = isPdf
            ? 'application/pdf'
            : att.mimeType || 'application/octet-stream';
          const blob = new Blob([copy.buffer], { type: mime });
          objectUrl = URL.createObjectURL(blob);
          setPreviewUrl(objectUrl);
        }
      } catch (err) {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : 'خطا در بارگذاری پیش‌نمایش فایل.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [att.hash, att.mimeType, canPreview, isPdf, isText]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/55 p-3 backdrop-blur-xs sm:p-5"
    >
      <div className="animate-modal-pop flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-elevated shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <FileText className="h-5 w-5 shrink-0 text-sky-600" />
            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold text-ink">{att.name}</h3>
              <div className="text-[11px] text-ink-muted" dir="ltr">
                {att.mimeType || 'file'} • {Math.max(1, Math.round(att.size / 1024))} KB
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onDownload}
              className="flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-medium text-white hover:opacity-90"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">ذخیره / باز کردن</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-muted"
              aria-label="بستن"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-auto bg-surface p-3">
          {loading ? (
            <div className="flex h-56 items-center justify-center text-xs text-ink-muted">
              در حال بارگذاری پیش‌نمایش...
            </div>
          ) : errorMsg ? (
            <div className="flex h-56 items-center justify-center text-center text-xs text-danger">
              {errorMsg}
            </div>
          ) : isPdf && previewUrl ? (
            <iframe
              src={previewUrl}
              title={att.name}
              className="h-[72dvh] w-full rounded-xl border border-border bg-white"
            />
          ) : isImage && previewUrl ? (
            <div className="flex items-center justify-center p-2">
              <img
                src={previewUrl}
                alt={att.name}
                className="max-h-[72dvh] max-w-full rounded-xl object-contain shadow-sm"
              />
            </div>
          ) : isText && textContent !== null ? (
            <pre
              dir="auto"
              className="max-h-[72dvh] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-border bg-elevated p-4 font-mono text-xs leading-relaxed text-ink"
            >
              {textContent || '(فایل خالی است)'}
            </pre>
          ) : (
            <div className="flex h-56 flex-col items-center justify-center gap-3 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500/12 text-sky-600">
                <FileText className="h-6 w-6" />
              </div>
              <div className="text-sm font-semibold text-ink">{att.name}</div>
              <div className="max-w-sm text-xs text-ink-muted">
                پیش‌نمایش مستقیم برای این نوع فایل پشتیبانی نمی‌شود؛ برای مشاهده آن می‌توانید فایل را ذخیره و در برنامه مربوطه باز کنید.
              </div>
              <button
                type="button"
                onClick={onDownload}
                className="mt-1 flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
              >
                <Download className="h-4 w-4" />
                <span>ذخیره و باز کردن فایل</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
