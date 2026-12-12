import type { Grid } from './rulers';
import { toWorld, type View } from './viewport';

/**
 * Two borders marking an interval, as world positions. A border stays where it was put, whatever happens to the
 * rulers afterwards (a changed ratio or shift, a deleted ruler); moving it in border mode puts it on a mark of the
 * ruler selected then.
 */
export interface Borders {
  left: number;
  right: number;
}

export type BorderSide = keyof Borders;

/** Tolerance for "on a mark", in marks. */
const EPSILON = 1e-9;

/** The x of mark k of the grid; "+ 0" turns a -0 into 0. */
const markX = (grid: Grid, mark: number) => grid.origin + mark * grid.interval + 0;

/**
 * The starting borders on the given ruler: the left one on its leftmost mark in view, the right one on its
 * mark nearest the middle of the view, at least one mark right of the left one.
 */
export function placeBorders(ruler: Grid, view: View, widthPx: number): Borders {
  const left = Math.ceil((toWorld(view, 0) - ruler.origin) / ruler.interval - EPSILON);
  const middle = Math.round((toWorld(view, widthPx / 2) - ruler.origin) / ruler.interval);
  return { left: markX(ruler, left), right: markX(ruler, Math.max(left + 1, middle)) };
}

/**
 * Moves one border this many marks of the given ruler to the right (positive) or left, onto that ruler's marks. From
 * a position between two of its marks, the first step goes to the neighbouring mark. Neither border gets onto or past
 * the other: such a move leaves the borders as they are.
 */
export function moveBorder(borders: Borders, ruler: Grid, side: BorderSide, offset: number): Borders {
  const t = (borders[side] - ruler.origin) / ruler.interval;
  const mark = offset > 0 ? Math.floor(t + EPSILON) + offset : Math.ceil(t - EPSILON) + offset;
  const moved = markX(ruler, mark);
  const tolerance = EPSILON * ruler.interval;
  if (side === 'left' ? moved >= borders.right - tolerance : moved <= borders.left + tolerance) return borders;
  return { ...borders, [side]: moved };
}
