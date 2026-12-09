import { describe, expect, it } from 'vitest';
import {
  addTempoLine,
  advance,
  bpmAt,
  EMPTY_TEMPO,
  isTempoLane,
  removeTempoLine,
  secondsBetween,
  setSegmentBpm,
  tempoChanges,
  tempoSegmentAt,
  tempoSegmentBounds,
} from '../tempo';

// Mark 1 of the main ruler is at world x 1; at 120 BPM a main-ruler interval (4 beats) takes 2 seconds.
const twoLines = addTempoLine(addTempoLine(EMPTY_TEMPO, 3), 2);

describe('the BPM lane', () => {
  it('keeps its lines in order, one speed per segment', () => {
    expect(twoLines).toEqual({ lines: [2, 3], bpms: [null, null, null] });
    expect(addTempoLine(twoLines, 3)).toBe(twoLines);
    expect([0.5, 1, 1.99, 2, 2.5, 3, 10].map((x) => tempoSegmentAt(twoLines, x))).toEqual([0, 0, 0, 1, 1, 2, 2]);
    expect(tempoSegmentBounds(twoLines, 0)).toEqual({ start: 1, end: 2 });
    expect(tempoSegmentBounds(twoLines, 2)).toEqual({ start: 3, end: undefined });
  });

  it('lets both parts of a divided segment keep its speed', () => {
    const fast = setSegmentBpm(twoLines, 1, 180);
    expect(addTempoLine(fast, 2.5)).toEqual({ lines: [2, 2.5, 3], bpms: [null, 180, 180, null] });
  });

  it('leaves the segment that removing a line makes without a speed of its own', () => {
    const set = setSegmentBpm(setSegmentBpm(twoLines, 0, 90), 1, 180);
    expect(removeTempoLine(set, 2)).toEqual({ lines: [3], bpms: [null, null] });
    expect(removeTempoLine(set, 2.5)).toBe(set);
  });

  it('sets and clears a segment’s speed', () => {
    const set = setSegmentBpm(twoLines, 2, 60);
    expect(set.bpms).toEqual([null, null, 60]);
    expect(setSegmentBpm(set, 2, null).bpms).toEqual([null, null, null]);
    expect(setSegmentBpm(set, 5, 90)).toBe(set);
  });

  it('accepts only lines in order with one valid speed or null per segment', () => {
    expect(isTempoLane(setSegmentBpm(twoLines, 1, 90))).toBe(true);
    expect(isTempoLane({ lines: [3, 2], bpms: [null, null, null] })).toBe(false);
    expect(isTempoLane({ lines: [2], bpms: [null] })).toBe(false);
    expect(isTempoLane({ lines: [2], bpms: [null, 0] })).toBe(false);
    expect(isTempoLane({ lines: [], bpms: ['90'] })).toBe(false);
  });
});

describe('tempo changes', () => {
  const tempo = setSegmentBpm(setSegmentBpm(twoLines, 1, 240), 2, 120);

  it('start with the speed at mark 1 and list each change, the default where no speed is set', () => {
    expect(tempoChanges(EMPTY_TEMPO, 100)).toEqual([{ x: 1, bpm: 100 }]);
    expect(tempoChanges(tempo, 120)).toEqual([
      { x: 1, bpm: 120 },
      { x: 2, bpm: 240 },
      { x: 3, bpm: 120 },
    ]);
    // A segment at the speed of the one before is no change.
    expect(tempoChanges(setSegmentBpm(twoLines, 1, 90), 90)).toEqual([{ x: 1, bpm: 90 }]);
  });

  it('give the speed at a position and the time between positions', () => {
    const changes = tempoChanges(tempo, 120);
    expect([0, 1.5, 2, 2.9, 3, 7].map((x) => bpmAt(changes, x))).toEqual([120, 120, 240, 240, 120, 120]);
    // 1 to 2 at 120 BPM: 2 s; 2 to 3 at 240 BPM: 1 s; 3 to 4 at 120 BPM: 2 s.
    expect(secondsBetween(changes, 1, 4)).toBeCloseTo(5);
    expect(secondsBetween(changes, 2.5, 3.5)).toBeCloseTo(1.5);
    expect(secondsBetween(changes, 0.5, 1)).toBeCloseTo(1);
  });

  it('move playback on through the changes', () => {
    const changes = tempoChanges(tempo, 120);
    expect(advance(changes, 1, 2)).toBeCloseTo(2);
    expect(advance(changes, 1, 2.5)).toBeCloseTo(2.5);
    expect(advance(changes, 1, 5)).toBeCloseTo(4);
    expect(advance(changes, 2.5, 1.5)).toBeCloseTo(3.5);
  });
});
