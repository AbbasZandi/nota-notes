export interface BaseSyncEntity {
  id: string;
  createdAt: string; // UTC ISO 8601
  updatedAt: string; // UTC ISO 8601
  revision: number;
  deviceId: string;
  deleted: boolean;
  deletedAt: string | null;
}

export interface Notebook extends BaseSyncEntity {
  title: string;
  color: string;
  order: number;
}

export interface SectionGroup extends BaseSyncEntity {
  notebookId: string;
  title: string;
  order: number;
}

export interface Section extends BaseSyncEntity {
  notebookId: string;
  sectionGroupId: string | null;
  title: string;
  color: string;
  order: number;
}

export type BlockDirection = 'auto' | 'rtl' | 'ltr';

export interface NoteContainer {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  dir: BlockDirection;
  content: Record<string, unknown>; // TipTap JSON document
}

export interface InkStroke {
  id: string;
  tool: 'pen' | 'highlighter';
  color: string;
  size: number;
  opacity: number;
  points: [number, number, number][]; // [x, y, pressure]
}

export interface AttachmentRef {
  id?: string;
  hash: string; // SHA-256 hex
  name: string;
  mimeType: string;
  size: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  zIndex?: number;
}

export interface CanvasImage {
  id: string;
  hash: string;
  name: string;
  mimeType: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  zIndex: number;
}

export interface Page extends BaseSyncEntity {
  sectionId: string;
  parentPageId: string | null;
  title: string;
  order: number;
  tags: string[];
  dueDate: string | null; // UTC ISO date/time
  reminderAt: string | null; // UTC ISO date/time
  reminderFired?: boolean;
  completed: boolean;
  containers: NoteContainer[];
  canvasImages?: CanvasImage[];
  inkStrokes: InkStroke[];
  attachments: AttachmentRef[];
  pageColor?: string | null;
  ruleLines?:
    | 'none'
    | 'ruled-1'
    | 'ruled-2'
    | 'ruled-3'
    | 'ruled-4'
    | 'grid-1'
    | 'grid-2'
    | 'grid-3'
    | 'grid-4';
  conflictOfPageId?: string | null;
  conflictSourceDeviceId?: string | null;
  baseRevision?: number;
  baseDeviceId?: string | null;
}

export interface SyncOutboxItem {
  id: string;
  entityType: 'manifest' | 'page' | 'asset';
  entityId: string;
  operation: 'upsert' | 'delete';
  updatedAt: string;
  attempts: number;
  nextRetryAt: string;
  lastError: string | null;
}

export interface CalendarMeeting {
  id: string;
  title: string;
  startIso: string; // UTC ISO date/time
  durationMinutes: number;
  location: string;
  attendees: string;
  notes: string;
  reminderMinutesBefore: number; // 0, 10, 15, 30, 60
  reminderFired: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LearnedInkSample {
  id: string;
  label: string;
  hog: number[];
  trajectory: number[];
  aspectRatio: number;
  dotsAbove: number;
  dotsBelow: number;
  hasSarkash: boolean;
  strokeCount: number;
  useCount: number;
  createdAt: string;
}

export const SECTION_COLORS = [
  '#7c3aed', // بنفش روشن
  '#7719aa', // بنفش وان‌نوت
  '#4f46e5', // نیلی
  '#2563eb', // آبی سلطنتی
  '#0078d4', // آبی کبالت
  '#0284c7', // آبی آسمانی
  '#0891b2', // فیروزه‌ای
  '#008272', // سبزآبی تیره
  '#059669', // زمردی
  '#107c10', // سبز جنگلی
  '#65a30d', // سبز لیمویی
  '#ca8a04', // طلایی
  '#d97706', // کهربایی
  '#ea580c', // نارنجی
  '#dc2626', // قرمز
  '#be123c', // زرشکی
  '#db2777', // سرخابی
  '#c239b3', // ارغوانی
  '#8e562e', // برنزی / قهوه‌ای
  '#475569', // خاکستری سربی
] as const;

export const DEFAULT_TAGS = [
  'مهم',
  'کار',
  'شخصی',
  'ایده',
  'پیگیری',
  'مطالعه',
] as const;

export function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function nowIso(): string {
  return new Date().toISOString();
}
