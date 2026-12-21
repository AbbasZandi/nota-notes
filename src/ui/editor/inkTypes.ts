export type InkTool = 'select' | 'pen' | 'highlighter' | 'eraser-stroke' | 'eraser-point' | 'lasso';

export const INK_COLORS = [
  '#171c26',
  '#6d28d9',
  '#2563eb',
  '#dc2626',
  '#059669',
  '#d97706',
] as const;

export const INK_SIZES = [2, 4, 8, 14] as const;
