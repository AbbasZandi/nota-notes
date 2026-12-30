import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/react';
import { breakHistoryCoalesce } from '@store/useNotebookStore';
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Highlighter,
  Italic,
  Quote,
  RemoveFormatting,
  Strikethrough,
  Underline,
} from 'lucide-react';

interface SelectionMiniToolbarProps {
  editor: Editor | null;
  disabled?: boolean;
}

/**
 * Inspired by Microsoft OneNote (Win11 Fluent Refresh 16.0.17932):
 * A sleek floating formatting bar that appears right above selected text.
 */
export const SelectionMiniToolbar: React.FC<SelectionMiniToolbarProps> = ({
  editor,
  disabled = false,
}) => {
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!editor || disabled) {
      setCoords(null);
      return;
    }

    const updateBar = () => {
      if (editor.isDestroyed || disabled) {
        setCoords(null);
        return;
      }
      const { from, to, empty } = editor.state.selection;
      if (empty || to <= from) {
        setCoords(null);
        return;
      }
      try {
        const start = editor.view.coordsAtPos(from);
        const end = editor.view.coordsAtPos(to);
        const midX = (start.left + end.right) / 2;
        const minTop = Math.min(start.top, end.top);
        const toolbarWidth = 308;
        const left = Math.max(
          12,
          Math.min(midX - toolbarWidth / 2, window.innerWidth - toolbarWidth - 12),
        );
        const top = minTop > 64 ? minTop - 46 : Math.max(start.bottom, end.bottom) + 10;
        setCoords({ top, left });
        setTick((n) => n + 1);
      } catch {
        setCoords(null);
      }
    };

    const hideOnScroll = () => updateBar();
    const hideOnBlur = () => setCoords(null);

    updateBar();
    editor.on('selectionUpdate', updateBar);
    editor.on('transaction', updateBar);
    editor.on('blur', hideOnBlur);
    window.addEventListener('scroll', hideOnScroll, true);
    window.addEventListener('resize', hideOnScroll);
    return () => {
      editor.off('selectionUpdate', updateBar);
      editor.off('transaction', updateBar);
      editor.off('blur', hideOnBlur);
      window.removeEventListener('scroll', hideOnScroll, true);
      window.removeEventListener('resize', hideOnScroll);
    };
  }, [editor, disabled]);

  if (!editor || disabled || !coords) return null;

  const btn = (active: boolean, title: string, onClick: () => void, icon: React.ReactNode) => (
    <button
      type="button"
      title={title}
      aria-label={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        breakHistoryCoalesce();
        onClick();
      }}
      className={`flex h-7 w-7 items-center justify-center rounded-lg transition-all duration-150 active:scale-95 ${
        active
          ? 'bg-accent-soft text-accent ring-1 ring-accent/30'
          : 'text-ink-muted hover:bg-muted hover:text-ink'
      }`}
    >
      {icon}
    </button>
  );

  return createPortal(
    <div
      role="toolbar"
      aria-label="نوار قالب‌بندی سریع متن"
      style={{ top: coords.top, left: coords.left }}
      onMouseDown={(e) => e.preventDefault()}
      className="no-print animate-modal-pop fixed z-[115] flex items-center gap-0.5 rounded-xl border border-border bg-elevated/95 p-1 shadow-xl backdrop-blur-md"
    >
      {btn(
        editor.isActive('bold'),
        'پررنگ (Ctrl+B)',
        () => editor.chain().focus().toggleBold().run(),
        <Bold className="h-3.5 w-3.5" />,
      )}
      {btn(
        editor.isActive('italic'),
        'کج (Ctrl+I)',
        () => editor.chain().focus().toggleItalic().run(),
        <Italic className="h-3.5 w-3.5" />,
      )}
      {btn(
        editor.isActive('underline'),
        'زیرخط (Ctrl+U)',
        () => editor.chain().focus().toggleUnderline().run(),
        <Underline className="h-3.5 w-3.5" />,
      )}
      {btn(
        editor.isActive('strike'),
        'خط‌خورده',
        () => editor.chain().focus().toggleStrike().run(),
        <Strikethrough className="h-3.5 w-3.5" />,
      )}
      {btn(
        editor.isActive('highlight'),
        'هایلایت',
        () =>
          editor.isActive('highlight')
            ? editor.chain().focus().unsetHighlight().run()
            : editor.chain().focus().setHighlight({ color: '#fef08a' }).run(),
        <Highlighter className="h-3.5 w-3.5 text-amber-500" />,
      )}
      <div className="mx-0.5 h-4 w-px bg-border" />
      {btn(
        editor.isActive('heading', { level: 1 }),
        'تیتر ۱',
        () => editor.chain().focus().toggleHeading({ level: 1 }).run(),
        <Heading1 className="h-3.5 w-3.5 text-violet-600" />,
      )}
      {btn(
        editor.isActive('heading', { level: 2 }),
        'تیتر ۲',
        () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
        <Heading2 className="h-3.5 w-3.5 text-violet-600" />,
      )}
      {btn(
        editor.isActive('blockquote'),
        'نقل‌قول',
        () => {
          if (editor.isActive('blockquote')) {
            if (!editor.chain().focus().lift('blockquote').run()) {
              editor.chain().focus().toggleBlockquote().run();
            }
          } else {
            editor.chain().focus().toggleBlockquote().run();
          }
        },
        <Quote className="h-3.5 w-3.5 text-indigo-500" />,
      )}
      {btn(
        editor.isActive('code'),
        'کد خطی',
        () => editor.chain().focus().toggleCode().run(),
        <Code className="h-3.5 w-3.5" />,
      )}
      {btn(
        false,
        'پاک‌کردن قالب‌بندی',
        () => editor.chain().focus().unsetAllMarks().clearNodes().run(),
        <RemoveFormatting className="h-3.5 w-3.5" />,
      )}
    </div>,
    document.body,
  );
};
