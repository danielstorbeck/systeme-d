import { BEATS_PER_MARK, isBpm } from './playback';
import { isSegments } from './ruler/segments';
import { FIRST_MARK } from './ruler/viewport';

/**
 * The BPM lane of a worksheet: segment lines like a lane's, dividing the time from mark 1 of the main ruler on into
 * segments, each of which may set its own speed. A segment without one plays at the project's BPM, the default.
 */
export interface TempoLane {
  /** World x of the lines, in order. */
  lines: number[];
  /**
   * The speed set for each segment, or null where the default applies: one more than there are lines, the first for
   * the segment from mark 1 to the first line, the last for the segment after the last line, which is open to the
   * right.
   */
  bpms: (number | null)[];
}

export const EMPTY_TEMPO: TempoLane = { lines: [], bpms: [null] };

/** Two lines closer than this (in world units) are the same line, as with the lanes' segment lines. */
const SAME_LINE = 1e-9;

/** The index of the segment that x lies in; positions left of mark 1 count to the first segment. */
export function tempoSegmentAt(tempo: TempoLane, x: number): number {
  let i = 0;
  while (i < tempo.lines.length && tempo.lines[i] <= x + SAME_LINE) i++;
  return i;
}

/** Where the segment starts and ends (undefined for the last one, which is open). */
export function tempoSegmentBounds(tempo: TempoLane, index: number): { start: number; end: number | undefined } {
  return { start: index === 0 ? FIRST_MARK : tempo.lines[index - 1], end: tempo.lines[index] };
}

/**
 * Adds a line; unchanged if it is already there. Both parts of the segment it divides keep that segment's speed,
 * so the music sounds as before.
 */
export function addTempoLine(tempo: TempoLane, x: number): TempoLane {
  if (tempo.lines.some((line) => Math.abs(line - x) < SAME_LINE)) return tempo;
  const index = tempoSegmentAt(tempo, x);
  const lines = [...tempo.lines];
  lines.splice(index, 0, x);
  const bpms = [...tempo.bpms];
  bpms.splice(index + 1, 0, tempo.bpms[index]);
  return { lines, bpms };
}

/** Takes the line at x out; the segment the two on either side of it become has no speed of its own. */
export function removeTempoLine(tempo: TempoLane, x: number): TempoLane {
  const index = tempo.lines.findIndex((line) => Math.abs(line - x) < SAME_LINE);
  if (index < 0) return tempo;
  const lines = tempo.lines.filter((_, i) => i !== index);
  const bpms = [...tempo.bpms];
  bpms.splice(index, 2, null);
  return { lines, bpms };
}

/** Sets the segment's own speed, or with null lets it play at the default again. */
export function setSegmentBpm(tempo: TempoLane, index: number, bpm: number | null): TempoLane {
  if (index < 0 || index >= tempo.bpms.length || tempo.bpms[index] === bpm) return tempo;
  return { ...tempo, bpms: tempo.bpms.map((value, i) => (i === index ? bpm : value)) };
}

export function isTempoLane(value: unknown): value is TempoLane {
  if (typeof value !== 'object' || value === null) return false;
  const { lines, bpms } = value as Record<string, unknown>;
  return (
    isSegments(lines) &&
    lines.every((line, i) => i === 0 || line > lines[i - 1]) &&
    Array.isArray(bpms) &&
    bpms.length === lines.length + 1 &&
    bpms.every((bpm) => bpm === null || isBpm(bpm))
  );
}

/** From x on (until the next change) playback runs at bpm. */
export interface TempoChange {
  x: number;
  bpm: number;
}

/**
 * The speed from mark 1 on and every change of it: at each line where the speed differs from the one before. The
 * first change is at mark 1 and also holds left of it.
 */
export function tempoChanges(tempo: TempoLane, defaultBpm: number): TempoChange[] {
  const changes: TempoChange[] = [];
  tempo.bpms.forEach((bpm, i) => {
    const speed = bpm ?? defaultBpm;
    if (changes.length > 0 && changes[changes.length - 1].bpm === speed) return;
    changes.push({ x: i === 0 ? FIRST_MARK : tempo.lines[i - 1], bpm: speed });
  });
  return changes;
}

/** The speed at x. */
export function bpmAt(changes: TempoChange[], x: number): number {
  let bpm = changes[0].bpm;
  for (const change of changes) {
    if (change.x > x + SAME_LINE) break;
    bpm = change.bpm;
  }
  return bpm;
}

const marksPerSecond = (bpm: number) => bpm / 60 / BEATS_PER_MARK;

/** How many seconds playback takes from a to b (a ≤ b), going through the changes between them. */
export function secondsBetween(changes: TempoChange[], a: number, b: number): number {
  let seconds = 0;
  let at = a;
  for (let i = 0; i < changes.length && at < b; i++) {
    const next = changes[i + 1]?.x ?? Infinity;
    if (next <= at) continue;
    const to = Math.min(b, next);
    seconds += (to - at) / marksPerSecond(changes[i].bpm);
    at = to;
  }
  return seconds;
}

/** Where playback is after running for this many seconds from x, going through the changes on the way. */
export function advance(changes: TempoChange[], x: number, seconds: number): number {
  let at = x;
  let left = seconds;
  for (let i = 0; i < changes.length; i++) {
    const next = changes[i + 1]?.x ?? Infinity;
    if (next <= at) continue;
    const speed = marksPerSecond(changes[i].bpm);
    if (at + left * speed <= next) return at + left * speed;
    left -= (next - at) / speed;
    at = next;
  }
  return at;
}
