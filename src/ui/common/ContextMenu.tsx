import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  danger?: boolean;
  dividerBefore?: boolean;
  onClick: () => void;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

export const ContextMenu: React.FC<ContextMenuProps> = ({ x, y, items, onClose }) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: x, top: y });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const margin = 8;
    let nextLeft = x;
    let nextTop = y;
    if (nextLeft + rect.width > window.innerWidth - margin) {
      nextLeft = Math.max(margin, window.innerWidth - rect.width - margin);
    }
    if (nextLeft < margin) nextLeft = margin;

    if (nextTop + rect.height > window.innerHeight - margin) {
      nextTop = Math.max(margin, window.innerHeight - rect.height - margin);
    }
    if (nextTop < margin) nextTop = margin;

    setPos({ left: nextLeft, top: nextTop });
  }, [x, y, items.length]);

  useEffect(() => {
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const el = menuRef.current;
        if (!el) return;
        const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'));
        if (!buttons.length) return;
        e.preventDefault();
        const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const nextIdx =
          e.key === 'ArrowDown'
            ? (idx + 1) % buttons.length
            : (idx - 1 + buttons.length) % buttons.length;
        buttons[nextIdx]?.focus();
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('touchstart', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('touchstart', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      style={{ left: pos.left, top: pos.top }}
      className="animate-modal-pop fixed z-[130] max-h-[calc(100vh-16px)] min-w-[190px] max-w-[calc(100vw-16px)] overflow-y-auto rounded-xl border border-border bg-elevated/95 p-1.5 shadow-2xl backdrop-blur-md"
    >
      {items.map((item) => (
        <React.Fragment key={item.id}>
          {item.dividerBefore && <div className="my-1 h-px bg-border" />}
          <button
            type="button"
            role="menuitem"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              item.onClick();
              onClose();
            }}
            className={`flex min-h-[38px] w-full items-center gap-2.5 rounded-lg px-2.5 text-start text-xs font-medium transition-colors ${
              item.danger
                ? 'text-rose-600 hover:bg-rose-500/10 focus:bg-rose-500/10'
                : 'text-ink hover:bg-muted focus:bg-muted'
            }`}
          >
            {item.icon}
            <span className="truncate">{item.label}</span>
          </button>
        </React.Fragment>
      ))}
    </div>,
    document.body,
  );
};
