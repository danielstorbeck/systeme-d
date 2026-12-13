import type { Lane } from './lanes';
import { isBinaryRuler, type OrderedRuler } from './rulers';
import { FIRST_MARK } from './viewport';

/**
 * Lane segmentation: with segmentation shown, every lane has an upper part holding vertical lines that divide
 * the lane into segments. A line is set on a mark of the selected ruler, which has to be binary (see isBinaryRuler).
 */

/** Two lines closer than this (in world units) are the same line. */
export const SAME_LINE = 1e-9;
/** At most this many repeated lines are given (see repeatedLines). */
const MAX_REPEATED_LINES = 10000;

/**
 * The bar lines that follow the last of the lines in the score: the last segment repeated, the first one counted
 * from mark 1, as the score does (see barsOf); only those between `from` and `to` (world x), with the one before
 * `from`, so that the segment reaching into view is complete. None without lines right of mark 1.
 */
export function repeatedLines(lines: number[], from: number, to: number): number[] {
  const after = lines.filter((x) => x > FIRST_MARK + SAME_LINE).sort((a, b) => a - b);
  if (after.length === 0) return [];
  const last = after[after.length - 1];
  const before = after.filter((x) => x < last - SAME_LINE);
  const length = last - (before.length > 0 ? before[before.length - 1] : FIRST_MARK);
  const repeated: number[] = [];
  for (let k = Math.max(1, Math.ceil((from - last) / length) - 1); last + k * length <= to && repeated.length < MAX_REPEATED_LINES; k++) {
    repeated.push(last + k * length);
  }
  return repeated;
}

/**
 * The mark of the selected ruler nearest x, never left of the lanes' start; undefined if no ruler is selected or the
 * selected one isn't binary.
 */
export function snapToSelectedMarks(rulers: OrderedRuler[], x: number): number | undefined {
  const ruler = rulers.find((r) => r.node.selected);
  if (!ruler || !isBinaryRuler(ruler)) return undefined;
  const { origin, interval } = ruler;
  let k = Math.round((x - origin) / interval);
  // Lanes start at the main ruler's first mark; a line left of it would be outside the lane.
  if (origin + k * interval < FIRST_MARK - SAME_LINE) k = Math.ceil((FIRST_MARK - SAME_LINE - origin) / interval);
  return origin + k * interval;
}

/** The line of the lane nearest x and at most tolerance away from it, or undefined if there is none. */
export function segmentLineAt(lane: Lane, x: number, tolerance: number): number | undefined {
  return lineAt(lane.segments, x, tolerance);
}

/** The one of the lines nearest x and at most tolerance away from it, or undefined if there is none. */
export function lineAt(lines: number[], x: number, tolerance: number): number | undefined {
  let best: number | undefined;
  for (const line of lines) {
    const distance = Math.abs(line - x);
    if (distance <= tolerance && (best === undefined || distance < Math.abs(best - x))) best = line;
  }
  return best;
}

/** Adds a line to the lane, keeping its lines in order; unchanged if the line is already there. */
export function addSegmentLine(lanes: Lane[], laneId: number, x: number): Lane[] {
  return lanes.map((lane) => {
    if (lane.id !== laneId || lane.segments.some((line) => Math.abs(line - x) < SAME_LINE)) return lane;
    return { ...lane, segments: [...lane.segments, x].sort((a, b) => a - b) };
  });
}

/** Takes the line at x out of the lane; unchanged if there is no such line. */
export function removeSegmentLine(lanes: Lane[], laneId: number, x: number): Lane[] {
  return lanes.map((lane) => {
    if (lane.id !== laneId) return lane;
    const segments = lane.segments.filter((line) => Math.abs(line - x) >= SAME_LINE);
    return segments.length === lane.segments.length ? lane : { ...lane, segments };
  });
}

export function isSegments(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((x) => typeof x === 'number' && Number.isFinite(x));
}

/** Largest denominator tried when writing a segment's length as a fraction. */
const MAX_DENOMINATOR = 4096;

/**
 * The length of the segment from line a to line b in main-ruler intervals, as a fraction k/m in lowest terms.
 * Lines on marks of binary sub-rulers always give a power of two for m, and lines stay where they are set whatever
 * happens to the rulers afterwards; other denominators can only come from projects saved by older versions.
 * Undefined if no fraction with a denominator up to MAX_DENOMINATOR fits.
 */
export function segmentLength(a: number, b: number): { k: number; m: number } | undefined {
  const length = Math.abs(b - a);
  // The first denominator that fits gives the fraction in lowest terms.
  for (let m = 1; m <= MAX_DENOMINATOR; m++) {
    const k = Math.round(length * m);
    if (Math.abs(length * m - k) < 1e-6 * m) return { k, m };
  }
  return undefined;
}

/** "k/m", e.g. "3/8" or "2/1"; the length rounded to two decimals if it is no such fraction. */
export function formatSegmentLength(a: number, b: number): string {
  const fraction = segmentLength(a, b);
  return fraction ? `${fraction.k}/${fraction.m}` : String(Math.round(Math.abs(b - a) * 100) / 100);
}
