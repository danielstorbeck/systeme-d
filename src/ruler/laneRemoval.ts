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

/** What a removed lane took with it from one worksheet. */
export interface SheetLaneRemoval {
  /** The worksheet's id. */
  id: number;
  blocks: Block[];
  /** Ruler chains that only the lane's blocks used. */
  chains: PooledChain[];
  /** The lane's segment lines in the worksheet, if it had any. */
  segments?: number[];
}

/** Everything a removed lane took with it, enough to put it back where it was in every worksheet. */
export interface LaneRemoval {
  lane: StoredLane;
  /** Its position among the lanes, top first. */
  index: number;
  sheets: SheetLaneRemoval[];
}

/**
 * Removes a lane with its blocks and segment lines from every worksheet, and the ruler chains no other block uses.
 * Null if there is no such lane.
 */
export function removeLane<S extends LaneSheet>(work: LaneWork<S>, id: number): { work: LaneWork<S>; removal: LaneRemoval } | null {
  const index = work.lanes.findIndex((lane) => lane.id === id);
  if (index < 0) return null;
  const removed: SheetLaneRemoval[] = [];
  const sheets = work.sheets.map((sheet) => {
    const blocks = sheet.blocks.filter((block) => block.laneId !== id);
    const chains = pruneChains(sheet.chains, blocks);
    const { [id]: segments, ...otherSegments } = sheet.segments;
    removed.push({
      id: sheet.id,
      blocks: sheet.blocks.filter((block) => block.laneId === id),
      chains: sheet.chains.filter((entry) => !chains.includes(entry)),
      ...(segments && { segments }),
    });
    return { ...sheet, blocks, chains, segments: otherSegments };
  });
  return {
    work: { lanes: work.lanes.filter((lane) => lane.id !== id), sheets },
    removal: { lane: work.lanes[index], index, sheets: removed },
  };
}

/**
 * Puts a removed lane back with its blocks, chains and segment lines, at its old position, or at the bottom if the
 * lanes have become fewer since. Worksheets deleted since are left out.
 */
export function restoreLane<S extends LaneSheet>(work: LaneWork<S>, removal: LaneRemoval): LaneWork<S> {
  const lanes = [...work.lanes];
  lanes.splice(Math.min(removal.index, lanes.length), 0, removal.lane);
  const sheets = work.sheets.map((sheet) => {
    const removed = removal.sheets.find((entry) => entry.id === sheet.id);
    if (!removed) return sheet;
    const chainIds = new Set(sheet.chains.map((entry) => entry.id));
    return {
      ...sheet,
      blocks: [...sheet.blocks, ...removed.blocks],
      chains: [...sheet.chains, ...removed.chains.filter((entry) => !chainIds.has(entry.id))],
      segments: removed.segments ? { ...sheet.segments, [removal.lane.id]: removed.segments } : sheet.segments,
    };
  });
  return { lanes, sheets };
}

/** The lane to select after removing the one at this index: the lane that moved up into its place, else the one above. */
export function laneAfterRemoval(lanes: { id: number }[], index: number): number | null {
  return (lanes[index] ?? lanes[index - 1])?.id ?? null;
}
