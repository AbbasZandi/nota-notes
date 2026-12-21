import React, { useEffect, useRef } from 'react';
import { Extension } from '@tiptap/core';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import Link from '@tiptap/extension-link';
import Highlight from '@tiptap/extension-highlight';
import TextStyle from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import type { BlockDirection } from '@core/models/types';
import { getPlatform } from '@platform/index';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    fontStyle: {
      setFontFamily: (fontFamily: string) => ReturnType;
      setFontSize: (fontSize: string) => ReturnType;
      setTextAlign: (align: 'right' | 'center' | 'left') => ReturnType;
    };
  }
}

const FontStyleExtension = Extension.create({
  name: 'fontStyle',
  addGlobalAttributes() {
    return [
      {
        types: ['textStyle'],
        attributes: {
          fontFamily: {
            default: null,
            parseHTML: (el) => el.style.fontFamily || null,
            renderHTML: (attrs) =>
              attrs.fontFamily ? { style: `font-family: ${attrs.fontFamily}` } : {},
          },
          fontSize: {
            default: null,
            parseHTML: (el) => el.style.fontSize || null,
            renderHTML: (attrs) =>
              attrs.fontSize ? { style: `font-size: ${attrs.fontSize}` } : {},
          },
        },
      },
      {
        types: ['paragraph', 'heading'],
        attributes: {
          textAlign: {
            default: null,
            parseHTML: (el) => el.style.textAlign || null,
            renderHTML: (attrs) =>
              attrs.textAlign ? { style: `text-align: ${attrs.textAlign}` } : {},
          },
        },
      },
    ];
  },
  addCommands() {
    return {
      setFontFamily:
        (fontFamily) =>
        ({ chain }) =>
          chain().setMark('textStyle', { fontFamily }).run(),
      setFontSize:
        (fontSize) =>
        ({ chain }) =>
          chain().setMark('textStyle', { fontSize }).run(),
      setTextAlign:
        (align) =>
        ({ commands }) => {
          const p = commands.updateAttributes('paragraph', { textAlign: align });
          const h = commands.updateAttributes('heading', { textAlign: align });
          return p || h;
        },
    };
  },
});

const TIPTAP_EXTENSIONS = [
  StarterKit.configure({
    history: false,
    heading: { levels: [1, 2, 3] },
  }),
  Underline,
  TaskList,
  TaskItem.configure({ nested: true }),
  Table.configure({ resizable: true }),
  TableRow,
  TableHeader,
  TableCell,
  Link.configure({ openOnClick: false, autolink: true }),
  Highlight.configure({ multicolor: true }),
  TextStyle,
  FontStyleExtension,
  Color,
];

interface TipTapBlockProps {
  content: Record<string, unknown>;
  dir: BlockDirection;
  autoFocus?: boolean;
  editable?: boolean;
  onChange: (json: Record<string, unknown>) => void;
  onFocusEditor: (editor: Editor) => void;
  onRegisterEditor?: (editor: Editor | null) => void;
  onBlurEmpty?: () => void;
  onToggleDir?: () => void;
}

const TipTapBlockInner: React.FC<TipTapBlockProps> = ({
  content,
  dir,
  autoFocus = false,
  editable = true,
  onChange,
  onFocusEditor,
  onRegisterEditor,
  onBlurEmpty,
  onToggleDir,
}) => {
  const editorRef = useRef<Editor | null>(null);
  const editableRef = useRef(editable);
  editableRef.current = editable;
  const onToggleDirRef = useRef(onToggleDir);
  onToggleDirRef.current = onToggleDir;

  const onFocusEditorRef = useRef(onFocusEditor);
  onFocusEditorRef.current = onFocusEditor;
  const onRegisterEditorRef = useRef(onRegisterEditor);
  onRegisterEditorRef.current = onRegisterEditor;
  const onBlurEmptyRef = useRef(onBlurEmpty);
  onBlurEmptyRef.current = onBlurEmpty;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const lastJsonStrRef = useRef<string>(JSON.stringify(content));

  const editor = useEditor({
    extensions: TIPTAP_EXTENSIONS,
    content,
    editable,
    autofocus: autoFocus ? 'end' : false,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: {
        dir,
        class: 'text-ink focus:outline-none',
      },
      handleDOMEvents: {
        mousedown: () => {
          if (editorRef.current) {
            onFocusEditorRef.current(editorRef.current);
          }
          return false;
        },
        focusin: () => {
          if (editorRef.current) {
            onFocusEditorRef.current(editorRef.current);
          }
          return false;
        },
      },
      handleClick: (_view, _pos, event) => {
        const anchor = (event.target as HTMLElement | null)?.closest?.('a[href]') as
          | HTMLAnchorElement
          | null;
        if (anchor && anchor.href && (!editableRef.current || event.ctrlKey || event.metaKey)) {
          if (/^https?:\/\//i.test(anchor.href) || /^mailto:/i.test(anchor.href)) {
            event.preventDefault();
            void getPlatform().openExternalUrl(anchor.href);
            return true;
          }
        }
        return false;
      },
      handleKeyDown: (_view, event) => {
        if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.code === 'KeyD') {
          event.preventDefault();
          onToggleDirRef.current?.();
          return true;
        }
        return false;
      },
    },
    onCreate: ({ editor: ed }) => {
      editorRef.current = ed;
      onRegisterEditorRef.current?.(ed);
      if (autoFocus) {
        ed.commands.focus('end');
      }
      if (autoFocus || ed.isFocused) {
        onFocusEditorRef.current(ed);
      }
    },
    onDestroy: () => {
      editorRef.current = null;
      onRegisterEditorRef.current?.(null);
    },
    onFocus: ({ editor: ed }) => {
      onFocusEditorRef.current(ed);
    },
    onSelectionUpdate: ({ editor: ed }) => {
      if (!ed.state.selection.empty || ed.isFocused) {
        onFocusEditorRef.current(ed);
      }
    },
    onBlur: ({ editor: ed, event }) => {
      const related = event?.relatedTarget as HTMLElement | null;
      if (
        related &&
        (related.closest('.no-print') ||
          related.closest('[data-ribbon-popover="true"]') ||
          related.closest('[role="toolbar"]') ||
          related.closest('[role="menu"]') ||
          related.closest('[role="dialog"]'))
      ) {
        return;
      }
      const doc = ed.state.doc;
      const isTrulyEmpty =
        doc.childCount === 1 &&
        doc.firstChild?.type.name === 'paragraph' &&
        doc.firstChild.content.size === 0;
      if (isTrulyEmpty) {
        onBlurEmptyRef.current?.();
      }
    },
    onUpdate: ({ editor: ed }) => {
      const json = ed.getJSON() as Record<string, unknown>;
      lastJsonStrRef.current = JSON.stringify(json);
      onChangeRef.current(json);
    },
  });

  useEffect(() => {
    editorRef.current = editor;
    if (editor) {
      editor.setEditable(editable);
      editor.view.dom.setAttribute('dir', dir);
    }
  }, [dir, editable, editor]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const nextStr = JSON.stringify(content);
    if (nextStr !== lastJsonStrRef.current) {
      lastJsonStrRef.current = nextStr;
      editor.commands.setContent(content, false);
    }
  }, [content, editor]);

  return <EditorContent editor={editor} />;
};

export const TipTapBlock = React.memo(TipTapBlockInner);
