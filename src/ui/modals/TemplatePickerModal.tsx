import React, { useEffect } from 'react';
import { FileText, ListChecks, Users, X } from 'lucide-react';
import { PAGE_TEMPLATES, type PageTemplate } from '@core/templates/pageTemplates';

interface TemplatePickerModalProps {
  onSelect: (template: PageTemplate) => void;
  onClose: () => void;
}

export const TemplatePickerModal: React.FC<TemplatePickerModalProps> = ({
  onSelect,
  onClose,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const iconFor = (id: string) => {
    if (id === 'todo') return <ListChecks className="h-5 w-5 text-accent" />;
    if (id === 'meeting') return <Users className="h-5 w-5 text-accent" />;
    return <FileText className="h-5 w-5 text-accent" />;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
    >
      <div className="animate-modal-pop max-h-[88vh] w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-elevated p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-bold text-ink">انتخاب الگوی صفحه</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2.5">
          {PAGE_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => {
                onSelect(tpl);
                onClose();
              }}
              className="flex w-full items-start gap-3 rounded-xl border border-border bg-surface p-3.5 text-start transition-colors hover:border-accent hover:bg-accent-soft/40"
            >
              <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft">
                {iconFor(tpl.id)}
              </div>
              <div>
                <div className="text-sm font-semibold text-ink">{tpl.name}</div>
                <div className="mt-0.5 text-xs text-ink-muted">{tpl.description}</div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
