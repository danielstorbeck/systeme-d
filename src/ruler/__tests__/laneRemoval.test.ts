import { describe, expect, it } from 'vitest';
import type { Block, StoredLane } from '../lanes';
import { laneAfterRemoval, removeLane, type LaneWork } from '../laneRemoval';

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
    expect(removeLane(work, 9)).toBeNull();
  });

  it('selects the lane below the removed one, else the one above', () => {
    const lanes = work.lanes.filter((l) => l.id !== 2);
    expect(laneAfterRemoval(lanes, 1)).toBe(3);
    expect(laneAfterRemoval(lanes, 2)).toBe(3);
    expect(laneAfterRemoval([], 0)).toBeNull();
  });
});
