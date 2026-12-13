import { describe, expect, it } from 'vitest';
import type { Block, Lane } from '../ruler/lanes';
import { scoreFileName } from '../project';
import { barsOf, chooseClefs, cutBars, exportScore, lilyPitch, noteValues, timeSignature, toFraction } from '../score';

const lane = (id: number, extra: Partial<Lane> = {}): Lane => ({
  id,
  name: `Lane ${id}`,
  key: 'C',
  sound: 'sine',
  volume: 80,
  segments: [],
  ...extra,
});
let nextId = 1;
/** A block from start to end, in main-ruler intervals counted from mark 1. */
const block = (laneId: number, start: number, end: number, pitch = 60, extra: Partial<Block> = {}): Block => ({
  id: nextId++,
  laneId,
  start: 1 + start,
  end: 1 + end,
  startChainId: 1, endChainId: 1,
  pitch,
  text: 'la',
  lyric: 'la',
  chord: [],
  ...extra,
});
/** The music lines of the staves, without the heading. */
const music = (score: string) =>
  score
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.endsWith('|'));

describe('fractions and note values', () => {
  it('finds exact fractions behind floating-point positions', () => {
    expect(toFraction(1 / 3 + 1 / 5)).toEqual({ n: 8, d: 15 });
    expect(toFraction(0.375)).toEqual({ n: 3, d: 8 });
  });
  it('writes binary lengths with dots and ties', () => {
    expect(noteValues({ n: 3, d: 4 })).toEqual(['2.']);
    expect(noteValues({ n: 5, d: 8 })).toEqual(['2', '8']);
    expect(noteValues({ n: 2, d: 1 })).toEqual(['\\breve']);
  });
  it('writes time signatures in quarters for bars of a half or more', () => {
    expect(timeSignature({ n: 1, d: 1 })).toBe('\\time 4/4');
    expect(timeSignature({ n: 3, d: 4 })).toBe('\\time 3/4');
    expect(timeSignature({ n: 1, d: 2 })).toBe('\\time 2/4');
    expect(timeSignature({ n: 5, d: 8 })).toBe('\\time 5/8');
  });
  it('spells pitches in the key, in absolute octaves', () => {
    expect(lilyPitch(60, 'C')).toBe("c'");
    expect(lilyPitch(61, 'D')).toBe("cis'");
    expect(lilyPitch(61, 'A♭')).toBe("des'");
    expect(lilyPitch(36, 'C')).toBe('c,');
    expect(lilyPitch(48, 'C')).toBe('c');
  });
});

describe('bars', () => {
  it('are main-ruler intervals without segment lines', () => {
    expect(barsOf([], { n: 5, d: 2 }).map((b) => b.end)).toEqual([
      { n: 1, d: 1 },
      { n: 2, d: 1 },
      { n: 3, d: 1 },
    ]);
  });
  it('follow the segment lines, repeating the last segment', () => {
    const bars = barsOf([1.75, 2.5], { n: 2, d: 1 });
    expect(bars.map((b) => `${b.end.n}/${b.end.d}`)).toEqual(['3/4', '3/2', '9/4']);
  });
});

describe('clefs', () => {
  it('take the clef of the register and change it only when worth it', () => {
    expect(chooseClefs([[72, 76], [40, 36], [], [74]])).toEqual(['treble', 'bass', 'bass', 'bass']);
    expect(chooseClefs([[72, 74, 76], [36, 38, 40, 41], [36, 38, 40, 41], [76, 79]])).toEqual(['treble', 'bass', 'bass', 'treble']);
    expect(chooseClefs([[76], [64], [79]])).toEqual(['treble', 'treble', 'treble']);
  });
});

describe('exportScore', () => {
  it('makes each line of the BPM lane a bar line in every staff and marks the tempo where it changes', () => {
    // Lines half a bar and a bar after mark 1; the segment between them is faster, the rest plays at the default.
    const tempo = { lines: [1.5, 2], bpms: [null, 150, null] };
    const score = exportScore('t', [lane(1), lane(2, { segments: [3] })], [block(1, 0, 2), block(2, 0, 2)], 100, undefined, tempo)!;
    // Lane 1 has no segment lines, so its bars are the BPM lane's: half bars, the last one repeated.
    expect(music(score)).toEqual(["c'2~ |", "c'2~ |", "c'2~ |", "c'2 |", "c'2~ |", "c'2~ |", "c'1 |"]);
    expect(score.match(/\\tempo 4 = \d+/g)).toEqual(['\\tempo 4 = 100', '\\tempo 4 = 150', '\\tempo 4 = 100']);
    // The tempo marks go into the top staff only.
    expect(score.indexOf('\\tempo 4 = 150')).toBeLessThan(score.indexOf('instrumentName = "Lane 2"'));
  });

  it('cuts bars where the cuts fall inside them', () => {
    const bars = [
      { start: toFraction(0), end: toFraction(1) },
      { start: toFraction(1), end: toFraction(2) },
    ];
    const cut = cutBars(bars, [toFraction(0.5), toFraction(1), toFraction(0.5)]);
    expect(cut.map((b) => [b.start.n / b.start.d, b.end.n / b.end.d])).toEqual([
      [0, 0.5],
      [0.5, 1],
      [1, 2],
    ]);
  });

  it('is undefined without blocks', () => {
    expect(exportScore('x', [lane(1)], [], 120)).toBeUndefined();
  });

  it('writes the header, tempo, key, time and clef, and the notes bar by bar', () => {
    const score = exportScore('My "song"', [lane(1, { key: 'G' })], [block(1, 0, 0.25, 67), block(1, 0.5, 1.25, 66)], 96)!;
    expect(score).toContain('title = "My \\"song\\""');
    expect(score).toContain('composer = "Système D"');
    expect(score).toContain('\\tempo 4 = 96');
    expect(score).toContain('\\key g \\major');
    expect(score).toContain('\\clef treble');
    expect(score).toContain('\\new Staff \\with { instrumentName = "Lane 1" }');
    expect(music(score)).toEqual(["g'4 r4 fis'2~ |", "fis'4 r2. |"]);
  });

  it('writes triplets, and nests tuplets where that is simpler', () => {
    const triplets = exportScore('t', [lane(1)], [block(1, 0, 1 / 3), block(1, 1 / 3, 2 / 3), block(1, 2 / 3, 1)], 120)!;
    expect(music(triplets)).toEqual(["\\tuplet 3/2 { c'2 c'2 c'2 } |"]);
    const fifths = [0, 1, 2, 3, 4].map((k) => block(1, 1 / 3 + k / 15, 1 / 3 + (k + 1) / 15));
    const nested = exportScore('n', [lane(1)], [block(1, 0, 1 / 3), ...fifths, block(1, 2 / 3, 1)], 120)!;
    expect(music(nested)).toEqual(["\\tuplet 3/2 { c'2 \\tuplet 5/4 { c'8 c'8 c'8 c'8 c'8 } c'2 } |"]);
  });

  it('numbers tuplets as ratios, e.g. 3:2', () => {
    const score = exportScore('r', [lane(1)], [block(1, 0, 1)], 120)!;
    expect(score).toContain('\\context { \\Score \\override TupletNumber.text = #tuplet-number::calc-fraction-text }');
  });

  it('follows the segmentation, giving each staff its own time where the bars differ', () => {
    const blocks = [block(1, 0, 1.5), block(2, 0, 0.5)];
    const tempo = { lines: [1.75], bpms: [null, null] };
    // Lane 2 has no segment lines: it follows the BPM lane, as lane 1 does with its own lines.
    const score = exportScore('s', [lane(1, { segments: [1.75] }), lane(2)], blocks, 120, undefined, tempo)!;
    expect(score).toContain('\\time 3/4');
    expect(score).not.toContain('Timing_translator');
    // The order of the lanes changes nothing but the order of the staves.
    const reordered = exportScore('s', [lane(2), lane(1, { segments: [1.75] })], blocks, 120, undefined, tempo)!;
    expect(music(reordered).sort()).toEqual(music(score).sort());
    // Without lines of its own or of the BPM lane, a lane has 4/4 bars, even when another lane has lines.
    const alone = exportScore('a', [lane(1, { segments: [1.75] }), lane(2)], blocks, 120)!;
    expect(alone).toContain('\\consists "Timing_translator"');
    const poly = exportScore('p', [lane(1, { segments: [1.75] }), lane(2, { segments: [2] })], [block(1, 0, 1.5), block(2, 0, 0.5)], 120)!;
    expect(poly).toContain('\\consists "Timing_translator"');
  });

  it('writes drums on a drum staff, chords, and lyrics for voices', () => {
    const score = exportScore(
      'd',
      [lane(1, { sound: 'drums', name: 'Kit' }), lane(2, { sound: 'triangle' }), lane(3, { sound: 'voice' })],
      [
        block(1, 0, 0.25, 36),
        block(1, 0.25, 0.5, 38),
        block(2, 0, 1, 60, { chord: [4, 7] }),
        block(3, 0, 0.5, 72, { text: 'a"', lyric: 'Ah"' }),
        block(3, 0.5, 1, 74, { text: 'lu:', lyric: 'loo' }),
      ],
      120,
    )!;
    expect(score).toContain('\\new DrumStaff \\with { instrumentName = "Kit" } \\drummode {');
    expect(music(score)).toEqual(['bd4 sn4 r2 |', "<c' e' g'>1 |", "c''2 d''2 |"]);
    expect(score).toContain('\\addlyrics { "Ah\\"" "loo" }');
  });

  it('has a subtitle if one is given', () => {
    const score = exportScore('Verse', [lane(1)], [block(1, 0, 1)], 120, 'Song')!;
    expect(score).toContain('title = "Verse"\n  subtitle = "Song"\n');
    expect(exportScore('Verse', [lane(1)], [block(1, 0, 1)], 120)).not.toContain('subtitle');
  });

  it('is named like the project file, with .ly', () => {
    expect(scoreFileName('song', new Date(2026, 10, 13, 9, 5, 7))).toBe('song.2026-11-13_09-05-07.ly');
  });
});
