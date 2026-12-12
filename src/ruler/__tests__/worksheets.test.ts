import { describe, expect, it } from 'vitest';
import type { Block } from '../lanes';
import { copyName, copyWorksheet, emptyWorksheet, newWorksheetName, segmentsOf, storedLanes, withSegments } from '../worksheets';

const block = (id: number): Block => ({ id, laneId: 2, start: 1, end: 2, startChainId: 1, endChainId: 1, pitch: 60, text: 'la', lyric: 'la', chord: [] });
const view = { offsetX: 0, scale: 50 };

describe('worksheets', () => {
  it("give the shared lanes each worksheet's segment lines, and take them back", () => {
    const lanes = [
      { id: 2, name: 'A', key: 'C' as const, sound: 'sine' as const, volume: 50 },
      { id: 3, name: 'B', key: 'C' as const, sound: 'sine' as const, volume: 50 },
    ];
    const shown = withSegments(lanes, { 3: [1.5] });
    expect(shown.map((lane) => lane.segments)).toEqual([[], [1.5]]);
    expect(segmentsOf(shown)).toEqual({ 3: [1.5] });
    expect(storedLanes(shown)).toEqual(lanes);
  });

  it('copy everything under a new id and name, with new rectangle ids', () => {
    const sheet = { ...emptyWorksheet(1, 'Verse', view), blocks: [block(4), block(7)], segments: { 2: [3] } };
    const { sheet: copy, nextBlockId } = copyWorksheet(sheet, 5, copyName('Verse'), 20);
    expect(copy).toMatchObject({ id: 5, name: 'Verse copy', rulers: sheet.rulers, segments: { 2: [3] }, view });
    expect(copy.blocks.map((b) => b.id)).toEqual([20, 21]);
    expect(nextBlockId).toBe(22);
    // The original is left as it was.
    expect(sheet.blocks.map((b) => b.id)).toEqual([4, 7]);
    copy.segments[2].push(4);
    expect(sheet.segments[2]).toEqual([3]);
  });

  it('are named "Sheet <n>" with a number not taken yet', () => {
    expect(newWorksheetName(['Sheet 1'])).toBe('Sheet 2');
    expect(newWorksheetName(['Sheet 2', 'Intro'])).toBe('Sheet 3');
    expect(newWorksheetName(['Sheet 3', 'Sheet 4', 'x'])).toBe('Sheet 5');
  });
});
