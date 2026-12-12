import { describe, expect, it } from 'vitest';
import type { Block, StoredLane } from '../lanes';
import { laneAfterRemoval, removeLane, restoreLane, type LaneWork } from '../laneRemoval';

const block = (id: number, laneId: number, chainId: number): Block => ({
  id,
  laneId,
  start: 0,
  end: 1,
  startChainId: chainId,
  endChainId: chainId,
  pitch: 60,
  text: 'la',
  lyric: 'la',
  chord: [],
});

const lane = (id: number): StoredLane => ({ id, name: `Lane ${id}`, key: 'C', sound: 'sine', volume: 50 });

const work: LaneWork = {
  lanes: [lane(1), lane(2), lane(3)],
  sheets: [
    {
      id: 1,
      blocks: [block(10, 1, 100), block(11, 2, 100), block(12, 2, 101)],
      chains: [
        { id: 100, chain: [] },
        { id: 101, chain: [] },
      ],
      segments: { 2: [1.5] },
    },
    { id: 2, blocks: [block(20, 2, 200)], chains: [{ id: 200, chain: [] }], segments: { 1: [2] } },
  ],
};

describe('lane removal', () => {
  it('removes the lane with its blocks, segment lines and the chains only they used, in every worksheet', () => {
    const { work: after, removal } = removeLane(work, 2)!;
    expect(after.lanes.map((l) => l.id)).toEqual([1, 3]);
    expect(after.sheets[0].blocks.map((b) => b.id)).toEqual([10]);
    expect(after.sheets[0].chains.map((c) => c.id)).toEqual([100]);
    expect(after.sheets[0].segments).toEqual({});
    expect(after.sheets[1].blocks).toEqual([]);
    expect(after.sheets[1].chains).toEqual([]);
    expect(after.sheets[1].segments).toEqual({ 1: [2] });
    expect(removal).toMatchObject({ index: 1, lane: { id: 2 } });
    expect(removal.sheets[0].blocks.map((b) => b.id)).toEqual([11, 12]);
    expect(removal.sheets[0].chains.map((c) => c.id)).toEqual([101]);
    expect(removal.sheets[0].segments).toEqual([1.5]);
    expect(removal.sheets[1].segments).toBeUndefined();
    expect(removeLane(work, 9)).toBeNull();
  });

  it('puts the lane back where it was, with its blocks, chains and segment lines in every worksheet', () => {
    const { work: after, removal } = removeLane(work, 2)!;
    const restored = restoreLane(after, removal);
    expect(restored.lanes).toEqual(work.lanes);
    expect(restored.sheets[0].blocks.map((b) => b.id).sort()).toEqual([10, 11, 12]);
    expect(restored.sheets[0].chains.map((c) => c.id).sort()).toEqual([100, 101]);
    expect(restored.sheets[0].segments).toEqual({ 2: [1.5] });
    expect(restored.sheets[1]).toEqual(work.sheets[1]);
  });

  it('leaves out worksheets deleted since', () => {
    const { work: after, removal } = removeLane(work, 2)!;
    const restored = restoreLane({ ...after, sheets: after.sheets.slice(1) }, removal);
    expect(restored.sheets.map((s) => s.id)).toEqual([2]);
    expect(restored.sheets[0].blocks.map((b) => b.id)).toEqual([20]);
  });

  it('puts the lane at the bottom if the lanes have become fewer', () => {
    const { removal } = removeLane(work, 3)!;
    const restored = restoreLane({ ...work, lanes: work.lanes.slice(0, 1) }, removal);
    expect(restored.lanes.map((l) => l.id)).toEqual([1, 3]);
  });

  it('selects the lane below the removed one, else the one above', () => {
    const lanes = work.lanes.filter((l) => l.id !== 2);
    expect(laneAfterRemoval(lanes, 1)).toBe(3);
    expect(laneAfterRemoval(lanes, 2)).toBe(3);
    expect(laneAfterRemoval([], 0)).toBeNull();
  });
});
