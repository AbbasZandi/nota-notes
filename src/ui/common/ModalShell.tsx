import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ModalShellProps {
  title: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  maxWidthClass?: string;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Shared accessible modal wrapper optimized for both Windows Desktop and Android Mobile
 * (uses dynamic viewport height `90dvh` so soft keyboards never clip dialog actions).
 */
export const ModalShell: React.FC<ModalShellProps> = ({
  title,
  icon,
  badge,
  maxWidthClass = 'max-w-lg',
  onClose,
  children,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 backdrop-blur-xs sm:p-4"
    >
      <div
        className={`animate-modal-pop max-h-[90dvh] w-full ${maxWidthClass} overflow-y-auto rounded-2xl border border-border bg-elevated p-4 shadow-2xl sm:p-5`}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {icon}
            <h2 className="truncate text-base font-bold text-ink">{title}</h2>
            {badge}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-ink-muted transition-colors hover:bg-muted sm:h-9 sm:w-9"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};
