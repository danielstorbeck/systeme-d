import type { Borders } from './borders';
import type { PooledChain } from './chains';
import type { Block, Lane, StoredLane } from './lanes';
import { EMPTY_TEMPO, type TempoLane } from '../tempo';
import { INITIAL_RULERS, type RulerNode } from './rulers';
import type { View } from './viewport';

/**
 * A worksheet: one page of the project, with its own sub-rulers, rectangles, segment lines, BPM lane, view and borders. The lanes are
 * the project's, shared by all worksheets; the segment lines are kept here by lane id.
 */
export interface Worksheet {
  id: number;
  name: string;
  rulers: RulerNode[];
  blocks: Block[];
  chains: PooledChain[];
  /** The segment lines of each lane that has any, by lane id. */
  segments: Record<number, number[]>;
  /** The lines of the BPM lane and the speeds set for its segments. */
  tempo: TempoLane;
  view: View;
  /** The borders of border mode, if shown. */
  borders?: Borders;
}

/** The lanes with the worksheet's segment lines, as the workspace shows them. */
export function withSegments(lanes: StoredLane[], segments: Record<number, number[]>): Lane[] {
  return lanes.map((lane) => ({ ...lane, segments: segments[lane.id] ?? [] }));
}

/** The lanes' segment lines, by lane id, leaving out lanes without any. */
export function segmentsOf(lanes: Lane[]): Record<number, number[]> {
  const segments: Record<number, number[]> = {};
  for (const lane of lanes) if (lane.segments.length > 0) segments[lane.id] = lane.segments;
  return segments;
}

/** The lanes as saved, without the current worksheet's segment lines. */
export function storedLanes(lanes: Lane[]): StoredLane[] {
  return lanes.map(({ segments: _, ...lane }) => lane);
}

/** A worksheet with only the main ruler. */
export function emptyWorksheet(id: number, name: string, view: View): Worksheet {
  return { id, name, rulers: INITIAL_RULERS, blocks: [], chains: [], segments: {}, tempo: EMPTY_TEMPO, view };
}

/**
 * A copy of the worksheet under a new id and name. Its rectangles get new ids from `nextBlockId` on, so that rectangle
 * ids stay unique in the project; returns the id after the last one used.
 */
export function copyWorksheet(sheet: Worksheet, id: number, name: string, nextBlockId: number): { sheet: Worksheet; nextBlockId: number } {
  const copy = structuredClone(sheet);
  for (const block of copy.blocks) block.id = nextBlockId++;
  return { sheet: { ...copy, id, name }, nextBlockId };
}

/** "Sheet <n>" with the smallest n from the number of worksheets plus one on that no worksheet is called yet. */
export function newWorksheetName(names: string[]): string {
  const taken = new Set(names);
  let n = names.length + 1;
  while (taken.has(`Sheet ${n}`)) n++;
  return `Sheet ${n}`;
}

/** The name of a copy: "<name> copy". */
export const copyName = (name: string) => `${name} copy`;
