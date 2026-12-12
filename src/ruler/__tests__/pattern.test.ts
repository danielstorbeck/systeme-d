import { describe, expect, it } from 'vitest';
import type { PooledChain, RulerChain } from '../chains';
import { commonPeriod, onLines } from '../edges';
import { INITIAL_RULERS } from '../rulers';
import type { Block } from '../lanes';
import {
  copyPattern,
  cursorAfter,
  cursorGrid,
  pasteBox,
  placeRectangles,
  type Pattern,
  type PlacedRectangle,
  type Placement,
  type PlacementContext,
  inRange,
  integratedRectangles,
  moveCursor,
  overwrittenBlocks,
  pasteLanes,
  pasteSpaceFree,
  pastedRectangles,
  patternCandidates,
  patternRange,
  shiftPasteCursor,
  startCursor,
  startPasteCursor,
  toggleGroup,
  trimmedBlocks,
} from '../pattern';

const block = (id: number, laneId: number, start: number, end: number): Block => ({
  id,
  laneId,
  start,
  end,
  startChainId: 1, endChainId: 1,
  pitch: 60 + id,
  text: 'a',
  lyric: 'a',
  chord: [],
});

const lanes = [10, 20, 30];
const blocks = [block(1, 10, 1, 2), block(2, 10, 2, 4), block(3, 20, 1.5, 3), block(4, 30, 5, 6)];

describe('patternRange', () => {
  it('is the borders when they are set', () => {
    expect(patternRange({ left: 2, right: 5 }, blocks)).toEqual({ start: 2, end: 5 });
  });
  it('spans all rectangles without borders', () => {
    expect(patternRange(null, blocks)).toEqual({ start: 1, end: 6 });
    expect(patternRange(null, [])).toBeUndefined();
  });
});

describe('patternCandidates', () => {
  it('takes only rectangles wholly between the borders', () => {
    const range = { start: 1.5, end: 4 };
    expect(inRange(blocks[0], range)).toBe(false);
    expect(patternCandidates(blocks, lanes, range).map((b) => b.id)).toEqual([2, 3]);
  });
  it('takes all rectangles without borders', () => {
    expect(patternCandidates(blocks, lanes, patternRange(null, blocks))).toHaveLength(4);
  });
});

describe('select cursor', () => {
  it('starts on the preferred rectangle, else the leftmost of the topmost lane with one', () => {
    expect(startCursor(blocks, lanes, 3, 0)).toMatchObject({ laneId: 20, blockId: 3 });
    expect(startCursor(blocks, lanes, 99, 0)).toMatchObject({ laneId: 10, blockId: 1 });
    expect(startCursor([], lanes, null, 7)).toEqual({ laneId: 10, blockId: null, x: 7 });
    expect(startCursor([], [], null, 7)).toBeUndefined();
  });

  it('moves left and right on its lane, and stops at the ends', () => {
    const cursor = startCursor(blocks, lanes, 1, 0)!;
    const right = moveCursor(blocks, lanes, cursor, 'right');
    expect(right.blockId).toBe(2);
    expect(moveCursor(blocks, lanes, right, 'right')).toBe(right);
    expect(moveCursor(blocks, lanes, right, 'left').blockId).toBe(1);
  });

  it('moves to the nearest rectangle on the lane below, through lanes without any, keeping its place', () => {
    const candidates = patternCandidates(blocks, lanes, { start: 1, end: 4 });
    const cursor = startCursor(candidates, lanes, 2, 0)!;
    const down = moveCursor(candidates, lanes, cursor, 'down');
    expect(down).toEqual({ laneId: 20, blockId: 3, x: 3 });
    const empty = moveCursor(candidates, lanes, down, 'down');
    expect(empty).toEqual({ laneId: 30, blockId: null, x: 3 });
    expect(moveCursor(candidates, lanes, empty, 'down')).toBe(empty);
    expect(moveCursor(candidates, lanes, moveCursor(candidates, lanes, empty, 'up'), 'up').blockId).toBe(2);
  });
});

describe('toggleGroup', () => {
  it('chooses the group unless all of it is chosen, then unchooses it', () => {
    const some = toggleGroup(new Set([1]), [1, 2]);
    expect([...some].sort()).toEqual([1, 2]);
    expect([...toggleGroup(some, [1, 2])]).toEqual([]);
    expect([...toggleGroup(new Set([5]), [1])].sort()).toEqual([1, 5]);
    expect([...toggleGroup(new Set([5]), [])]).toEqual([5]);
  });
});

describe('copyPattern', () => {
  const chains: PooledChain[] = [{ id: 1, chain: [{ m: 2, n: 1, offset: 0 }] as never }];

  it('copies the chosen rectangles relative to the borders and the top chosen lane', () => {
    const range = { start: 1, end: 7 };
    const pattern = copyPattern(blocks, new Set([3, 4]), lanes, chains, range)!;
    expect(pattern.width).toBe(6);
    expect(pattern.lanes).toBe(2);
    expect(pattern.topLane).toBe(1);
    expect(pattern.rectangles.map(({ lane, start, end, pitch }) => ({ lane, start, end, pitch }))).toEqual([
      { lane: 0, start: 0.5, end: 2, pitch: 63 },
      { lane: 1, start: 4, end: 5, pitch: 64 },
    ]);
  });

  it('stays as it was when the rectangles and chains change afterwards', () => {
    const source = [block(1, 10, 1, 2)];
    const pooled: PooledChain[] = [{ id: 1, chain: [{ m: 2, n: 1, offset: 0 }] as never }];
    const pattern = copyPattern(source, new Set([1]), lanes, pooled, { start: 0, end: 4 })!;
    source[0].chord.push(4);
    (pooled[0].chain as unknown as { m: number }[])[0].m = 3;
    expect(pattern.rectangles[0].chord).toEqual([]);
    expect((pattern.rectangles[0].startChain as unknown as { m: number }[])[0].m).toBe(2);
    expect((pattern.rectangles[0].endChain as unknown as { m: number }[])[0].m).toBe(2);
  });

  it('is undefined with nothing chosen', () => {
    expect(copyPattern(blocks, new Set(), lanes, chains, { start: 0, end: 9 })).toBeUndefined();
  });
});

describe('paste cursor', () => {
  const pattern = {
    width: 2,
    lanes: 2,
    topLane: 1,
    origin: 0,
    rectangles: [
      { lane: 0, start: 0, end: 1, pitch: 60, text: 'a', lyric: 'a', chord: [], startChain: [], endChain: [] },
      { lane: 1, start: 1, end: 2, pitch: 62, text: 'a', lyric: 'a', chord: [], startChain: [], endChain: [] },
    ],
  };
  const laneIds = [10, 20, 30, 40];

  it('appears on the lanes the pattern came from, as near as the lanes allow', () => {
    expect(startPasteCursor(pattern, 4, 5)).toEqual({ top: 1, x: 5 });
    expect(startPasteCursor({ ...pattern, topLane: 3 }, 4, 5)).toEqual({ top: 2, x: 5 });
    expect(startPasteCursor(pattern, 1, 5)).toBeUndefined();
  });

  it('moves up and down as far as the pattern fits on the lanes', () => {
    const cursor = { top: 1, x: 5 };
    expect(shiftPasteCursor(cursor, pattern, 4, 1)).toEqual({ top: 2, x: 5 });
    expect(shiftPasteCursor({ top: 2, x: 5 }, pattern, 4, 1)).toEqual({ top: 2, x: 5 });
    expect(shiftPasteCursor({ top: 0, x: 5 }, pattern, 4, -1)).toEqual({ top: 0, x: 5 });
    expect(shiftPasteCursor(cursor, pattern, 2, 0)).toEqual({ top: 0, x: 5 });
  });

  it('is free only if no rectangle overlaps the space on any of its lanes', () => {
    const cursor = { top: 1, x: 5 };
    expect(pasteLanes(pattern, laneIds, cursor)).toEqual([20, 30]);
    expect(pasteSpaceFree([block(1, 20, 3, 5), block(2, 30, 7, 8), block(3, 10, 5, 7)], pattern, laneIds, cursor)).toBe(true);
    expect(pasteSpaceFree([block(1, 30, 6.5, 7.5)], pattern, laneIds, cursor)).toBe(false);
    expect(pasteSpaceFree([], pattern, laneIds, { top: 3, x: 5 })).toBe(false);
  });

  it('places the rectangles relative to the cursor', () => {
    expect(pastedRectangles(pattern, laneIds, { top: 2, x: 5 }).map(({ laneId, start, end }) => ({ laneId, start, end }))).toEqual([
      { laneId: 30, start: 5, end: 6 },
      { laneId: 40, start: 6, end: 7 },
    ]);
  });

  it('when integrating, tells for each rectangle whether its own place is empty', () => {
    // Lane 20 is taken where the cursor is, but not under the pattern's rectangle there; lane 30's is in the way.
    const taken = [block(1, 20, 6, 6.5), block(2, 30, 6.5, 8)];
    expect(pasteSpaceFree(taken, pattern, laneIds, { top: 1, x: 5 })).toBe(false);
    expect(integratedRectangles(taken, pattern, laneIds, { top: 1, x: 5 }).map(({ laneId, free }) => ({ laneId, free }))).toEqual([
      { laneId: 20, free: true },
      { laneId: 30, free: false },
    ]);
  });

  it('when overwriting, finds the rectangles in the way of the pattern’s rectangles', () => {
    const existing = [block(1, 20, 6, 6.5), block(2, 30, 6.5, 8), block(3, 30, 4, 6), block(4, 10, 5, 7)];
    expect(overwrittenBlocks(existing, pattern, laneIds, { top: 1, x: 5 }).map((b) => b.id)).toEqual([2]);
  });

  it('when trimming, cuts the places of the pattern’s rectangles out of the rectangles in the way', () => {
    // Lane 20 gets [5, 6] and lane 30 [6, 7].
    const existing = [block(1, 20, 4, 8), block(2, 30, 6.5, 8), block(3, 30, 6.2, 6.8), block(4, 30, 4, 6)];
    expect(trimmedBlocks(existing, pattern, laneIds, { top: 1, x: 5 }).map(({ block, pieces }) => ({ id: block.id, pieces: pieces.map(({ start, end }) => ({ start, end })) }))).toEqual([
      { id: 1, pieces: [{ start: 4, end: 5 }, { start: 6, end: 8 }] },
      { id: 2, pieces: [{ start: 7, end: 8 }] },
      { id: 3, pieces: [] },
    ]);
  });
});

describe('placements', () => {
  const T: RulerChain = [{ ratio: { m: 3, n: 1 }, offset: 0 }]; // triplets
  const E: RulerChain = [{ ratio: { m: 2, n: 1 }, offset: 0 }]; // eighths
  const rect = (start: number, end: number, startChain: RulerChain, endChain = startChain) => ({ lane: 0, start, end, pitch: 60, text: 'a', lyric: 'a', chord: [], startChain, endChain });
  // Three triplets, copied from mark 1.
  const triplets: Pattern = { width: 1, lanes: 1, topLane: 0, origin: 1, rectangles: [rect(0, 1 / 3, T), rect(1 / 3, 2 / 3, T), rect(2 / 3, 1, T)] };
  const context = (placement: Placement, selected: RulerChain): PlacementContext => ({ placement, rulers: INITIAL_RULERS, selected });
  const place = (pattern: Pattern, x: number, ctx: PlacementContext) => placeRectangles(pattern, [10], { top: 0, x }, ctx);
  const allOnLines = (placed: PlacedRectangle[]) => placed.every((r) => onLines(r.startChain, r.start) && onLines(r.endChain, r.end));
  const spans = (placed: PlacedRectangle[]) => placed.map(({ start, end, dropped }) => ({ start: +start.toFixed(6), end: +end.toFixed(6), dropped }));

  it('exact: the cursor steps by the period the edges’ rulers share, from the original place, and edges keep their rulers', () => {
    expect(cursorGrid(triplets, context('exact', E))).toEqual({ origin: 1, interval: commonPeriod([T]) });
    const mixed: Pattern = { ...triplets, rectangles: [rect(0, 0.5, T, E)] };
    expect(cursorGrid(mixed, context('exact', [])).interval).toBe(1);
    const placed = place(triplets, 2, context('exact', E));
    expect(allOnLines(placed)).toBe(true);
    expect(placed.every((r) => r.startChain === T && r.endChain === T)).toBe(true);
  });

  it('free: the cursor is on the selected ruler, lengths stay, and edges off their lines change ruler', () => {
    expect(cursorGrid(triplets, context('free', E))).toEqual({ origin: 1, interval: 0.5 });
    const placed = place(triplets, 1.5, context('free', E));
    expect(spans(placed)).toEqual(spans(place(triplets, 1.5, context('exact', E))));
    expect(allOnLines(placed)).toBe(true);
    expect(placed[0].endChain).toEqual([{ ratio: { m: 6, n: 1 }, offset: 0 }]);
  });

  it('quantized: edges go to the nearest line of the selected ruler, and collapsed rectangles are dropped', () => {
    const placed = place(triplets, 2, context('quantized', E));
    expect(spans(placed)).toEqual([
      { start: 2, end: 2.5, dropped: false },
      { start: 2 + 1 / 3, end: 2 + 2 / 3, dropped: true },
      { start: 2.5, end: 3, dropped: false },
    ].map(({ start, end, dropped }) => ({ start: +start.toFixed(6), end: +end.toFixed(6), dropped })));
    expect(allOnLines(placed.filter((r) => !r.dropped))).toBe(true);
    expect(pastedRectangles(triplets, [10], { top: 0, x: 2 }, context('quantized', E))).toHaveLength(2);
  });

  it('scaled: triplets become eighths, and the pattern scales with them', () => {
    const ctx = context('scaled', E);
    const placed = place(triplets, 2, ctx);
    expect(spans(placed)).toEqual([
      { start: 2, end: 2.5, dropped: false },
      { start: 2.5, end: 3, dropped: false },
      { start: 3, end: 3.5, dropped: false },
    ]);
    expect(placed.every((r) => r.startChain === E && r.endChain === E)).toBe(true);
    expect(pasteBox(triplets, ctx, 2)).toEqual({ start: 2, end: 3.5 });
    expect(cursorAfter(triplets, ctx, 2)).toBe(3.5);
  });

  it('trimming gives the cut edges the rulers of the rectangles that cut them', () => {
    const one: Pattern = { width: 1 / 3, lanes: 1, topLane: 0, origin: 1, rectangles: [rect(0, 1 / 3, T)] };
    const [{ pieces }] = trimmedBlocks([block(1, 10, 1, 5)], one, [10], { top: 0, x: 2 });
    expect(pieces.map(({ startChain, endChain }) => ({ startChain, endChain }))).toEqual([
      { startChain: null, endChain: T },
      { startChain: T, endChain: null },
    ]);
  });
});
