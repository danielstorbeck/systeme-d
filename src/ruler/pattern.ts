import { chainGrid, sameChain, type RulerChain, type PooledChain } from './chains';
import { chainInterval, commonPeriod, keepOrAttribute, lineAtOrAfter, nearestLine } from './edges';
import { INITIAL_RULERS, type Grid, type RulerNode } from './rulers';
import { FIRST_MARK } from './viewport';
import { toNumber } from '../fraction';
import type { Block, Direction } from './lanes';

/**
 * Pattern mode: a set of rectangles of some lanes is chosen between the borders, and copied as a pattern that no
 * longer depends on the lanes and rectangles it came from.
 */

/** The part of the lanes that pattern mode chooses from. */
export interface PatternRange {
  start: number;
  end: number;
}

/** Tolerance for comparing world x. */
const EPSILON = 1e-9;

/**
 * The borders' interval; without borders, as if they were set left of the leftmost and right of the rightmost
 * rectangle. Undefined if there are neither borders nor rectangles.
 */
export function patternRange(borders: { left: number; right: number } | null, blocks: Block[]): PatternRange | undefined {
  if (borders) return { start: borders.left, end: borders.right };
  if (blocks.length === 0) return undefined;
  return { start: Math.min(...blocks.map((b) => b.start)), end: Math.max(...blocks.map((b) => b.end)) };
}

/** Whether a rectangle lies wholly between the borders; one reaching over a border can't be chosen. */
export function inRange(block: Block, range: PatternRange): boolean {
  return block.start >= range.start - EPSILON && block.end <= range.end + EPSILON;
}

/** The rectangles pattern mode can choose: between the borders, on one of the lanes. */
export function patternCandidates(blocks: Block[], laneIds: number[], range: PatternRange | undefined): Block[] {
  if (!range) return [];
  return blocks.filter((b) => laneIds.includes(b.laneId) && inRange(b, range));
}

/** The select cursor: on a lane, on one of its rectangles if it has any to choose; x is where it is along the lane. */
export interface PatternCursor {
  laneId: number;
  blockId: number | null;
  x: number;
}

const centre = (b: Block) => (b.start + b.end) / 2;

/** The cursor on a rectangle. */
export const cursorOn = (block: Block): PatternCursor => ({ laneId: block.laneId, blockId: block.id, x: centre(block) });

/**
 * Where the cursor starts: on the given rectangle if it can be chosen, else on the leftmost one of the topmost
 * lane that has any, else on the top lane without a rectangle.
 */
export function startCursor(
  candidates: Block[],
  laneIds: number[],
  preferredId: number | null,
  x: number,
): PatternCursor | undefined {
  const preferred = candidates.find((b) => b.id === preferredId);
  if (preferred) return cursorOn(preferred);
  for (const laneId of laneIds) {
    const first = candidates.filter((b) => b.laneId === laneId).sort((a, b) => a.start - b.start)[0];
    if (first) return cursorOn(first);
  }
  return laneIds.length > 0 ? { laneId: laneIds[0], blockId: null, x } : undefined;
}

/**
 * The cursor moved: left and right to the neighbouring rectangle on its lane that can be chosen, up and down to the
 * lane above or below, onto its rectangle nearest the cursor's place, or onto no rectangle if it has none to choose.
 * Up and down keep the cursor's place, so that going through an empty lane comes back to the same column.
 * Unchanged where there is nothing in that direction. `laneIds` lists the lanes top to bottom.
 */
export function moveCursor(candidates: Block[], laneIds: number[], cursor: PatternCursor, direction: Direction): PatternCursor {
  if (direction === 'left' || direction === 'right') {
    const sameLane = candidates.filter((b) => b.laneId === cursor.laneId && b.id !== cursor.blockId);
    const from = candidates.find((b) => b.id === cursor.blockId);
    const x = from ? centre(from) : cursor.x;
    const ahead = sameLane.filter((b) => (direction === 'left' ? centre(b) < x : centre(b) > x));
    if (ahead.length === 0) return cursor;
    const next = ahead.reduce((best, b) => (Math.abs(centre(b) - x) < Math.abs(centre(best) - x) ? b : best));
    return cursorOn(next);
  }
  const i = laneIds.indexOf(cursor.laneId);
  const laneId = i < 0 ? laneIds[0] : laneIds[i + (direction === 'down' ? 1 : -1)];
  if (laneId === undefined) return cursor;
  const onLane = candidates.filter((b) => b.laneId === laneId);
  if (onLane.length === 0) return { laneId, blockId: null, x: cursor.x };
  const nearest = onLane.reduce((best, b) => (Math.abs(centre(b) - cursor.x) < Math.abs(centre(best) - cursor.x) ? b : best));
  return { laneId, blockId: nearest.id, x: cursor.x };
}

/**
 * Chooses a group of rectangles, or unchooses it if all of them are chosen already: a for all rectangles between
 * the borders, s for those on the cursor's lane, d for the one under the cursor. Without rectangles, unchanged.
 */
export function toggleGroup(selection: ReadonlySet<number>, ids: number[]): Set<number> {
  const next = new Set(selection);
  if (ids.length === 0) return next;
  const all = ids.every((id) => selection.has(id));
  for (const id of ids) {
    if (all) next.delete(id);
    else next.add(id);
  }
  return next;
}

/**
 * A rectangle of a pattern, relative to the pattern: its lane counted from the pattern's top lane, its edges from its
 * start, and the rulers its edges lie on, as they were when the pattern was copied.
 */
export interface PatternRectangle {
  lane: number;
  start: number;
  end: number;
  pitch: number;
  text: string;
  lyric: string;
  chord: number[];
  startChain: RulerChain;
  endChain: RulerChain;
}

/**
 * A copied pattern: as wide as between the borders, as many lanes high as from its top to its bottom rectangle;
 * topLane is the index of its top lane when it was copied, origin the world x of its start then.
 */
export interface Pattern {
  width: number;
  lanes: number;
  topLane: number;
  origin: number;
  rectangles: PatternRectangle[];
}

/**
 * The pattern of the chosen rectangles between the borders, copied so that it stays as it is whatever happens to the
 * lanes, rectangles and rulers afterwards. Undefined if no rectangle is chosen. `laneIds` lists the lanes top to bottom.
 */
export function copyPattern(
  candidates: Block[],
  selection: ReadonlySet<number>,
  laneIds: number[],
  chains: PooledChain[],
  range: PatternRange,
): Pattern | undefined {
  const chainOf = (id: number) => chains.find((c) => c.id === id)?.chain;
  const chosen = candidates
    .filter((b) => selection.has(b.id))
    .map((block) => ({ block, lane: laneIds.indexOf(block.laneId), startChain: chainOf(block.startChainId), endChain: chainOf(block.endChainId) }))
    .filter(({ lane, startChain, endChain }) => lane >= 0 && startChain && endChain);
  if (chosen.length === 0) return undefined;
  const top = Math.min(...chosen.map(({ lane }) => lane));
  const bottom = Math.max(...chosen.map(({ lane }) => lane));
  const rectangles = chosen
    .map(({ block, lane, startChain, endChain }) => ({
      lane: lane - top,
      start: block.start - range.start,
      end: block.end - range.start,
      pitch: block.pitch,
      text: block.text,
      lyric: block.lyric,
      chord: [...block.chord],
      startChain: structuredClone(startChain!),
      endChain: structuredClone(endChain!),
    }))
    .sort((a, b) => a.lane - b.lane || a.start - b.start);
  return { width: range.end - range.start, lanes: bottom - top + 1, topLane: top, origin: range.start, rectangles };
}

/** Where a pattern would be pasted: the index of the top lane it covers, and the world x of the paste cursor. */
export interface PasteCursor {
  top: number;
  x: number;
}

/** The highest top lane index the pattern can be pasted at with this many lanes; negative if it doesn't fit. */
const lastTop = (pattern: Pattern, laneCount: number) => laneCount - pattern.lanes;

/**
 * The paste cursor as it appears: at x (see firstCursorX), on the lanes the pattern was copied from, or as near to
 * them as the lanes allow. Undefined if there are fewer lanes than the pattern is high.
 */
export function startPasteCursor(pattern: Pattern, laneCount: number, x: number): PasteCursor | undefined {
  if (lastTop(pattern, laneCount) < 0) return undefined;
  return { top: Math.min(pattern.topLane, lastTop(pattern, laneCount)), x };
}

/** The paste cursor moved this many lanes down (positive) or up, as far as the lanes go. */
export function shiftPasteCursor(cursor: PasteCursor, pattern: Pattern, laneCount: number, offset: number): PasteCursor {
  const top = Math.max(0, Math.min(lastTop(pattern, laneCount), cursor.top + offset));
  return { ...cursor, top };
}

/** The lanes the paste cursor covers, top to bottom; undefined if they aren't all there any more. */
export function pasteLanes(pattern: Pattern, laneIds: number[], cursor: PasteCursor): number[] | undefined {
  if (cursor.top < 0 || cursor.top + pattern.lanes > laneIds.length) return undefined;
  return laneIds.slice(cursor.top, cursor.top + pattern.lanes);
}

// ---- Placements: how a pasted pattern's edges meet the rulers. ----

/**
 * - exact: every edge keeps its ruler; the pattern can only go where all its edges land on lines of their rulers.
 * - free: the pattern goes to any line of the selected ruler, as it is; an edge off its ruler's lines takes another.
 * - quantized: every edge moves to the nearest line of the selected ruler and takes that ruler.
 * - scaled: the pattern is stretched or squeezed so that its reference ruler becomes the selected ruler.
 */
export type Placement = 'exact' | 'free' | 'quantized' | 'scaled';
export const PLACEMENTS: Placement[] = ['exact', 'free', 'quantized', 'scaled'];
export const PLACEMENT_LABELS: Record<Placement, string> = { exact: 'Exact', free: 'Free', quantized: 'Quantized', scaled: 'Scaled' };
export const nextPlacement = (placement: Placement): Placement => PLACEMENTS[(PLACEMENTS.indexOf(placement) + 1) % PLACEMENTS.length];
export const isPlacement = (value: unknown): value is Placement => PLACEMENTS.includes(value as Placement);

/**
 * What placing needs besides the pattern: the placement, the ruler tree (for edges that need another ruler), and the
 * chain of the selected ruler, the empty chain of the main ruler if none is selected.
 */
export interface PlacementContext {
  placement: Placement;
  rulers: RulerNode[];
  selected: RulerChain;
}

/** Placing exactly, as pasting always did before there were placements. */
export const EXACT: PlacementContext = { placement: 'exact', rulers: INITIAL_RULERS, selected: [] };

const allChains = (pattern: Pattern) => pattern.rectangles.flatMap((r) => [r.startChain, r.endChain]);

/**
 * Scaled placement's reference: the rectangle that starts leftmost (the top one of those), whose start edge the
 * pattern is scaled about; and the factor, the selected ruler's interval over that edge's ruler's.
 */
function scaling(pattern: Pattern, context: PlacementContext) {
  const reference = pattern.rectangles.reduce((best, r) => (r.start < best.start - EPSILON ? r : best));
  const from = toNumber(chainInterval(reference.startChain));
  const to = toNumber(chainInterval(context.selected));
  return { reference, from, to, factor: to / from };
}

/**
 * The lines the paste cursor stays on: in exact placement the pattern's original place and every whole multiple of
 * the period its edges' rulers share away from it; otherwise the selected ruler's lines.
 */
export function cursorGrid(pattern: Pattern, context: PlacementContext): Grid {
  if (context.placement === 'exact') return { origin: pattern.origin, interval: commonPeriod(allChains(pattern)) };
  return chainGrid(context.selected);
}

/**
 * Where the pattern lies with the cursor at x: from x as wide as the pattern; in scaled placement scaled, with its
 * reference rectangle starting at x.
 */
export function pasteBox(pattern: Pattern, context: PlacementContext, x: number): { start: number; end: number } {
  if (context.placement !== 'scaled' || pattern.rectangles.length === 0) return { start: x, end: x + pattern.width };
  const { reference, factor } = scaling(pattern, context);
  const start = x - reference.start * factor;
  return { start, end: start + pattern.width * factor };
}

/** The first place on the cursor's lines at which the pattern starts at or right of x. */
export function firstCursorX(pattern: Pattern, context: PlacementContext, x: number): number {
  const lead = x - pasteBox(pattern, context, x).start;
  return lineAtOrAfter(cursorGrid(pattern, context), Math.max(FIRST_MARK, x + lead));
}

/** Where the cursor goes after pasting at x: the first place at which the pattern starts where it ended. */
export function cursorAfter(pattern: Pattern, context: PlacementContext, x: number): number {
  return firstCursorX(pattern, context, pasteBox(pattern, context, x).end);
}

/** A rectangle of the pattern as pasting would put it; a dropped one, whose edges quantizing put together, isn't put. */
export interface PlacedRectangle extends Omit<PatternRectangle, 'lane'> {
  laneId: number;
  dropped: boolean;
}

/** The rectangles of the pattern placed at the cursor, each on its lane at its place, with the rulers of its edges. */
export function placeRectangles(pattern: Pattern, laneIds: number[], cursor: PasteCursor, context: PlacementContext): PlacedRectangle[] {
  const lanes = pasteLanes(pattern, laneIds, cursor) ?? [];
  const { placement, rulers, selected } = context;
  const selectedGrid = chainGrid(selected);
  const scale = placement === 'scaled' && pattern.rectangles.length > 0 ? scaling(pattern, context) : undefined;
  const { x } = cursor;
  const place = (edge: number, chain: RulerChain): [number, RulerChain] => {
    if (placement === 'exact') return [x + edge, chain];
    if (placement === 'free') return [x + edge, keepOrAttribute(chain, x + edge, rulers)];
    if (placement === 'quantized') return [nearestLine(selectedGrid, x + edge), selected];
    const { reference, from, to, factor } = scale!;
    // Edges on the reference ruler go exactly onto the selected ruler's lines; the others keep or change ruler.
    if (sameChain(chain, reference.startChain)) return [x + Math.round((edge - reference.start) / from) * to, selected];
    const at = x + (edge - reference.start) * factor;
    return [at, keepOrAttribute(chain, at, rulers)];
  };
  return pattern.rectangles.flatMap((r): PlacedRectangle[] => {
    const laneId = lanes[r.lane];
    if (laneId === undefined) return [];
    const { lane: _, ...content } = r;
    const [start, startChain] = place(r.start, r.startChain);
    const [end, endChain] = place(r.end, r.endChain);
    // A dropped rectangle keeps the place it would have had unquantized, where the paste cursor shows it.
    if (end - start < EPSILON) return [{ ...content, laneId, start: x + r.start, end: x + r.end, startChain, endChain, dropped: true }];
    return [{ ...content, laneId, start, end, startChain, endChain, dropped: false }];
  });
}

/** The rectangles of the pattern pasted at the cursor that pasting puts, i.e. without the dropped ones. */
export function pastedRectangles(pattern: Pattern, laneIds: number[], cursor: PasteCursor, context: PlacementContext = EXACT) {
  return placeRectangles(pattern, laneIds, cursor, context).filter((r) => !r.dropped);
}

/** Overlaps smaller than this are rounding, not overlaps. */
const pasteTolerance = (pattern: Pattern) => Math.max(pattern.width, 1) * 1e-6;

/** Whether no block on one of the lanes overlaps the span from start to end. */
const spanFree = (blocks: Block[], lanes: number[], start: number, end: number, tolerance: number) =>
  !blocks.some((b) => lanes.includes(b.laneId) && b.start < end - tolerance && b.end > start + tolerance);

/**
 * Whether the space under the paste cursor is empty: no rectangle on any of its lanes overlaps the place of the
 * pattern, nor any of the rectangles it puts (which quantizing can move a little beyond it).
 */
export function pasteSpaceFree(blocks: Block[], pattern: Pattern, laneIds: number[], cursor: PasteCursor, context: PlacementContext = EXACT): boolean {
  const lanes = pasteLanes(pattern, laneIds, cursor);
  if (!lanes) return false;
  const rectangles = pastedRectangles(pattern, laneIds, cursor, context);
  const box = pasteBox(pattern, context, cursor.x);
  const start = Math.min(box.start, ...rectangles.map((r) => r.start));
  const end = Math.max(box.end, ...rectangles.map((r) => r.end));
  return rectangles.length > 0 && spanFree(blocks, lanes, start, end, pasteTolerance(pattern));
}

/**
 * For integrating: the rectangles of the pattern pasted at the cursor, each with whether its own place is empty, so
 * that the free ones can be put even where others of the pattern can't.
 */
export function integratedRectangles(blocks: Block[], pattern: Pattern, laneIds: number[], cursor: PasteCursor, context: PlacementContext = EXACT) {
  const tolerance = pasteTolerance(pattern);
  return pastedRectangles(pattern, laneIds, cursor, context).map((r) => ({
    ...r,
    free: spanFree(blocks, [r.laneId], r.start, r.end, tolerance),
  }));
}

/** For overwriting: the blocks that the pattern's rectangles pasted at the cursor overlap, which have to make room. */
export function overwrittenBlocks(blocks: Block[], pattern: Pattern, laneIds: number[], cursor: PasteCursor, context: PlacementContext = EXACT): Block[] {
  const tolerance = pasteTolerance(pattern);
  const rectangles = pastedRectangles(pattern, laneIds, cursor, context);
  return blocks.filter((b) => rectangles.some((r) => !spanFree([b], [r.laneId], r.start, r.end, tolerance)));
}

/**
 * A piece of a trimmed block, with the rulers of its edges: null where the edge is one of the block's own, else the
 * ruler of the pasted rectangle's edge that cut it.
 */
export interface TrimmedPiece {
  start: number;
  end: number;
  startChain: RulerChain | null;
  endChain: RulerChain | null;
}

/**
 * For trimming: the blocks that the pattern's rectangles pasted at the cursor overlap, each with the pieces left of
 * it once the rectangles have cut out their places; a block can be split in two or more, or go entirely.
 */
export function trimmedBlocks(blocks: Block[], pattern: Pattern, laneIds: number[], cursor: PasteCursor, context: PlacementContext = EXACT) {
  const tolerance = pasteTolerance(pattern);
  const rectangles = pastedRectangles(pattern, laneIds, cursor, context);
  return overwrittenBlocks(blocks, pattern, laneIds, cursor, context).map((block) => {
    const pieces: TrimmedPiece[] = [];
    let start = block.start;
    let startChain: RulerChain | null = null;
    for (const r of rectangles.filter((r) => r.laneId === block.laneId).sort((a, b) => a.start - b.start)) {
      if (r.start - start > tolerance) {
        const cut = r.start < block.end;
        pieces.push({ start, end: cut ? r.start : block.end, startChain, endChain: cut ? r.startChain : null });
      }
      if (r.end > start) {
        start = r.end;
        startChain = r.endChain;
      }
    }
    if (block.end - start > tolerance) pieces.push({ start, end: block.end, startChain, endChain: null });
    return { block, pieces: pieces.filter((p) => p.end - p.start > tolerance) };
  });
}
