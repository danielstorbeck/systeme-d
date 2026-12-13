import { pruneChains, type PooledChain } from './chains';
import type { Block, StoredLane } from './lanes';

/** The parts of a worksheet that removing a lane changes. */
export interface LaneSheet {
  id: number;
  blocks: Block[];
  chains: PooledChain[];
  segments: Record<number, number[]>;
}

/** The parts of the work that removing a lane changes: the lanes, and every worksheet. */
export interface LaneWork<S extends LaneSheet = LaneSheet> {
  lanes: StoredLane[];
  sheets: S[];
}

/** A removed lane and where it was. */
export interface LaneRemoval {
  lane: StoredLane;
  /** Its position among the lanes, top first. */
  index: number;
}

/**
 * Removes a lane with its blocks and segment lines from every worksheet, and the ruler chains no other block uses.
 * Null if there is no such lane.
 */
export function removeLane<S extends LaneSheet>(work: LaneWork<S>, id: number): { work: LaneWork<S>; removal: LaneRemoval } | null {
  const index = work.lanes.findIndex((lane) => lane.id === id);
  if (index < 0) return null;
  const sheets = work.sheets.map((sheet) => {
    const blocks = sheet.blocks.filter((block) => block.laneId !== id);
    const { [id]: _segments, ...otherSegments } = sheet.segments;
    return { ...sheet, blocks, chains: pruneChains(sheet.chains, blocks), segments: otherSegments };
  });
  return {
    work: { lanes: work.lanes.filter((lane) => lane.id !== id), sheets },
    removal: { lane: work.lanes[index], index },
  };
}

/** The lane to select after removing the one at this index: the lane that moved up into its place, else the one above. */
export function laneAfterRemoval(lanes: { id: number }[], index: number): number | null {
  return (lanes[index] ?? lanes[index - 1])?.id ?? null;
}
