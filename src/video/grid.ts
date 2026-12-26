/**
 * A layout guide, as in a design tool: the frame is split into equal columns and rows with a
 * margin around them and a gutter between them. A block is placed by the column and row it
 * starts on and how many it spans, so every template that uses the same guide lines up.
 */
export type Grid = { w: number; h: number; columns: number; rows: number; margin: number; gutter: number };

export type Rect = { x: number; y: number; w: number; h: number };

/** Width of one column and height of one row. */
export const cell = (g: Grid) => ({
  w: (g.w - 2 * g.margin - (g.columns - 1) * g.gutter) / g.columns,
  h: (g.h - 2 * g.margin - (g.rows - 1) * g.gutter) / g.rows,
});

/** The block that starts on column `col` and row `row` (counted from 1) and spans `cols` × `rows`. */
export const area = (g: Grid, col: number, row: number, cols: number, rows: number): Rect => {
  const c = cell(g);
  return {
    x: g.margin + (col - 1) * (c.w + g.gutter),
    y: g.margin + (row - 1) * (c.h + g.gutter),
    w: cols * c.w + (cols - 1) * g.gutter,
    h: rows * c.h + (rows - 1) * g.gutter,
  };
};

/**
 * The guide of the "Play Card" design: 22 columns × 13 rows. The design was made at 1280 × 720
 * with a 40 px margin and a 12 px gutter; the video is 1920 × 1080, so both are × 1.5.
 */
export const PLAY_GRID: Grid = { w: 1920, h: 1080, columns: 22, rows: 13, margin: 60, gutter: 18 };
