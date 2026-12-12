import { forwardRef, Fragment, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { chainGrid, chainOf, findChain, mergeChain, pruneChains, type PooledChain, type RulerChain } from './chains';
import { drawBlock, drawLane, drawMainRuler, drawSubRuler } from './drawRuler';
import { emptyState, nextIds, type WorkspaceState } from '../project';
import type { Key } from '../keys';
import { DEFAULT_DRUM_PITCH, stepDrum } from '../drums';
import { DEFAULT_PITCH, noteName } from '../pitch';
import { DEFAULT_LYRIC, DEFAULT_TEXT } from '../xsampa';
import type { Chord } from '../chord';
import { blocksUnder, DEFAULT_BPM, MAX_BPM, MIN_BPM, parseBpm, playbackEnd, resumePosition } from '../playback';
import {
  addTempoLine,
  advance,
  removeTempoLine,
  secondsBetween,
  setSegmentBpm,
  tempoChanges,
  tempoSegmentAt,
  tempoSegmentBounds,
  type TempoLane,
} from '../tempo';
import { Synth, type Sound } from '../sound';
import {
  addLane,
  neighbourBlock,
  centreMostBlock,
  isFree,
  spanAfter,
  neighbourMark,
  blockBefore,
  resizeBlock,
  renameLane,
  setBlockPitch,
  setBlockChord,
  setBlockLyric,
  setBlockText,
  setLaneKey,
  setLaneSound,
  changeLaneVolume,
  moveLane,
  neighbourLane,
  type Block,
  type BlockContent,
  type Direction,
  type Lane,
  type StoredLane,
} from './lanes';
import {
  connectorPath,
  CONTROL_SIZE_PX,
  DELETE_BUTTON_RIGHT_PX,
  GUTTER_PADDING_PX,
  LABEL_WIDTH_PX,
  LANE_HEIGHT_PX,
  layoutLanes,
  layoutRows,
  layoutTempoRow,
  leftGutterWidth,
  PLUS_BUTTON_RIGHT_PX,
  RIGHT_GUTTER_PX,
  rowAt,
  rulerColor,
  segmentRowAt,
} from './layout';
import { addSegmentLine, formatSegmentLength, lineAt, removeSegmentLine, segmentLineAt, snapToSelectedMarks } from './segments';
import { RatioLabel } from './RatioLabel';
import { laneAfterRemoval, removeLane, restoreLane, type LaneRemoval, type LaneWork } from './laneRemoval';
import {
  copyName,
  copyWorksheet,
  emptyWorksheet,
  newWorksheetName,
  segmentsOf,
  storedLanes,
  withSegments,
  type Worksheet,
} from './worksheets';
import { moveRuler, neighbourRuler, removeRulerTree, restoreRulerTree, rulerAfterRemoval, type RulerRemoval } from './rulerTree';
import type { Command, Mode } from '../modes';
import { moveBorder, placeBorders, type Borders } from './borders';
import {
  copyPattern,
  cursorOn,
  integratedRectangles,
  moveCursor,
  overwrittenBlocks,
  trimmedBlocks,
  patternCandidates,
  patternRange,
  pasteLanes,
  pasteSpaceFree,
  pastedRectangles,
  cursorAfter,
  cursorGrid,
  firstCursorX,
  pasteBox,
  placeRectangles,
  type Placement,
  type PlacementContext,
  shiftPasteCursor,
  startPasteCursor,
  type PasteCursor,
  startCursor,
  toggleGroup,
  type Pattern,
  type PatternCursor,
} from './pattern';
import { VolumeLabel } from './VolumeLabel';
import { addSubRuler, isBinaryRuler, MAIN_RULER_ID, orderRulers, selectRuler, setRatio, shiftRuler } from './rulers';
import { useBlockDrawing } from './useBlockDrawing';
import { useBranchDrag } from './useBranchDrag';
import { usePanZoom } from './usePanZoom';
import { FIRST_MARK, fitFirstMarks, INITIAL_VIEW, scrollToMark, toScreen, toWorld, type View } from './viewport';

/** The part of the main ruler that playback runs through, read again every frame; end is undefined if there is nothing to play. */
interface PlaybackRegion {
  start: () => number;
  end: () => number | undefined;
}

export interface RulerWorkspaceHandle {
  /** Scrolls so that this main-ruler mark is at the left end of the visible rulers. */
  goToMark: (mark: number) => void;
  /** Zooms and scrolls so that the main ruler's first `count` marks fill the visible rulers. */
  showFirstMarks: (count: number) => void;
  /** Adds a lane below the existing ones. */
  addLane: () => void;
  /** The current work, all worksheets with their views, for saving. */
  getState: () => WorkspaceState;
  /** Replaces the current work, e.g. with an opened project. */
  loadState: (state: WorkspaceState) => void;
  /** Adds an empty worksheet after the current one and shows it. */
  newWorksheet: () => void;
  /** Adds a copy of the current worksheet after it and shows it. */
  copyWorksheet: () => void;
  /** Shows another worksheet; playback stops. */
  switchWorksheet: (id: number) => void;
  renameWorksheet: (name: string) => void;
  /** Deletes the current worksheet and shows the next one (else the one before); false if it is the only one. */
  deleteWorksheet: () => boolean;
  /**
   * Prepares a mode that was just set: lane mode selects the top lane, ruler mode the top sub-ruler if none is,
   * border mode shows the borders if they are hidden and a sub-ruler is selected.
   */
  enterMode: (mode: Mode) => void;
  /** Tidies up after a mode: leaving transport mode hides the stopped playhead. */
  leaveMode: (mode: Mode) => void;
  /**
   * Runs a command of lane or ruler mode on the selected lane or sub-ruler: moving the selection, moving it
   * among its neighbours, removing it (which can be undone and redone), or deriving a new sub-ruler; and the
   * commands of the other modes. Returns the id of a block next mode has just put, whose pitch is to be set.
   */
  runCommand: (mode: Mode, command: Command) => number | undefined;
  /** Next mode: the new block's pitch is set (or left as it is), so the green line moves to its right end. */
  finishNext: () => void;
  /** Assigns a key to the selected lane, if there is one. */
  setSelectedLaneKey: (key: Key) => void;
  /** Assigns a sound to the selected lane, if there is one. */
  setSelectedLaneSound: (sound: Sound) => void;
  /** Sets the pitch of the highlighted block, if there is one. */
  setHighlightedPitch: (pitch: number) => void;
  /** Sets the sung text of the highlighted block, if there is one. */
  setHighlightedText: (text: string) => void;
  /** Sets the lyric of the highlighted block, if there is one. */
  setHighlightedLyric: (lyric: string) => void;
  /** Sets the chord of the highlighted block, if there is one. */
  setHighlightedChord: (chord: Chord) => void;
  /**
   * Starts playback with the cursor at this main-ruler mark; returns false if there is nothing to play there,
   * i.e. no block ends after the mark. Must be called from a click or key press so that the sound is heard.
   */
  play: (fromMark: number) => boolean;
  stop: () => void;
}

interface RulerWorkspaceProps {
  /** Work to start with instead of an empty workspace; read on mount only. */
  initialState?: WorkspaceState;
  /** Called after the rulers, lanes or blocks have changed. Panning and zooming don't count. */
  onChange?: () => void;
  /** Called with the selected lane whenever another lane is selected or the selected lane changes. */
  onSelectedLaneChange?: (lane: Lane | undefined) => void;
  /**
   * Called with the highlighted block and its lane whenever another block is highlighted or the block or
   * its lane (e.g. the lane's key) changes.
   */
  onHighlightedBlockChange?: (block: Block | undefined, lane: Lane | undefined) => void;
  /** Playback speed; may change while playing. */
  bpm?: number;
  /** Called when playback starts, and when it stops, whether by stop() or after the last block. */
  onPlayingChange?: (playing: boolean) => void;
  /** Playback starts again at its start when it reaches its end, also while it is already playing. */
  loop?: boolean;
  /** The current mode; the rectangle keys (arrows, d, r) only work when it is 'depeche'. */
  mode?: Mode;
  /** Shows each lane's segment lines in an upper part, where clicks set and remove them. */
  segmentation?: boolean;
  /**
   * Shows the BPM lane below the rulers: clicks in its upper part set and remove its segment lines, a click in its lower
   * part opens a field for the speed of the segment there. Its speeds apply whether it is shown or not.
   */
  bpmLane?: boolean;
  /** How pastes place what was copied against the rulers (see Placement). */
  placement?: Placement;
  /** Called with the worksheets, in order, and the current one's id whenever they change. */
  onWorksheetsChange?: (worksheets: WorksheetEntry[], currentId: number) => void;
}

/** A worksheet as listed: its id and name. */
export interface WorksheetEntry {
  id: number;
  name: string;
}

/**
 * A worksheet with what the workspace keeps of it while another one is shown: the highlight, the borders, the
 * playhead, pattern mode's choice and the undo histories of the commands that work on it. The paste cursors, next
 * mode's green line and the histories that only last for one visit to a mode are not kept.
 */
interface SheetSession {
  sheet: Worksheet;
  highlightedId: number | null;
  borders: Borders | null;
  playhead: number | null;
  patternSelection: Set<number>;
  rulerUndo: RulerRemoval[];
  rulerRedo: RulerRemoval[];
  deletionUndo: BlockDeletion[];
  deletionRedo: BlockDeletion[];
  pasteUndo: number[];
  pasteRedo: BlockDeletion[];
}

const freshSession = (sheet: Worksheet, borders: Borders | null = null): SheetSession => ({
  sheet,
  highlightedId: null,
  borders,
  playhead: null,
  patternSelection: new Set(),
  rulerUndo: [],
  rulerRedo: [],
  deletionUndo: [],
  deletionRedo: [],
  pasteUndo: [],
  pasteRedo: [],
});

/** On first load the view is scaled so that this many marks fill the width. */
const INITIAL_MARK_COUNT = 10;
/** The selected ruler is drawn thicker as well as in the highlight colour. */
const SELECTED_LINE_WIDTH = 2;
/** The borders of border mode. */
const BORDER_LINE_WIDTH = 2;
/** A deleted block, and the pooled chains that left the pool with it, those no other block referred to. */
interface BlockDeletion {
  block: Block;
  chains: PooledChain[];
}

/**
 * Where next mode's green line is: at the right end of a block, or at x on a lane after an empty space, on a line of
 * the ruler the chain describes, which the start of a rectangle put there lies on.
 */
type NextAnchor = { blockId: number } | { laneId: number; x: number; chain: RulerChain };
/**
 * A space or rectangle put in next mode: where the green line was before and after, and what was highlighted
 * before; for a rectangle its id, and once undone the rectangle as it was taken out.
 */
interface NextStep {
  before: NextAnchor;
  after: NextAnchor;
  highlightedBefore: number | null;
  blockId?: number;
  deletion?: BlockDeletion;
}

/**
 * A pattern pasted in pattern mode: where the paste cursor was before and after, the ids of the blocks put, and once
 * undone the blocks as they were taken out, with the chains that left the pool with them. An overwriting paste also
 * keeps the blocks it deleted, with their chains, while it is done.
 */
interface PatternPaste {
  before: PasteCursor;
  after: PasteCursor;
  blockIds: number[];
  removed?: RemovedBlocks;
  /** Whether it overwrote, so that a redo deletes the blocks in the way again. */
  overwrites: boolean;
  overwritten?: RemovedBlocks;
}

interface RemovedBlocks {
  blocks: Block[];
  chains: PooledChain[];
}

/** A step of pattern mode's choice for z and y: the choice to go back (or forward) to, and the blocks cut with x. */
interface PatternStep {
  selection: Set<number>;
  cut?: RemovedBlocks;
}

/** Whether two blocks on the same lane overlap by more than rounding. */
const blocksOverlap = (a: Block, b: Block) => a.laneId === b.laneId && a.start < b.end - 1e-9 && a.end > b.start + 1e-9;

/** Pattern mode's kinds of paste cursor, shown with p, i, o and t. */
type PasteKind = 'whole' | 'integrate' | 'overwrite' | 'trim';
const PASTE_KINDS: Partial<Record<Command['action'], PasteKind>> = {
  cursor: 'whole',
  integrate: 'integrate',
  overwrite: 'overwrite',
  trim: 'trim',
};

/** After the wheel stops turning over a block, its note goes on sounding this long. */
const WHEEL_SOUND_HOLD_MS = 400;
/** Next mode's green line is drawn this thick, reaching this far above and below its lane. */
const NEXT_LINE_WIDTH = 2;
const NEXT_LINE_OVERHANG_PX = 3;
/** Next mode reads lengths of at most this many digits. */
const MAX_NEXT_DIGITS = 4;
/** In pattern mode, rectangles that can't be chosen (not wholly between the borders) are drawn this faint. */
const PATTERN_FADED_ALPHA = 0.35;
/** After c, the copied rectangles are filled solid this long, to show that the pattern was taken. */
const PATTERN_COPY_FLASH_MS = 250;
/** The playback cursor is drawn this thick. */
const CURSOR_LINE_WIDTH = 2;
/** Longer gaps between frames (e.g. while the tab was hidden) only advance the cursor this far. */
const MAX_FRAME_MS = 100;
/** Voice of the block being auditioned; blocks playing back use their ids. */
const AUDITION_VOICE = 'audition';
/** A set segment line counts as under the pointer this many pixels to either side. */
const SEGMENT_HIT_PX = 4;
/** Segment lines leave this much room above and below them in the segment part. */
const SEGMENT_LINE_INSET_PX = 3;
const SEGMENT_LABEL_FONT = '11px system-ui, sans-serif';
/** The speeds in the BPM lane: bold where a segment sets its own, plain and muted where the default applies. */
const TEMPO_FONT = '12px system-ui, sans-serif';
const OWN_TEMPO_FONT = '600 12px system-ui, sans-serif';
/** The field for a segment's speed is at least this wide, even over a narrow segment. */
const TEMPO_INPUT_MIN_WIDTH_PX = 56;
/** A segment's length is only shown if it fits between its lines with this much room on either side. */
const SEGMENT_LABEL_PADDING_PX = 3;
/** The volume label spans the width of the delete and plus buttons above it. */
const VOLUME_LABEL_WIDTH_PX = RIGHT_GUTTER_PX - 2 * PLUS_BUTTON_RIGHT_PX;

/**
 * The main ruler and the sub-rulers derived from it, sharing one horizontal pan and zoom.
 * Rulers are drawn on a canvas; labels, plus buttons and connector lines are HTML/SVG on top.
 * The view lives in a ref so panning doesn't re-render React.
 */
export const RulerWorkspace = forwardRef<RulerWorkspaceHandle, RulerWorkspaceProps>(function RulerWorkspace(
  {
    initialState,
    onChange,
    onSelectedLaneChange,
    onHighlightedBlockChange,
    bpm = DEFAULT_BPM,
    onPlayingChange,
    loop = false,
    mode = 'depeche',
    segmentation = false,
    bpmLane = false,
    placement = 'exact',
    onWorksheetsChange,
  },
  ref,
) {
  // Without saved work, start with only the main ruler.
  const [initial] = useState(() => initialState ?? emptyState());
  const initialIds = useMemo(() => nextIds(initial), [initial]);
  const initialSheet = initial.worksheets.find((sheet) => sheet.id === initial.currentWorksheetId) ?? initial.worksheets[0];
  // Every worksheet's session; the current one's is brought up to date (see flushSheet) before it is read.
  const sessionsRef = useRef<Map<number, SheetSession>>(null!);
  sessionsRef.current ??= new Map(initial.worksheets.map((sheet) => [sheet.id, freshSession(sheet)]));
  const [sheetList, setSheetList] = useState<WorksheetEntry[]>(() => initial.worksheets.map(({ id, name }) => ({ id, name })));
  const sheetListRef = useRef(sheetList);
  const [currentSheetId, setCurrentSheetId] = useState(initialSheet.id);
  const currentSheetIdRef = useRef(currentSheetId);
  const nextSheetIdRef = useRef(initialIds.worksheet);
  const [rulers, setRulers] = useState(initialSheet.rulers);
  const nextIdRef = useRef(initialIds.node);
  const rows = useMemo(() => layoutRows(orderRulers(rulers)), [rulers]);
  const rowsById = useMemo(() => new Map(rows.map((row) => [row.node.id, row])), [rows]);
  const gutter = leftGutterWidth(rows);
  const [lanes, setLanes] = useState(() => withSegments(initial.lanes, initialSheet.segments));
  const lanesCreatedRef = useRef(initial.lanesCreated);
  const laneRows = useMemo(() => layoutLanes(lanes, rows, segmentation, bpmLane), [lanes, rows, segmentation, bpmLane]);
  /** The current worksheet's BPM lane. */
  const [tempo, setTempo] = useState<TempoLane>(initialSheet.tempo);
  const tempoRow = useMemo(() => (bpmLane ? layoutTempoRow(rows) : null), [bpmLane, rows]);
  /** The segment of the BPM lane whose speed is being typed, or null; the ref is set at once, so that blur after Escape is a no-op. */
  const [tempoEdit, setTempoEditState] = useState<number | null>(null);
  const tempoEditRef = useRef<number | null>(null);
  const setTempoEdit = (index: number | null) => {
    tempoEditRef.current = index;
    setTempoEditState(index);
  };
  const tempoInputRef = useRef<HTMLInputElement>(null);
  /** The lane whose label is highlighted; the key field in the toolbar shows and sets its key. */
  const [selectedLaneId, setSelectedLaneId] = useState<number | null>(null);
  const selectedLane = lanes.find((lane) => lane.id === selectedLaneId);
  const selectedLaneIdRef = useRef(selectedLaneId);
  selectedLaneIdRef.current = selectedLaneId;
  const [blocks, setBlocks] = useState(initialSheet.blocks);
  const nextBlockIdRef = useRef(initialIds.block);
  /** At most one block is highlighted; the others are drawn neutral. */
  const [highlightedId, setHighlightedId] = useState<number | null>(null);
  // The pool of ruler chains referenced by blocks. Mirrored in a ref so that pointer handlers see it at once.
  const [chains, setChains] = useState(initialSheet.chains);
  const chainsRef = useRef(initialSheet.chains);
  const nextChainIdRef = useRef(initialIds.chain);
  const updateChains = useCallback((next: PooledChain[]) => {
    chainsRef.current = next;
    setChains(next);
  }, []);

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<View>(initialState ? initialSheet.view : INITIAL_VIEW);
  /** The borders of border mode, or null while hidden; they stay where they were put when the rulers change. */
  const bordersRef = useRef<Borders | null>(null);
  const layoutRef = useRef({ rows, gutter, laneRows, tempoRow, blocks, highlightedId });
  /** The chain of the selected ruler, or undefined if none is selected. */
  const selectedChain = () => {
    const nodes = layoutRef.current.rows.map((row) => row.node);
    const selected = nodes.find((node) => node.selected);
    return selected && chainOf(nodes, selected.id);
  };
  const placementRef = useRef(placement);
  placementRef.current = placement;
  /** How a paste places a copy now: the placement, the rulers, and the selected ruler's chain (the main ruler's if none is). */
  const placementContext = (): PlacementContext => ({
    placement: placementRef.current,
    rulers: layoutRef.current.rows.map((row) => row.node),
    selected: selectedChain() ?? [],
  });
  // What c copied stays until something else is copied: a pattern of one rectangle, which the paste cursor places
  // like pattern mode's, with the current placement.
  const copiedRef = useRef<Pattern | null>(null);
  const pasteCursorRef = useRef<{ laneId: number; x: number } | null>(null);
  /**
   * Where the paste cursor puts the copy, with whether its place is free; undefined while it is hidden. A copy that
   * quantizing drops shows where it would be and is never free.
   */
  const pasteCursorSpan = () => {
    const cursor = pasteCursorRef.current;
    const copied = copiedRef.current;
    if (!cursor || !copied) return undefined;
    const { laneRows, blocks } = layoutRef.current;
    const laneRow = laneRows.find((row) => row.lane.id === cursor.laneId);
    if (!laneRow) return undefined;
    const [placed] = placeRectangles(copied, [cursor.laneId], { top: 0, x: cursor.x }, placementContext());
    if (!placed) return undefined;
    const span = { start: placed.start, end: placed.end };
    return { laneRow, placed, span, free: !placed.dropped && isFree(blocks, cursor.laneId, span) };
  };
  /**
   * Next mode's green line: at the right end of a block, or at x after an empty space; the digits typed for the
   * length of what comes next; and whether the block just put there is still having its pitch set (the line then
   * waits, and the block is highlighted as usual). Null outside next mode, or without a block to start from.
   */
  const nextRef = useRef<{ anchor: NextAnchor; digits: string; editing: boolean } | null>(null);
  /** Where the green line is; undefined while hidden, e.g. after its block has gone. */
  const nextLine = () => {
    const next = nextRef.current;
    if (!next) return undefined;
    if ('x' in next.anchor) return next.anchor;
    const { blockId } = next.anchor;
    const block = layoutRef.current.blocks.find((b) => b.id === blockId);
    const chain = block && chainsRef.current.find((entry) => entry.id === block.endChainId)?.chain;
    return block && chain && { laneId: block.laneId, x: block.end, chain };
  };
  /** The place the typed length covers after the green line, with whether it is free; undefined without one. */
  const nextCursor = () => {
    const line = nextLine();
    const intervals = Number(nextRef.current?.digits || 0);
    const chain = selectedChain();
    if (!line || !chain || !(intervals > 0) || nextRef.current?.editing) return undefined;
    const { laneRows, blocks } = layoutRef.current;
    const laneRow = laneRows.find((row) => row.lane.id === line.laneId);
    if (!laneRow) return undefined;
    const span = spanAfter(line.x, chainGrid(chain), intervals);
    return { laneRow, startChain: line.chain, chain, span, free: isFree(blocks, line.laneId, span) };
  };
  /**
   * Pattern mode's select cursor and the chosen rectangles' ids; the choice is kept when pattern mode is left, and
   * pruned to the rectangles between the borders when it is entered again.
   */
  const patternRef = useRef<{ cursor: PatternCursor | null; selection: Set<number> }>({ cursor: null, selection: new Set() });
  /** The pattern copied with c; it stays until another one is copied. */
  const copiedPatternRef = useRef<Pattern | null>(null);
  /**
   * The choices before each change of the current visit to pattern mode, for z and y. A step of x also holds the
   * rectangles it cut: undoing it puts them back, redoing it takes them out again.
   */
  const patternUndoStackRef = useRef<PatternStep[]>([]);
  const patternRedoStackRef = useRef<PatternStep[]>([]);
  /** Until this time (performance.now()), the rectangles just copied flash. */
  const patternFlashUntilRef = useRef(0);
  /**
   * What pattern mode chooses from now: the lanes top to bottom, the borders' interval (or that of all rectangles
   * without borders), the rectangles wholly in it, and the cursor, kept on a lane that is there and off a rectangle
   * that can't be chosen.
   */
  const patternChoice = () => {
    const { laneRows, blocks } = layoutRef.current;
    const laneIds = laneRows.map((row) => row.lane.id);
    const range = patternRange(bordersRef.current, blocks);
    const candidates = patternCandidates(blocks, laneIds, range);
    const state = patternRef.current;
    let cursor = state.cursor;
    if (cursor && !laneIds.includes(cursor.laneId)) cursor = null;
    const blockId = cursor?.blockId;
    if (cursor && blockId != null && !candidates.some((b) => b.id === blockId)) cursor = { ...cursor, blockId: null };
    state.cursor = cursor;
    return { laneIds, range, candidates, cursor };
  };
  /** Pattern mode's paste cursor, shown with p; null while hidden. */
  const patternPasteRef = useRef<PasteCursor | null>(null);
  /**
   * The kind of paste cursor: shown with p it pastes the whole pattern into empty space; with i it integrates, pasting
   * the pattern's rectangles whose own places are empty; with o it overwrites, deleting the rectangles in their way.
   */
  const patternPasteKindRef = useRef<PasteKind>('whole');
  /** The pastes of the current visit to pattern mode, for z and y while the paste cursor is shown. */
  const patternPasteUndoStackRef = useRef<PatternPaste[]>([]);
  const patternPasteRedoStackRef = useRef<PatternPaste[]>([]);
  /**
   * The lanes under the paste cursor, whether the space there is empty, and the rectangles it would put, each with
   * whether its own place is empty, those of them pasting puts, the blocks overwriting would delete, and the blocks
   * trimming would cut, with their pieces left; undefined while it is hidden. While integrating, the place counts as
   * free if any rectangle can be put, and only those are; while overwriting or trimming, it always is, and all of
   * them are.
   */
  const patternPastePlace = () => {
    const cursor = patternPasteRef.current;
    const pattern = copiedPatternRef.current;
    if (!cursor || !pattern) return undefined;
    const { laneRows, blocks } = layoutRef.current;
    const laneIds = laneRows.map((row) => row.lane.id);
    const lanes = pasteLanes(pattern, laneIds, cursor);
    if (!lanes) return undefined;
    const rows = laneRows.filter((row) => lanes.includes(row.lane.id));
    const kind = patternPasteKindRef.current;
    const context = placementContext();
    const rectangles =
      kind === 'integrate' || kind === 'trim'
        ? integratedRectangles(blocks, pattern, laneIds, cursor, context)
        : pastedRectangles(pattern, laneIds, cursor, context).map((r) => ({ ...r, free: true }));
    const dropped = placeRectangles(pattern, laneIds, cursor, context).filter((r) => r.dropped);
    const put = kind === 'integrate' ? rectangles.filter((r) => r.free) : rectangles;
    const free = kind === 'whole' ? pasteSpaceFree(blocks, pattern, laneIds, cursor, context) : put.length > 0;
    const overwritten = kind === 'overwrite' ? overwrittenBlocks(blocks, pattern, laneIds, cursor, context) : [];
    const trimmed = kind === 'trim' ? trimmedBlocks(blocks, pattern, laneIds, cursor, context) : [];
    const box = pasteBox(pattern, context, cursor.x);
    return { cursor, pattern, rows, free, kind, rectangles, put, overwritten, trimmed, dropped, box };
  };
  const sizeRef = useRef({ width: 0, height: 0 });
  const frameRef = useRef(0);
  /** Where the pointer is within the workspace, or null while it is outside. */
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  /**
   * What a click at this position would do in a lane's segment part: remove the set line under it, or set a line
   * on the nearest mark of the selected ruler if it is binary. Undefined outside the segment parts, or with no line to set.
   */
  const segmentTarget = (x: number, y: number) => {
    const { gutter, laneRows, rows } = layoutRef.current;
    if (x < gutter || x > sizeRef.current.width - RIGHT_GUTTER_PX) return undefined;
    const laneRow = segmentRowAt(laneRows, y);
    if (!laneRow) return undefined;
    const view = viewRef.current;
    const worldX = toWorld(view, x - gutter);
    const existing = segmentLineAt(laneRow.lane, worldX, SEGMENT_HIT_PX / view.scale);
    if (existing !== undefined) return { laneRow, x: existing, existing: true };
    const snapped = snapToSelectedMarks(rows, worldX);
    return snapped === undefined ? undefined : { laneRow, x: snapped, existing: false };
  };
  /** Like segmentTarget, in the upper part of the BPM lane. */
  const tempoLineTarget = (x: number, y: number) => {
    const { gutter, tempoRow, rows } = layoutRef.current;
    if (!tempoRow || x < gutter || x > sizeRef.current.width - RIGHT_GUTTER_PX) return undefined;
    if (y < tempoRow.segmentTop || y >= tempoRow.segmentTop + LANE_HEIGHT_PX) return undefined;
    const view = viewRef.current;
    const worldX = toWorld(view, x - gutter);
    const existing = lineAt(latestRef.current.tempo.lines, worldX, SEGMENT_HIT_PX / view.scale);
    if (existing !== undefined) return { x: existing, existing: true };
    const snapped = snapToSelectedMarks(rows, worldX);
    return snapped === undefined ? undefined : { x: snapped, existing: false };
  };
  /** The segment of the BPM lane whose speed a click at this position would set; undefined outside its lower part. */
  const tempoSpeedTarget = (x: number, y: number) => {
    const { gutter, tempoRow } = layoutRef.current;
    if (!tempoRow || x < gutter || x > sizeRef.current.width - RIGHT_GUTTER_PX) return undefined;
    if (y < tempoRow.top || y >= tempoRow.top + LANE_HEIGHT_PX) return undefined;
    const worldX = toWorld(viewRef.current, x - gutter);
    return worldX < FIRST_MARK ? undefined : tempoSegmentAt(latestRef.current.tempo, worldX);
  };
  /** Where the field for a segment's speed goes: over the visible part of the segment, at least TEMPO_INPUT_MIN_WIDTH_PX wide. */
  const tempoInputBox = (index: number, gutter: number) => {
    const { start, end } = tempoSegmentBounds(latestRef.current.tempo, index);
    const rulerWidth = Math.max(0, sizeRef.current.width - gutter - RIGHT_GUTTER_PX);
    const left = Math.max(0, toScreen(viewRef.current, start));
    const right = Math.min(rulerWidth, end === undefined ? rulerWidth : toScreen(viewRef.current, end));
    const width = Math.max(TEMPO_INPUT_MIN_WIDTH_PX, right - left);
    return { left: gutter + Math.min(left, Math.max(0, rulerWidth - width)), width };
  };
  // A restored view is kept as it was; only a fresh workspace is fitted to the first marks.
  const fittedRef = useRef(initialState !== undefined);
  /** Number of main-ruler marks the next frame zooms to fit (see showFirstMarks), or null. */
  const pendingFitRef = useRef<number | null>(null);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => {
    onChangeRef.current?.();
  }, [rulers, lanes, blocks, chains, tempo, sheetList, currentSheetId]);

  const onWorksheetsChangeRef = useRef(onWorksheetsChange);
  onWorksheetsChangeRef.current = onWorksheetsChange;
  useEffect(() => {
    onWorksheetsChangeRef.current?.(sheetList, currentSheetId);
  }, [sheetList, currentSheetId]);

  const onSelectedLaneChangeRef = useRef(onSelectedLaneChange);
  onSelectedLaneChangeRef.current = onSelectedLaneChange;
  useEffect(() => {
    onSelectedLaneChangeRef.current?.(selectedLane);
  }, [selectedLane]);

  const highlightedBlock = blocks.find((block) => block.id === highlightedId);
  const highlightedLane = highlightedBlock && lanes.find((lane) => lane.id === highlightedBlock.laneId);
  const onHighlightedBlockChangeRef = useRef(onHighlightedBlockChange);
  onHighlightedBlockChangeRef.current = onHighlightedBlockChange;
  useEffect(() => {
    onHighlightedBlockChangeRef.current?.(highlightedBlock, highlightedLane);
  }, [highlightedBlock, highlightedLane]);

  // A block sounds in its lane's sound while the left button holds it down, and while the wheel is rolled over
  // it, until the wheel has been still for WHEEL_SOUND_HOLD_MS.
  const synthRef = useRef<Synth>();
  const auditionRef = useRef<{ blockId: number; pressed: boolean; wheelTimer: number } | null>(null);
  const latestRef = useRef({ blocks, lanes, rulers, tempo });
  latestRef.current = { blocks, lanes, rulers, tempo };
  const soundBlock = useCallback((blockId: number) => {
    const { blocks, lanes } = latestRef.current;
    const block = blocks.find((b) => b.id === blockId);
    const lane = block && lanes.find((l) => l.id === block.laneId);
    if (!block || !lane) {
      synthRef.current?.stop(AUDITION_VOICE);
      return;
    }
    synthRef.current ??= new Synth();
    // A voice sings the block's text over the time the block takes at the current speeds.
    const seconds = secondsBetween(currentTempo(), block.start, block.end);
    synthRef.current.play(AUDITION_VOICE, { ...block, sound: lane.sound, volume: lane.volume, seconds });
  }, []);
  const stopAudition = useCallback(() => {
    window.clearTimeout(auditionRef.current?.wheelTimer);
    auditionRef.current = null;
    synthRef.current?.stop(AUDITION_VOICE);
  }, []);
  const startAudition = useCallback(
    (blockId: number, how: 'press' | 'wheel') => {
      const current = auditionRef.current;
      window.clearTimeout(current?.wheelTimer);
      const pressed = how === 'press' || (current?.pressed === true && current.blockId === blockId);
      const wheelTimer = how === 'wheel' && !pressed ? window.setTimeout(stopAudition, WHEEL_SOUND_HOLD_MS) : 0;
      auditionRef.current = { blockId, pressed, wheelTimer };
      soundBlock(blockId);
    },
    [soundBlock, stopAudition],
  );
  const endPress = useCallback(() => {
    if (auditionRef.current?.pressed) stopAudition();
  }, [stopAudition]);

  // The sounding note follows changes to its block's pitch and its lane's sound; it stops if the block goes away.
  useEffect(() => {
    if (auditionRef.current) soundBlock(auditionRef.current.blockId);
  }, [blocks, lanes, soundBlock]);

  // While playing, the cursor sits at main-ruler position x and the blocks in `voices` are sounding.
  const playbackRef = useRef<{ x: number; lastTime: number | null; frame: number; voices: Set<number> } | null>(null);
  const bpmRef = useRef(bpm);
  bpmRef.current = bpm;
  /** The speed and its changes as the BPM lane sets them, with the BPM of the tool bar as the default. */
  const currentTempo = () => tempoChanges(latestRef.current.tempo, bpmRef.current);
  const loopRef = useRef(loop);
  loopRef.current = loop;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  /** Where transport mode resumes playback after stopping; drawn as a dashed cursor while stopped. */
  const playheadRef = useRef<number | null>(null);
  const onPlayingChangeRef = useRef(onPlayingChange);
  onPlayingChangeRef.current = onPlayingChange;

  useEffect(
    () => () => {
      cancelAnimationFrame(playbackRef.current?.frame ?? 0);
      playbackRef.current = null;
      stopAudition();
      synthRef.current?.close();
      synthRef.current = undefined;
    },
    [stopAudition],
  );

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const { width, height } = sizeRef.current;
    const { rows, gutter, laneRows, blocks, highlightedId } = layoutRef.current;
    const rulerWidth = Math.max(0, width - gutter - RIGHT_GUTTER_PX);
    // Fitted here rather than in showFirstMarks, so that the gutter is that of the rulers now shown.
    if (pendingFitRef.current !== null && rulerWidth > 0) {
      viewRef.current = fitFirstMarks(pendingFitRef.current, rulerWidth);
      pendingFitRef.current = null;
      onChangeRef.current?.();
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const ink = getComputedStyle(canvas).color;
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineWidth = 1;

    // Rulers are drawn between the label margin on the left and the button margin on the right.
    ctx.save();
    ctx.beginPath();
    ctx.rect(gutter, 0, rulerWidth, height);
    ctx.clip();
    ctx.translate(gutter, 0);
    const highlight = getComputedStyle(canvas).getPropertyValue('--selected').trim() || ink;
    // Sub-rulers dividing the main ruler's intervals in halves, quarters, … stand out by a lighter background.
    const binaryFill = getComputedStyle(canvas).getPropertyValue('--binary-ruler-fill').trim();
    if (binaryFill) {
      ctx.fillStyle = binaryFill;
      for (const row of rows) {
        if (isBinaryRuler(row)) ctx.fillRect(0, row.top, rulerWidth, row.bottom - row.top);
      }
      ctx.fillStyle = ink;
    }
    for (const row of rows) {
      if (row.node.parentId === null) {
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1;
        drawMainRuler(ctx, viewRef.current, rulerWidth, row.baselineY);
        continue;
      }
      ctx.strokeStyle = row.node.selected ? highlight : ink;
      ctx.lineWidth = row.node.selected ? SELECTED_LINE_WIDTH : 1;
      drawSubRuler(ctx, viewRef.current, rulerWidth, { ...row, groupSize: row.node.ratio.m });
    }
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1;
    ctx.fillStyle = getComputedStyle(canvas).getPropertyValue('--lane-fill').trim() || 'transparent';
    for (const { top, segmentTop } of laneRows) {
      const laneTop = segmentTop ?? top;
      drawLane(ctx, viewRef.current, rulerWidth, laneTop, top + LANE_HEIGHT_PX - laneTop);
    }
    const { tempoRow } = layoutRef.current;
    if (tempoRow) drawLane(ctx, viewRef.current, rulerWidth, tempoRow.segmentTop, 2 * LANE_HEIGHT_PX);

    const style = getComputedStyle(canvas);
    // With segmentation on, a thin line parts each lane's segment lines (above) from its blocks (below). The line
    // a click would set is drawn muted under the pointer; a set line under the pointer, which a click removes, in
    // the highlight colour.
    const pointer = pointerRef.current;
    const target = pointer ? segmentTarget(pointer.x, pointer.y) : undefined;
    const thinColor = style.getPropertyValue('--line').trim() || ink;
    const laneLeft = Math.max(0, Math.round(toScreen(viewRef.current, FIRST_MARK)) + 0.5);
    const lineX = (worldX: number) => Math.round(toScreen(viewRef.current, worldX)) + 0.5;
    /**
     * The segment lines in the part from segmentTop to top, with each segment's length, and the line under the
     * pointer, if any.
     */
    const drawSegmentPart = (lines: number[], segmentTop: number, top: number, hovered: { x: number; existing: boolean } | undefined) => {
      ctx.lineWidth = 1;
      ctx.strokeStyle = thinColor;
      ctx.beginPath();
      ctx.moveTo(laneLeft, top + 0.5);
      ctx.lineTo(rulerWidth, top + 0.5);
      ctx.stroke();
      const lineTop = segmentTop + SEGMENT_LINE_INSET_PX;
      const lineBottom = top - SEGMENT_LINE_INSET_PX;
      ctx.strokeStyle = ink;
      ctx.beginPath();
      for (const line of lines) {
        const x = lineX(line);
        if (x < -1 || x > rulerWidth + 1 || (hovered?.existing && hovered.x === line)) continue;
        ctx.moveTo(x, lineTop);
        ctx.lineTo(x, lineBottom);
      }
      ctx.stroke();
      // Each segment shows its length in main-ruler intervals, e.g. "3/8"; the first one starts at the lane's left border.
      ctx.save();
      ctx.font = SEGMENT_LABEL_FONT;
      ctx.fillStyle = ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const bounds = [FIRST_MARK, ...lines];
      for (let i = 1; i < bounds.length; i++) {
        const left = lineX(bounds[i - 1]);
        const right = lineX(bounds[i]);
        if (right <= left || right < 0 || left > rulerWidth) continue;
        const label = formatSegmentLength(bounds[i - 1], bounds[i]);
        if (ctx.measureText(label).width + 2 * SEGMENT_LABEL_PADDING_PX > right - left) continue;
        ctx.fillText(label, (left + right) / 2, segmentTop + LANE_HEIGHT_PX / 2);
      }
      ctx.restore();
      if (hovered) {
        ctx.strokeStyle = hovered.existing ? highlight : style.getPropertyValue('--muted').trim() || ink;
        ctx.lineWidth = hovered.existing ? SELECTED_LINE_WIDTH : 1;
        const x = Math.round(toScreen(viewRef.current, hovered.x)) + (ctx.lineWidth % 2) / 2;
        ctx.beginPath();
        ctx.moveTo(x, lineTop);
        ctx.lineTo(x, lineBottom);
        ctx.stroke();
      }
    };
    for (const { lane, top, segmentTop } of laneRows) {
      if (segmentTop === null) continue;
      drawSegmentPart(lane.segments, segmentTop, top, target?.laneRow.lane.id === lane.id ? target : undefined);
    }
    // The BPM lane: its segment lines on top, below them each segment's speed, the default ones muted. The segment
    // being typed shows the field instead, which follows the view.
    if (tempoRow) {
      const { lines, bpms } = latestRef.current.tempo;
      drawSegmentPart(lines, tempoRow.segmentTop, tempoRow.top, pointer ? tempoLineTarget(pointer.x, pointer.y) : undefined);
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const muted = style.getPropertyValue('--muted').trim() || ink;
      const bounds = [FIRST_MARK, ...lines];
      bpms.forEach((own, i) => {
        if (i === tempoEditRef.current) return;
        const left = Math.max(0, laneLeft, lineX(bounds[i]));
        const right = Math.min(rulerWidth, i + 1 < bounds.length ? lineX(bounds[i + 1]) : rulerWidth);
        const label = String(own ?? bpmRef.current);
        ctx.font = own === null ? TEMPO_FONT : OWN_TEMPO_FONT;
        ctx.fillStyle = own === null ? muted : ink;
        if (ctx.measureText(label).width + 2 * SEGMENT_LABEL_PADDING_PX > right - left) return;
        ctx.fillText(label, (left + right) / 2, tempoRow.top + LANE_HEIGHT_PX / 2);
      });
      ctx.restore();
      const input = tempoInputRef.current;
      if (input && tempoEditRef.current !== null) {
        const box = tempoInputBox(tempoEditRef.current, gutter);
        input.style.left = `${box.left}px`;
        input.style.width = `${box.width}px`;
      }
    }
    const blockFill = style.getPropertyValue('--block-fill').trim() || ink;
    const blockStroke = style.getPropertyValue('--block-stroke').trim() || ink;
    const highlightFill = style.getPropertyValue('--block-highlight-fill').trim() || highlight;
    // In next mode the green line takes the place of the highlight, except while a new block gets its pitch.
    const line = nextLine();
    const hideHighlight = line !== undefined && !nextRef.current?.editing;
    // In pattern mode the select cursor takes the place of the highlight: its lane is shaded and its block outlined.
    // Chosen blocks have their own colours; blocks that can't be chosen are faded.
    const pattern = modeRef.current === 'pattern' ? patternChoice() : undefined;
    const candidateIds = new Set(pattern?.candidates.map((b) => b.id));
    const cursorRow = pattern?.cursor && laneRows.find((row) => row.lane.id === pattern.cursor!.laneId);
    if (cursorRow) {
      ctx.fillStyle = style.getPropertyValue('--pattern-lane-fill').trim() || 'transparent';
      ctx.fillRect(laneLeft - 0.5, cursorRow.top, Math.max(0, rulerWidth - laneLeft), LANE_HEIGHT_PX);
    }
    const chosenFill = style.getPropertyValue('--pattern-chosen-fill').trim() || highlightFill;
    const chosenStroke = style.getPropertyValue('--pattern-chosen-stroke').trim() || highlight;
    const flashing = performance.now() < patternFlashUntilRef.current;
    for (const { lane, top } of laneRows) {
      for (const block of blocks) {
        if (block.laneId !== lane.id) continue;
        if (pattern) {
          const candidate = candidateIds.has(block.id);
          const chosen = candidate && patternRef.current.selection.has(block.id);
          const underCursor = block.id === pattern.cursor?.blockId;
          ctx.fillStyle = chosen ? (flashing ? chosenStroke : chosenFill) : underCursor ? highlightFill : blockFill;
          ctx.strokeStyle = underCursor ? highlight : chosen ? chosenStroke : blockStroke;
          ctx.lineWidth = underCursor || chosen ? SELECTED_LINE_WIDTH : 1;
          ctx.globalAlpha = candidate ? 1 : PATTERN_FADED_ALPHA;
        } else {
          const highlighted = block.id === highlightedId && !hideHighlight;
          ctx.fillStyle = highlighted ? highlightFill : blockFill;
          ctx.strokeStyle = highlighted ? highlight : blockStroke;
          ctx.lineWidth = highlighted ? SELECTED_LINE_WIDTH : 1;
        }
        drawBlock(ctx, viewRef.current, top, LANE_HEIGHT_PX, block.start, block.end, noteName(block.pitch, lane.sound, lane.key, block.text, block.chord, block.lyric), ink);
        ctx.globalAlpha = 1;
      }
    }

    // The paste cursor shades a free place green and a place over blocks red.
    // So does next mode's cursor, showing the length typed after the green line.
    for (const place of [pasteCursorSpan(), nextCursor()]) {
      if (!place) continue;
      ctx.fillStyle = style.getPropertyValue(place.free ? '--paste-free-fill' : '--paste-taken-fill').trim() || 'transparent';
      ctx.strokeStyle = style.getPropertyValue(place.free ? '--border-line' : '--cursor').trim() || ink;
      ctx.lineWidth = SELECTED_LINE_WIDTH;
      drawBlock(ctx, viewRef.current, place.laneRow.top, LANE_HEIGHT_PX, place.span.start, place.span.end, '', ink);
    }
    // Pattern mode's paste cursor covers the pattern's lanes over its width, green if empty, red if not; the
    // rectangles it would put are outlined in it. The integrating and overwriting ones are only outlined, dashed,
    // and colour each rectangle instead: green where it goes, red where it overlaps a rectangle, which when
    // overwriting is the existing rectangle, as that is deleted.
    const pastePlace = patternPastePlace();
    if (pastePlace) {
      const { rows, free, kind, rectangles, overwritten, dropped, box } = pastePlace;
      const integrate = kind !== 'whole';
      const colours = (ok: boolean) => {
        ctx.fillStyle = style.getPropertyValue(ok ? '--paste-free-fill' : '--paste-taken-fill').trim() || 'transparent';
        ctx.strokeStyle = style.getPropertyValue(ok ? '--border-line' : '--cursor').trim() || ink;
      };
      colours(free);
      if (integrate) {
        ctx.fillStyle = 'transparent';
        ctx.strokeStyle = ink;
        ctx.setLineDash([6, 4]);
      }
      ctx.lineWidth = SELECTED_LINE_WIDTH;
      for (const row of rows) drawBlock(ctx, viewRef.current, row.top, LANE_HEIGHT_PX, box.start, box.end, '', ink);
      ctx.fillStyle = 'transparent';
      ctx.lineWidth = 1;
      ctx.setLineDash(integrate ? [] : [3, 3]);
      colours(false);
      for (const b of overwritten) {
        const row = rows.find((candidate) => candidate.lane.id === b.laneId);
        if (row) drawBlock(ctx, viewRef.current, row.top, LANE_HEIGHT_PX, b.start, b.end, '', ink);
      }
      for (const r of rectangles) {
        const row = rows.find((candidate) => candidate.lane.id === r.laneId);
        if (integrate) colours(r.free);
        if (row) drawBlock(ctx, viewRef.current, row.top, LANE_HEIGHT_PX, r.start, r.end, '', ink);
      }
      // Rectangles that quantizing drops are outlined faintly where they would have been.
      ctx.strokeStyle = style.getPropertyValue('--muted').trim() || ink;
      ctx.setLineDash([2, 3]);
      for (const r of dropped) {
        const row = rows.find((candidate) => candidate.lane.id === r.laneId);
        if (row) drawBlock(ctx, viewRef.current, row.top, LANE_HEIGHT_PX, r.start, r.end, '', ink);
      }
      ctx.setLineDash([]);
    }
    const lineRow = hideHighlight ?laneRows.find((row) => row.lane.id === line.laneId) : undefined;
    if (lineRow) {
      const x = Math.round(toScreen(viewRef.current, line!.x)) + (NEXT_LINE_WIDTH % 2) / 2;
      ctx.strokeStyle = style.getPropertyValue('--border-line').trim() || 'green';
      ctx.lineWidth = NEXT_LINE_WIDTH;
      ctx.beginPath();
      ctx.moveTo(x, lineRow.top - NEXT_LINE_OVERHANG_PX);
      ctx.lineTo(x, lineRow.top + LANE_HEIGHT_PX + NEXT_LINE_OVERHANG_PX);
      ctx.stroke();
    }

    // The borders run across the rulers and the lanes.
    const borders = bordersRef.current;
    if (borders) {
      const { left, right } = borders;
      ctx.strokeStyle = style.getPropertyValue('--border-line').trim() || 'green';
      ctx.lineWidth = BORDER_LINE_WIDTH;
      ctx.beginPath();
      for (const worldX of [left, right]) {
        const x = Math.round(toScreen(viewRef.current, worldX)) + (BORDER_LINE_WIDTH % 2) / 2;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
      ctx.stroke();
    }

    // The playback cursor runs across the rulers and the lanes; a stopped playhead is dashed.
    const cursorX = playbackRef.current?.x ?? playheadRef.current;
    if (cursorX !== null) {
      const x = Math.round(toScreen(viewRef.current, cursorX)) + (CURSOR_LINE_WIDTH % 2) / 2;
      ctx.strokeStyle = style.getPropertyValue('--cursor').trim() || 'red';
      ctx.lineWidth = CURSOR_LINE_WIDTH;
      if (!playbackRef.current) ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }, []);

  // Coalesces all input events of one frame into a single redraw.
  const requestDraw = useCallback(() => {
    if (frameRef.current) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      draw();
    });
  }, [draw]);

  /** Stops the cursor. Drums still ringing are cut short, unless playback stops because the last block has ended. */
  const stopPlayback = useCallback((letRing = false) => {
    const playback = playbackRef.current;
    if (!playback) return;
    cancelAnimationFrame(playback.frame);
    for (const id of playback.voices) synthRef.current?.stop(id);
    if (!letRing) synthRef.current?.silenceDrums();
    playbackRef.current = null;
    requestDraw();
    onPlayingChangeRef.current?.(false);
  }, [requestDraw]);

  /**
   * Moves the cursor from x to the right at the speeds of the BPM lane, sounding every block under it, until the end of
   * the region: by default the end of the last block. With Loop on, it then starts again at the region's
   * start (by default where it started). When the cursor runs off the right edge, the view pages on so that it
   * is at the left. The region is read again every frame, so it follows e.g. moving borders.
   */
  const startPlayback = useCallback(
    (fromMark: number, region?: PlaybackRegion) => {
      stopPlayback();
      const { start, end: regionEnd } = region ?? {
        start: () => fromMark,
        end: () => playbackEnd(latestRef.current.blocks),
      };
      const end = regionEnd();
      if (end === undefined || fromMark >= end) return false;
      playheadRef.current = null;
      // A block played with i in content mode makes way for the playback.
      stopAudition();
      // Waking the audio up now, during the click, lets the notes started from animation frames be heard.
      (synthRef.current ??= new Synth()).resume();

      const rulerWidth = () => sizeRef.current.width - layoutRef.current.gutter - RIGHT_GUTTER_PX;
      const startX = toScreen(viewRef.current, fromMark);
      if (startX < 0 || startX > rulerWidth()) viewRef.current = scrollToMark(viewRef.current, fromMark);

      const playback = { x: fromMark, lastTime: null as number | null, frame: 0, voices: new Set<number>() };
      playbackRef.current = playback;
      const step = (time: number) => {
        if (playbackRef.current !== playback) return;
        const previousX = playback.x;
        if (playback.lastTime !== null) {
          const seconds = Math.min(time - playback.lastTime, MAX_FRAME_MS) / 1000;
          playback.x = advance(currentTempo(), playback.x, seconds);
        }
        playback.lastTime = time;

        const { blocks, lanes } = latestRef.current;
        const end = regionEnd();
        if (end !== undefined && playback.x >= end && loopRef.current && start() < end) {
          // Every note starts afresh at the start of the loop.
          for (const id of playback.voices) synthRef.current?.stop(id);
          playback.voices = new Set();
          playback.x = start();
          const startX = toScreen(viewRef.current, playback.x);
          if (startX < 0 || startX > rulerWidth()) viewRef.current = scrollToMark(viewRef.current, playback.x);
        } else if (end === undefined || playback.x >= end) {
          stopPlayback(true);
          return;
        }
        const synth = (synthRef.current ??= new Synth());
        const sounding = new Set<number>();
        const changes = currentTempo();
        for (const block of blocksUnder(blocks, playback.x)) {
          const lane = lanes.find((l) => l.id === block.laneId);
          if (!lane) continue;
          sounding.add(block.id);
          const seconds = secondsBetween(changes, playback.x, block.end);
          synth.play(block.id, { ...block, sound: lane.sound, volume: lane.volume, seconds });
        }
        for (const id of playback.voices) if (!sounding.has(id)) synth.stop(id);
        playback.voices = sounding;

        // Only crossing the right edge pages on, so the user can still scroll elsewhere while it plays.
        const width = rulerWidth();
        if (toScreen(viewRef.current, previousX) <= width && toScreen(viewRef.current, playback.x) > width) {
          viewRef.current = scrollToMark(viewRef.current, playback.x);
        }
        draw();
        playback.frame = requestAnimationFrame(step);
      };
      playback.frame = requestAnimationFrame(step);
      onPlayingChangeRef.current?.(true);
      return true;
    },
    [draw, stopPlayback, stopAudition],
  );

  useEffect(() => {
    layoutRef.current = { rows, gutter, laneRows, tempoRow, blocks, highlightedId };
    requestDraw();
  }, [rows, gutter, laneRows, tempoRow, blocks, highlightedId, requestDraw]);
  // The BPM lane shows the speeds, the default among them.
  useEffect(() => requestDraw(), [tempo, bpm, tempoEdit, requestDraw]);

  // Lane and ruler removals, block deletions and pastes can be undone and redone, each in their own mode (pastes
  // while the paste cursor is shown, deletions while it is hidden); resizes can be undone while in extension mode.
  // Nothing else is recorded.
  const undoStackRef = useRef<LaneRemoval[]>([]);
  const redoStackRef = useRef<LaneRemoval[]>([]);
  const rulerUndoStackRef = useRef<RulerRemoval[]>([]);
  const rulerRedoStackRef = useRef<RulerRemoval[]>([]);
  /** The edges of each block before each resize of the current visit to extension mode, last one last. */
  const extensionUndoStackRef = useRef<(Pick<Block, 'id' | 'start' | 'end'> & { startChain: PooledChain; endChain: PooledChain })[]>([]);
  /** Deleted blocks, each with the pooled chain that left the pool with it, if it was the chain's last block. */
  const deletionUndoStackRef = useRef<BlockDeletion[]>([]);
  const deletionRedoStackRef = useRef<BlockDeletion[]>([]);
  /** The ids of pasted blocks; undoing a paste takes the block out again, to be put back by redo. */
  const pasteUndoStackRef = useRef<number[]>([]);
  const pasteRedoStackRef = useRef<BlockDeletion[]>([]);
  /** A sub-ruler derived from the keyboard, whose ratio label takes the focus when it appears. */
  const [focusRatioId, setFocusRatioId] = useState<number | null>(null);

  // Worksheets. The current one lives in the state and refs above; the others in their sessions. Until the render
  // after a worksheet was brought in (or the lanes changed in all of them), the state still shows what was there
  // before, so the sessions are the truth and the current one's is not overwritten from the state.
  const sessionStaleRef = useRef(false);
  const [sheetVersion, setSheetVersion] = useState(0);
  useEffect(() => {
    sessionStaleRef.current = false;
  }, [sheetVersion]);

  const setSheets = (list: WorksheetEntry[]) => {
    sheetListRef.current = list;
    setSheetList(list);
  };

  /** Brings the current worksheet's session up to date with the state. */
  const flushSheet = () => {
    if (sessionStaleRef.current) return;
    const id = currentSheetIdRef.current;
    const { rulers, lanes, blocks } = latestRef.current;
    sessionsRef.current.set(id, {
      sheet: {
        id,
        name: sheetListRef.current.find((entry) => entry.id === id)?.name ?? '',
        rulers,
        blocks,
        chains: chainsRef.current,
        segments: segmentsOf(lanes),
        tempo: latestRef.current.tempo,
        view: viewRef.current,
      },
      highlightedId: layoutRef.current.highlightedId,
      borders: bordersRef.current,
      playhead: playheadRef.current,
      patternSelection: patternRef.current.selection,
      rulerUndo: rulerUndoStackRef.current,
      rulerRedo: rulerRedoStackRef.current,
      deletionUndo: deletionUndoStackRef.current,
      deletionRedo: deletionRedoStackRef.current,
      pasteUndo: pasteUndoStackRef.current,
      pasteRedo: pasteRedoStackRef.current,
    });
  };

  /** All worksheets in order, the current one up to date, with their names. */
  const allSheets = (): Worksheet[] => {
    flushSheet();
    return sheetListRef.current.map(({ id, name }) => ({ ...sessionsRef.current.get(id)!.sheet, name }));
  };

  /** Shows a worksheet from its session, with the given lanes; playback stops. */
  const bringIn = (session: SheetSession, lanes: StoredLane[]) => {
    stopPlayback();
    stopAudition();
    sessionStaleRef.current = true;
    setSheetVersion((version) => version + 1);
    const { sheet } = session;
    currentSheetIdRef.current = sheet.id;
    setCurrentSheetId(sheet.id);
    setRulers(sheet.rulers);
    setLanes(withSegments(lanes, sheet.segments));
    setTempo(sheet.tempo);
    setTempoEdit(null);
    setBlocks(sheet.blocks);
    updateChains(sheet.chains);
    setHighlightedId(session.highlightedId);
    viewRef.current = sheet.view;
    bordersRef.current = session.borders;
    playheadRef.current = session.playhead;
    patternRef.current = { cursor: null, selection: session.patternSelection };
    rulerUndoStackRef.current = session.rulerUndo;
    rulerRedoStackRef.current = session.rulerRedo;
    deletionUndoStackRef.current = session.deletionUndo;
    deletionRedoStackRef.current = session.deletionRedo;
    pasteUndoStackRef.current = session.pasteUndo;
    pasteRedoStackRef.current = session.pasteRedo;
    // What only lasts while in a mode starts afresh.
    setFocusRatioId(null);
    extensionUndoStackRef.current = [];
    pasteCursorRef.current = null;
    nextRef.current = null;
    nextUndoStackRef.current = [];
    nextRedoStackRef.current = [];
    patternUndoStackRef.current = [];
    patternRedoStackRef.current = [];
    patternPasteRef.current = null;
    patternPasteUndoStackRef.current = [];
    patternPasteRedoStackRef.current = [];
    requestDraw();
  };

  const switchSheet = (id: number) => {
    const session = sessionsRef.current.get(id);
    if (id === currentSheetIdRef.current || !session) return;
    const lanes = storedLanes(latestRef.current.lanes);
    flushSheet();
    bringIn(session, lanes);
  };

  /** Puts a new worksheet after the current one and shows it. */
  const insertSheet = (session: SheetSession) => {
    const lanes = storedLanes(latestRef.current.lanes);
    flushSheet();
    sessionsRef.current.set(session.sheet.id, session);
    const list = [...sheetListRef.current];
    const index = list.findIndex((entry) => entry.id === currentSheetIdRef.current);
    list.splice(index + 1, 0, { id: session.sheet.id, name: session.sheet.name });
    setSheets(list);
    bringIn(session, lanes);
  };

  const newSheet = () => {
    const name = newWorksheetName(sheetListRef.current.map((entry) => entry.name));
    insertSheet(freshSession(emptyWorksheet(nextSheetIdRef.current++, name, viewRef.current)));
  };

  const copySheet = () => {
    flushSheet();
    const current = sessionsRef.current.get(currentSheetIdRef.current)!;
    const name = sheetListRef.current.find((entry) => entry.id === current.sheet.id)?.name ?? '';
    const copy = copyWorksheet(current.sheet, nextSheetIdRef.current++, copyName(name), nextBlockIdRef.current);
    nextBlockIdRef.current = copy.nextBlockId;
    insertSheet(freshSession(copy.sheet, current.borders));
  };

  const deleteSheet = (): boolean => {
    const list = sheetListRef.current;
    if (list.length <= 1) return false;
    const index = list.findIndex((entry) => entry.id === currentSheetIdRef.current);
    const lanes = storedLanes(latestRef.current.lanes);
    sessionsRef.current.delete(currentSheetIdRef.current);
    const rest = list.filter((_, i) => i !== index);
    setSheets(rest);
    bringIn(sessionsRef.current.get((rest[index] ?? rest[index - 1]).id)!, lanes);
    return true;
  };

  const renameSheet = (name: string) => {
    setSheets(sheetListRef.current.map((entry) => (entry.id === currentSheetIdRef.current ? { ...entry, name } : entry)));
  };

  /** The lanes and every worksheet, for lane commands, which work on all of them. */
  const currentLaneWork = (): LaneWork<Worksheet> => ({ lanes: storedLanes(latestRef.current.lanes), sheets: allSheets() });
  /** Takes over the lanes and worksheets after a lane command; highlights on rectangles that went are dropped. */
  const applyLaneWork = (work: LaneWork<Worksheet>) => {
    for (const sheet of work.sheets) {
      const session = sessionsRef.current.get(sheet.id)!;
      session.sheet = sheet;
      if (!sheet.blocks.some((block) => block.id === session.highlightedId)) session.highlightedId = null;
    }
    const current = sessionsRef.current.get(currentSheetIdRef.current)!;
    sessionStaleRef.current = true;
    setSheetVersion((version) => version + 1);
    setLanes(withSegments(work.lanes, current.sheet.segments));
    setBlocks(current.sheet.blocks);
    updateChains(current.sheet.chains);
    setHighlightedId(current.highlightedId);
  };
  /** Removes a lane in all worksheets, recording the removal for undo; returns false if there is no such lane. */
  const removeLaneById = (id: number): boolean => {
    const result = removeLane(currentLaneWork(), id);
    if (!result) return false;
    const { work, removal } = result;
    applyLaneWork(work);
    setSelectedLaneId(laneAfterRemoval(work.lanes, removal.index));
    undoStackRef.current.push(removal);
    return true;
  };

  const addNewLane = () => {
    const number = ++lanesCreatedRef.current;
    const id = nextIdRef.current++;
    setLanes((current) => addLane(current, id, number));
    setSelectedLaneId(id);
  };

  const laneCommand = (command: Command) => {
    const { lanes } = latestRef.current;
    const id = selectedLaneIdRef.current;
    switch (command.action) {
      case 'create':
        return addNewLane();
      case 'select':
        return setSelectedLaneId(neighbourLane(lanes, id, command.offset));
      case 'move':
        if (id !== null) setLanes((current) => moveLane(current, id, command.offset));
        return;
      case 'remove':
        if (id !== null && removeLaneById(id)) redoStackRef.current = [];
        return;
      case 'undo': {
        const removal = undoStackRef.current.pop();
        if (!removal) return;
        applyLaneWork(restoreLane(currentLaneWork(), removal));
        setSelectedLaneId(removal.lane.id);
        redoStackRef.current.push(removal);
        return;
      }
      case 'redo': {
        const removal = redoStackRef.current.pop();
        if (removal) removeLaneById(removal.lane.id);
        return;
      }
    }
  };

  /**
   * Removes a sub-ruler tree, recording the removal for undo; returns false if there is no such ruler. If the selected
   * ruler goes with it, the one that moves up into its place is selected, else the one above.
   */
  const removeRulerById = (id: number): boolean => {
    const result = removeRulerTree(latestRef.current.rulers, id);
    if (!result) return false;
    const selectedGone = result.removal.nodes.some((node) => node.selected);
    const next = selectedGone ? rulerAfterRemoval(result.rulers, result.removal) : null;
    setRulers(next === null ? result.rulers : selectRuler(result.rulers, next));
    rulerUndoStackRef.current.push(result.removal);
    return true;
  };

  /** Removes a sub-ruler tree as a new action, which can be undone and makes what was undone before final. */
  const removeRulerAction = (id: number) => {
    if (removeRulerById(id)) rulerRedoStackRef.current = [];
  };

  /** The selected sub-ruler's marks, or undefined if none is selected. */
  const selectedRulerRow = () => layoutRef.current.rows.find((row) => row.node.selected);

  const borderCommand = (command: Command) => {
    const row = selectedRulerRow();
    const borders = bordersRef.current;
    if (command.action === 'hide') bordersRef.current = null;
    else if (command.action === 'border' && row && borders) {
      bordersRef.current = moveBorder(borders, row, command.side, command.offset);
    }
    requestDraw();
  };

  /** Where transport mode starts: the left border if the borders are visible, else mark 1 of the main ruler. */
  const transportStart = () => bordersRef.current?.left ?? FIRST_MARK;
  /** Where transport mode ends: the right border if the borders are visible, else the end of the last block. */
  const transportEnd = () => bordersRef.current?.right ?? playbackEnd(latestRef.current.blocks);

  const transportCommand = (command: Command) => {
    const playback = playbackRef.current;
    switch (command.action) {
      case 'play': {
        if (playback) return;
        const start = transportStart();
        const end = transportEnd();
        startPlayback(resumePosition(playheadRef.current, start, end), { start: transportStart, end: transportEnd });
        return;
      }
      case 'stop':
        if (!playback) return;
        stopPlayback();
        playheadRef.current = playback.x;
        requestDraw();
        return;
      case 'reset': {
        const start = transportStart();
        if (playback) {
          for (const id of playback.voices) synthRef.current?.stop(id);
          playback.voices = new Set();
          playback.x = start;
        } else {
          playheadRef.current = start;
        }
        const x = toScreen(viewRef.current, start);
        const width = sizeRef.current.width - layoutRef.current.gutter - RIGHT_GUTTER_PX;
        if (x < 0 || x > width) viewRef.current = scrollToMark(viewRef.current, start);
        requestDraw();
        return;
      }
    }
  };

  /** The id of the chain in the pool, pooling a copy of it if it is new. */
  const poolChain = (chain: RulerChain): number => {
    const pooled = findChain(chainsRef.current, chain);
    if (pooled) return pooled.id;
    const id = nextChainIdRef.current++;
    updateChains([...chainsRef.current, { id, chain: structuredClone(chain) }]);
    return id;
  };

  /** Adds a block whose edges lie on lines of the rulers the chains describe; returns its id. */
  const addBlock = (
    laneId: number,
    span: { start: number; end: number },
    startChain: RulerChain,
    endChain: RulerChain,
    { pitch, text, lyric, chord }: BlockContent,
  ) => {
    const startChainId = poolChain(startChain);
    const endChainId = poolChain(endChain);
    const id = nextBlockIdRef.current++;
    setBlocks((current) => [...current, { id, laneId, ...span, startChainId, endChainId, pitch, text, lyric, chord }]);
    return id;
  };

  /** Scrolls world x to the left end of the view, unless it is in view already. */
  const scrollIntoView = (worldX: number) => {
    const x = toScreen(viewRef.current, worldX);
    const width = sizeRef.current.width - layoutRef.current.gutter - RIGHT_GUTTER_PX;
    if (x >= 0 && x <= width) return;
    viewRef.current = scrollToMark(viewRef.current, worldX);
    requestDraw();
  };

  /** Moves the paste cursor to its previous or next place (see cursorGrid), or to the lane below or above. */
  const movePasteCursor = (direction: Direction) => {
    const cursor = pasteCursorRef.current;
    if (!cursor) return;
    if (direction === 'up' || direction === 'down') {
      const laneId = neighbourLane(latestRef.current.lanes, cursor.laneId, direction === 'down' ? 1 : -1);
      if (laneId !== null) pasteCursorRef.current = { ...cursor, laneId };
    } else {
      const copied = copiedRef.current;
      if (!copied) return;
      const x = neighbourMark(cursorGrid(copied, placementContext()), cursor.x, direction === 'left' ? -1 : 1);
      if (x === undefined) return;
      pasteCursorRef.current = { ...cursor, x };
      scrollIntoView(x);
    }
    requestDraw();
  };

  /**
   * Copies, shows the paste cursor and pastes; undoes or redoes block deletions; or moves the highlight to the
   * neighbouring block, scrolling it into view if it starts outside it. With nothing highlighted, the highlight
   * goes to the block in view nearest the middle of the view instead. While the paste cursor is shown, it moves
   * instead of the highlight.
   */
  const depecheCommand = (command: Command) => {
    if (command.action === 'copy') {
      const { blocks, highlightedId } = layoutRef.current;
      const block = blocks.find((b) => b.id === highlightedId);
      const copied = block && copyPattern([block], new Set([block.id]), [block.laneId], chainsRef.current, block);
      if (!copied) return;
      copiedRef.current = copied;
      // A paste cursor already shown moves to a place for the new copy.
      const cursor = pasteCursorRef.current;
      if (cursor) pasteCursorRef.current = { ...cursor, x: firstCursorX(copied, placementContext(), cursor.x) };
      requestDraw();
      return;
    }
    if (command.action === 'cursor') {
      // The cursor starts on the highlighted block, or on the top lane at the left of the view.
      if (pasteCursorRef.current) {
        pasteCursorRef.current = null;
      } else if (copiedRef.current) {
        const { blocks, highlightedId, laneRows } = layoutRef.current;
        const block = blocks.find((b) => b.id === highlightedId);
        const laneId = block?.laneId ?? laneRows[0]?.lane.id;
        const x = firstCursorX(copiedRef.current, placementContext(), block?.start ?? toWorld(viewRef.current, 0));
        if (laneId !== undefined) pasteCursorRef.current = { laneId, x };
      }
      requestDraw();
      return;
    }
    if (command.action === 'paste') {
      const place = pasteCursorSpan();
      if (!place?.free) return;
      const { placed } = place;
      const content = { pitch: placed.pitch, text: placed.text, lyric: placed.lyric, chord: [...placed.chord] };
      pasteUndoStackRef.current.push(addBlock(place.laneRow.lane.id, place.span, placed.startChain, placed.endChain, content));
      pasteRedoStackRef.current = [];
      return;
    }
    // While the paste cursor is shown, z and y undo and redo pastes; pasted blocks deleted since are skipped.
    if (command.action === 'undo' && pasteCursorRef.current) {
      let id;
      let removal;
      while ((id = pasteUndoStackRef.current.pop()) !== undefined && !(removal = removeBlock(id)));
      if (removal) pasteRedoStackRef.current.push(removal);
      return;
    }
    if (command.action === 'redo' && pasteCursorRef.current) {
      let removal;
      while ((removal = pasteRedoStackRef.current.pop()) && !canRestore(removal));
      if (!removal) return;
      restoreBlock(removal);
      pasteUndoStackRef.current.push(removal.block.id);
      return;
    }
    if (command.action === 'undo') {
      let deletion;
      while ((deletion = deletionUndoStackRef.current.pop()) && !canRestore(deletion));
      if (!deletion) return;
      restoreBlock(deletion);
      setHighlightedId(deletion.block.id);
      deletionRedoStackRef.current.push(deletion);
      return;
    }
    if (command.action === 'redo') {
      let deletion;
      while ((deletion = deletionRedoStackRef.current.pop()) && !deleteBlock(deletion.block.id));
      return;
    }
    if (command.action !== 'highlight') return;
    if (pasteCursorRef.current) movePasteCursor(command.direction);
    else moveHighlight(command.direction);
  };

  /**
   * Moves the highlight to the neighbouring rectangle in the direction, on the same lane or the next lane with
   * rectangles; with nothing highlighted, highlights the rectangle in view nearest the middle.
   */
  const moveHighlight = (direction: Direction) => {
    const { blocks, laneRows, highlightedId, gutter } = layoutRef.current;
    if (highlightedId === null) {
      const block = centreMostBlock(
        blocks,
        laneRows.map(({ lane, top }) => ({ laneId: lane.id, top, height: LANE_HEIGHT_PX })),
        (x) => toScreen(viewRef.current, x),
        Math.max(0, sizeRef.current.width - gutter - RIGHT_GUTTER_PX),
        sizeRef.current.height,
      );
      if (block) setHighlightedId(block.id);
      return;
    }
    const laneIds = laneRows.map((row) => row.lane.id);
    const next = neighbourBlock(blocks, laneIds, highlightedId, direction);
    if (!next) return;
    setHighlightedId(next.id);
    scrollIntoView(next.start);
  };

  /** Content mode: h, j, k and l move the highlight; the Pitch and X-SAMPA fields are the toolbar's. */
  const contentCommand = (command: Command) => {
    if (command.action === 'highlight') moveHighlight(command.direction);
    // i sounds the highlighted block until o, like holding it down with the mouse, but only while nothing plays.
    if (command.action === 'listen') {
      const id = layoutRef.current.highlightedId;
      if (id === null || playbackRef.current) return;
      window.clearTimeout(auditionRef.current?.wheelTimer);
      auditionRef.current = { blockId: id, pressed: false, wheelTimer: 0 };
      soundBlock(id);
    }
    if (command.action === 'silence') stopAudition();
  };

  /** Next mode's spaces and rectangles, for z and y; forgotten when next mode is left. */
  const nextUndoStackRef = useRef<NextStep[]>([]);
  const nextRedoStackRef = useRef<NextStep[]>([]);

  /** Scrolls next mode's green line into view after undo or redo moved it. */
  const showNextLine = () => {
    const anchor = nextRef.current?.anchor;
    if (!anchor) return;
    // A block put back by redo isn't in the layout yet, so its end is found among the steps' deletions.
    const x =
      'x' in anchor
        ? anchor.x
        : (layoutRef.current.blocks.find((b) => b.id === anchor.blockId) ??
            nextUndoStackRef.current.find((s) => s.deletion?.block.id === anchor.blockId)?.deletion?.block)?.end;
    if (x !== undefined) scrollIntoView(x);
  };

  /** Starts next mode's green line at the right end of a block, dropping any length typed. */
  const startNext = (blockId: number) => {
    nextRef.current = { anchor: { blockId }, digits: '', editing: false };
    requestDraw();
  };

  /**
   * Next mode: digits type a length in intervals of the selected ruler; r leaves that much empty space after the
   * green line, p puts a block there with the content of the block before it on the lane and returns its id, for the
   * toolbar to go to its Pitch field. The line moves on to the end of either; for a block, once its pitch is set
   * (finishNext). h and l move the line to the selected ruler's previous or next mark, j and k to the lane below or above.
   */
  const nextCommand = (command: Command): number | undefined => {
    const next = nextRef.current;
    if (!next || next.editing) return undefined;
    if (command.action === 'line') {
      const line = nextLine();
      if (!line) return undefined;
      if (command.direction === 'up' || command.direction === 'down') {
        const laneId = neighbourLane(latestRef.current.lanes, line.laneId, command.direction === 'down' ? 1 : -1);
        if (laneId === null || laneId === line.laneId) return undefined;
        next.anchor = { laneId, x: line.x, chain: line.chain };
      } else {
        const chain = selectedChain();
        const x = chain && neighbourMark(chainGrid(chain), line.x, command.direction === 'left' ? -1 : 1);
        if (!chain || x === undefined) return undefined;
        next.anchor = { laneId: line.laneId, x, chain };
        scrollIntoView(x);
      }
    } else if (command.action === 'digit') {
      if (next.digits.length < MAX_NEXT_DIGITS) next.digits = next.digits === '0' ? String(command.digit) : next.digits + command.digit;
    } else if (command.action === 'erase') {
      next.digits = next.digits.slice(0, -1);
    } else if (command.action === 'clear') {
      next.digits = '';
    } else if (command.action === 'space' || command.action === 'rectangle') {
      const place = nextCursor();
      if (!place?.free) return undefined;
      const laneId = place.laneRow.lane.id;
      const { blocks, highlightedId } = layoutRef.current;
      const step: NextStep = { before: next.anchor, after: next.anchor, highlightedBefore: highlightedId };
      next.digits = '';
      if (command.action === 'space') {
        next.anchor = { laneId, x: place.span.end, chain: place.chain };
      } else {
        const source = blockBefore(blocks, laneId, place.span.start);
        const drums = latestRef.current.lanes.find((lane) => lane.id === laneId)?.sound === 'drums';
        const content = source ?? { pitch: drums ? DEFAULT_DRUM_PITCH : DEFAULT_PITCH, text: DEFAULT_TEXT, lyric: DEFAULT_LYRIC, chord: [] };
        const id = addBlock(laneId, place.span, place.startChain, place.chain, content);
        next.anchor = { blockId: id };
        next.editing = true;
        step.blockId = id;
        setHighlightedId(id);
      }
      step.after = next.anchor;
      nextUndoStackRef.current.push(step);
      nextRedoStackRef.current = [];
      // What was just put stays in view, from its start on.
      const end = toScreen(viewRef.current, place.span.end);
      if (end < 0 || end > sizeRef.current.width - layoutRef.current.gutter - RIGHT_GUTTER_PX) {
        viewRef.current = scrollToMark(viewRef.current, place.span.start);
      }
      requestDraw();
      return step.blockId;
    } else if (command.action === 'undo') {
      // A rectangle is taken out again, as it is now (e.g. with the pitch it was given), for redo to put back.
      const step = nextUndoStackRef.current.pop();
      if (!step) return undefined;
      if (step.blockId !== undefined) step.deletion = removeBlock(step.blockId);
      next.anchor = step.before;
      next.digits = '';
      if (step.blockId !== undefined) setHighlightedId(step.highlightedBefore);
      nextRedoStackRef.current.push(step);
      showNextLine();
    } else if (command.action === 'redo') {
      // A rectangle comes back only if its lane is still there and its place still free.
      const step = nextRedoStackRef.current.pop();
      if (!step) return undefined;
      if (step.deletion) {
        if (!canRestore(step.deletion)) return undefined;
        restoreBlock(step.deletion);
        setHighlightedId(step.deletion.block.id);
      }
      next.anchor = step.after;
      next.digits = '';
      nextUndoStackRef.current.push(step);
      showNextLine();
    } else {
      return undefined;
    }
    requestDraw();
    return undefined;
  };

  /** Puts pattern mode's select cursor there, highlighting its block and scrolling it into view. */
  const placePatternCursor = (cursor: PatternCursor) => {
    patternRef.current.cursor = cursor;
    const block = layoutRef.current.blocks.find((b) => b.id === cursor.blockId);
    if (block) {
      setHighlightedId(block.id);
      scrollIntoView(block.start);
    }
    requestDraw();
  };

  /** Scrolls so that a place from start to end is in view, from its start on, unless it is in view already. */
  const showPlace = (start: number, end: number) => {
    const width = sizeRef.current.width - layoutRef.current.gutter - RIGHT_GUTTER_PX;
    const left = toScreen(viewRef.current, start);
    const right = toScreen(viewRef.current, end);
    if (left >= 0 && right <= width) return;
    viewRef.current = scrollToMark(viewRef.current, start);
    requestDraw();
  };

  /**
   * Pattern mode's pasting: p shows the paste cursor right of the right border, or hides it, and i likewise the
   * integrating one, which pastes only the rectangles whose own places are empty, and o the overwriting one, which
   * deletes the rectangles in the way of the pattern's, and t the trimming one, which cuts just the places of the
   * pattern's rectangles out of those in their way; while one is shown,
   * h and l move it to the previous or next mark of the selected ruler (the main ruler if none is selected), j and k
   * a lane down or up, v pastes the pattern if the space under it is empty and moves it on by the pattern's width,
   * and z and y undo and redo pastes. Returns whether the command was one of these.
   */
  const patternPasteCommand = (command: Command, laneIds: number[], rightBorder: number): boolean => {
    const pattern = copiedPatternRef.current;
    const cursor = patternPasteRef.current;
    const kind = PASTE_KINDS[command.action];
    if (kind) {
      // p, i and o each show or hide their own kind of paste cursor; while another kind is shown, they switch to theirs.
      const switching = cursor && patternPasteKindRef.current !== kind;
      patternPasteKindRef.current = kind;
      if (switching) {
        // The cursor stays where it is.
      } else if (cursor) patternPasteRef.current = null;
      else if (pattern) {
        const context = placementContext();
        const start = startPasteCursor(pattern, laneIds.length, firstCursorX(pattern, context, rightBorder));
        patternPasteRef.current = start ?? null;
        if (start) {
          const box = pasteBox(pattern, context, start.x);
          showPlace(box.start, box.end);
        }
      }
      requestDraw();
      return true;
    }
    if (!cursor || !pattern) return command.action === 'paste';
    const undoStack = patternPasteUndoStackRef.current;
    const redoStack = patternPasteRedoStackRef.current;
    const moveTo = (next: PasteCursor) => {
      patternPasteRef.current = next;
      const box = pasteBox(pattern, placementContext(), next.x);
      showPlace(box.start, box.end);
      requestDraw();
    };
    switch (command.action) {
      case 'highlight': {
        if (command.direction === 'up' || command.direction === 'down') {
          moveTo(shiftPasteCursor(cursor, pattern, laneIds.length, command.direction === 'down' ? 1 : -1));
          return true;
        }
        const x = neighbourMark(cursorGrid(pattern, placementContext()), cursor.x, command.direction === 'left' ? -1 : 1);
        if (x !== undefined) moveTo({ ...cursor, x });
        return true;
      }
      case 'paste': {
        const place = patternPastePlace();
        if (!place?.free) return true;
        // Overwriting first deletes the blocks in the way; trimming takes them out too and puts back the pieces left
        // of them, as new blocks with the same content and ruler, which go with the paste for undo.
        // A piece keeps the block's own rulers at the block's edges and takes the pasted rectangles' where they cut it;
        // the chains are looked up before the blocks in the way leave the pool.
        const chainOf = (id: number) => chainsRef.current.find((entry) => entry.id === id)!.chain;
        const pieces = place.trimmed.flatMap(({ block, pieces }) =>
          pieces.map((piece) => ({
            block,
            span: { start: piece.start, end: piece.end },
            startChain: piece.startChain ?? chainOf(block.startChainId),
            endChain: piece.endChain ?? chainOf(block.endChainId),
          })),
        );
        const inWay = [...place.overwritten, ...place.trimmed.map(({ block }) => block)];
        const overwritten = inWay.length > 0 ? removeBlocks(inWay.map((b) => b.id)) : undefined;
        const pieceIds = pieces.map(({ block, span, startChain, endChain }) =>
          addBlock(block.laneId, span, startChain, endChain, { pitch: block.pitch, text: block.text, lyric: block.lyric, chord: [...block.chord] }),
        );
        // Each block gets its own copy of the pattern's chord and chain, so that the pattern stays as it is. While
        // integrating, only the rectangles whose places are empty are put.
        const blockIds = place.put.map((r) =>
          addBlock(r.laneId, { start: r.start, end: r.end }, r.startChain, r.endChain, {
            pitch: r.pitch,
            text: r.text,
            lyric: r.lyric,
            chord: [...r.chord],
          }),
        );
        const after = { ...cursor, x: cursorAfter(pattern, placementContext(), cursor.x) };
        undoStack.push({
          before: cursor,
          after,
          blockIds: [...blockIds, ...pieceIds],
          overwrites: place.kind === 'overwrite' || place.kind === 'trim',
          overwritten,
        });
        patternPasteRedoStackRef.current = [];
        moveTo(after);
        return true;
      }
      case 'undo': {
        // Pastes whose blocks have all been deleted since are skipped. The blocks an overwriting paste deleted come
        // back, those whose places are still empty once the pasted blocks are gone.
        let paste;
        let back: Block[] = [];
        let removed;
        while ((paste = undoStack.pop())) {
          const ids = paste.blockIds;
          back = paste.overwritten?.blocks.filter((block) => canRestoreBesides(block, ids)) ?? [];
          if ((removed = removeBlocks(ids))) break;
        }
        if (!paste || !removed) return true;
        if (back.length > 0) restoreBlocks({ blocks: back, chains: chainsOf(back, paste.overwritten!.chains, removed.chains) });
        paste.removed = removed;
        paste.overwritten = undefined;
        redoStack.push(paste);
        moveTo(paste.before);
        return true;
      }
      case 'redo': {
        // A paste only comes back if its lanes are still there and its place still empty, apart from the blocks an
        // overwriting paste deletes again.
        const paste = redoStack[redoStack.length - 1];
        if (!paste?.removed) return true;
        const { removed } = paste;
        const again = paste.overwrites
          ? latestRef.current.blocks.filter((b) => removed.blocks.some((block) => blocksOverlap(b, block))).map((b) => b.id)
          : [];
        if (!removed.blocks.every((block) => canRestoreBesides(block, again))) return true;
        redoStack.pop();
        const overwritten = again.length > 0 ? removeBlocks(again) : undefined;
        restoreBlocks({ blocks: removed.blocks, chains: chainsOf(removed.blocks, removed.chains, overwritten?.chains ?? []) });
        paste.removed = undefined;
        paste.overwritten = overwritten;
        undoStack.push(paste);
        moveTo(paste.after);
        return true;
      }
    }
    return false;
  };

  /**
   * Pattern mode: h, j, k and l move the select cursor; a, s and d choose or unchoose all rectangles between the
   * borders, those on the cursor's lane, or the one under the cursor; c copies the chosen ones as a pattern, and x
   * copies and deletes them; z and y undo and redo changes of the choice and cuts.
   */
  const patternCommand = (command: Command) => {
    const { laneIds, range, candidates, cursor } = patternChoice();
    const state = patternRef.current;
    if (patternPasteCommand(command, laneIds, range?.end ?? FIRST_MARK)) return;
    if (command.action === 'highlight') {
      const view = viewRef.current;
      const moved = cursor
        ? moveCursor(candidates, laneIds, cursor, command.direction)
        : startCursor(candidates, laneIds, layoutRef.current.highlightedId, toWorld(view, 0));
      if (moved) placePatternCursor(moved);
    } else if (command.action === 'choose') {
      const ids =
        command.scope === 'all'
          ? candidates.map((b) => b.id)
          : command.scope === 'lane'
            ? candidates.filter((b) => b.laneId === cursor?.laneId).map((b) => b.id)
            : cursor?.blockId != null
              ? [cursor.blockId]
              : [];
      // Rectangles chosen before that can't be chosen now, e.g. outside moved borders, are let go.
      const current = new Set(candidates.filter((b) => state.selection.has(b.id)).map((b) => b.id));
      const next = toggleGroup(current, ids);
      if (next.size === state.selection.size && [...next].every((id) => state.selection.has(id))) return;
      patternUndoStackRef.current.push({ selection: state.selection });
      patternRedoStackRef.current = [];
      state.selection = next;
    } else if (command.action === 'undo') {
      // Undoing a cut puts the rectangles back whose places are still empty.
      const step = patternUndoStackRef.current.pop();
      if (!step) return;
      if (step.cut) {
        const back = step.cut.blocks.filter((block) => canRestoreBesides(block, []));
        if (back.length > 0) restoreBlocks({ blocks: back, chains: chainsOf(back, step.cut.chains) });
      }
      patternRedoStackRef.current.push({ selection: state.selection, cut: step.cut });
      state.selection = step.selection;
    } else if (command.action === 'redo') {
      const step = patternRedoStackRef.current.pop();
      if (!step) return;
      const cut = step.cut && removeBlocks(step.cut.blocks.map((b) => b.id));
      patternUndoStackRef.current.push({ selection: state.selection, cut });
      state.selection = step.selection;
    } else if (command.action === 'copy' || command.action === 'cut') {
      const pattern = range && copyPattern(candidates, state.selection, laneIds, chainsRef.current, range);
      if (!pattern) return;
      copiedPatternRef.current = pattern;
      // A paste cursor already shown takes the size of the new pattern, on lanes that are there.
      const paste = patternPasteRef.current;
      if (paste) {
        patternPasteRef.current =
          laneIds.length >= pattern.lanes
            ? { ...shiftPasteCursor(paste, pattern, laneIds.length, 0), x: firstCursorX(pattern, placementContext(), paste.x) }
            : null;
      }
      if (command.action === 'cut') {
        // The chosen rectangles go, and with them the choice.
        const cut = removeBlocks(candidates.filter((b) => state.selection.has(b.id)).map((b) => b.id));
        patternUndoStackRef.current.push({ selection: state.selection, cut });
        patternRedoStackRef.current = [];
        state.selection = new Set();
      } else {
        patternFlashUntilRef.current = performance.now() + PATTERN_COPY_FLASH_MS;
        window.setTimeout(requestDraw, PATTERN_COPY_FLASH_MS + 20);
      }
    } else {
      return;
    }
    requestDraw();
  };

  /** Moves an edge of the highlighted block along the marks of the selected sub-ruler, onto which it then belongs. */
  const extensionCommand = (command: Command) => {
    const { blocks, highlightedId } = layoutRef.current;
    if (command.action === 'undo') {
      // Resizes of blocks deleted since then, or whose old edges a newly drawn block now covers, are skipped.
      const fits = ({ id, start, end }: Pick<Block, 'id' | 'start' | 'end'>) => {
        const block = blocks.find((b) => b.id === id);
        return !!block && !blocks.some((b) => b.laneId === block.laneId && b.id !== id && b.start < end && b.end > start);
      };
      const stack = extensionUndoStackRef.current;
      let previous;
      while ((previous = stack.pop()) && !fits(previous));
      if (!previous) return;
      // The edges get their rulers back, which may have left the pool since.
      const { id, start, end, startChain, endChain } = previous;
      const missing = [startChain, endChain].filter((c, i, all) => all.indexOf(c) === i && !chainsRef.current.some((e) => e.id === c.id));
      if (missing.length > 0) updateChains([...chainsRef.current, ...missing]);
      setBlocks((current) => current.map((b) => (b.id === id ? { ...b, start, end, startChainId: startChain.id, endChainId: endChain.id } : b)));
      return;
    }
    const row = selectedRulerRow();
    if (command.action !== 'resize' || !row || highlightedId === null) return;
    const block = blocks.find((b) => b.id === highlightedId);
    const span = resizeBlock(blocks, highlightedId, row, command.side, command.offset);
    const chain = selectedChain();
    if (!block || !span || !chain) return;
    const pooled = (id: number) => chainsRef.current.find((entry) => entry.id === id)!;
    extensionUndoStackRef.current.push({ id: block.id, start: block.start, end: block.end, startChain: pooled(block.startChainId), endChain: pooled(block.endChainId) });
    // The moved edge now lies on a line of the selected ruler.
    const chainId = poolChain(chain);
    const edge = command.side === 'left' ? { startChainId: chainId } : { endChainId: chainId };
    setBlocks((current) => current.map((b) => (b.id === highlightedId ? { ...b, ...span, ...edge } : b)));
  };

  const rulerCommand = (command: Command) => {
    const { rulers } = latestRef.current;
    const id = rulers.find((node) => node.selected)?.id ?? null;
    switch (command.action) {
      case 'select': {
        const next = neighbourRuler(rulers, id, command.offset);
        if (next !== null) setRulers(selectRuler(rulers, next));
        return;
      }
      case 'move':
        if (id !== null) setRulers(moveRuler(rulers, id, command.offset));
        return;
      case 'remove':
        if (id !== null) removeRulerAction(id);
        return;
      case 'undo': {
        const removal = rulerUndoStackRef.current.pop();
        if (!removal) return;
        setRulers(restoreRulerTree(rulers, removal));
        rulerRedoStackRef.current.push(removal);
        return;
      }
      case 'redo': {
        const removal = rulerRedoStackRef.current.pop();
        if (removal) removeRulerById(removal.nodes[0].id);
        return;
      }
      case 'derive': {
        const child = nextIdRef.current++;
        setRulers(selectRuler(addSubRuler(rulers, id ?? MAIN_RULER_ID, child), child));
        setFocusRatioId(child);
        return;
      }
    }
  };

  /** Takes a block out, returning it for putting back; chains no block refers to any more leave the pool. */
  const removeBlock = useCallback(
    (id: number): BlockDeletion | undefined => {
      const { blocks } = layoutRef.current;
      const block = blocks.find((b) => b.id === id);
      if (!block) return undefined;
      const remaining = blocks.filter((b) => b.id !== id);
      const pool = pruneChains(chainsRef.current, remaining);
      const chains = chainsRef.current.filter((entry) => !pool.includes(entry));
      setBlocks(remaining);
      updateChains(pool);
      setHighlightedId((highlighted) => (highlighted === id ? null : highlighted));
      return { block, chains };
    },
    [updateChains],
  );

  /**
   * Takes several blocks out at once, returning those there were for putting back, with the chains that left the
   * pool with them; undefined if none of them was there.
   */
  const removeBlocks = (ids: number[]) => {
    const { blocks } = latestRef.current;
    const taken = blocks.filter((b) => ids.includes(b.id));
    if (taken.length === 0) return undefined;
    const remaining = blocks.filter((b) => !ids.includes(b.id));
    const pool = pruneChains(chainsRef.current, remaining);
    const chains = chainsRef.current.filter((entry) => !pool.includes(entry));
    setBlocks(remaining);
    updateChains(pool);
    setHighlightedId((highlighted) => (highlighted !== null && ids.includes(highlighted) ? null : highlighted));
    return { blocks: taken, chains };
  };

  /** Puts blocks taken out with removeBlocks back, with their chains. */
  const restoreBlocks = ({ blocks, chains }: { blocks: Block[]; chains: PooledChain[] }) => {
    setBlocks((current) => [...current, ...blocks]);
    const missing = chains.filter((chain) => !chainsRef.current.some((entry) => entry.id === chain.id));
    if (missing.length > 0) updateChains([...chainsRef.current, ...missing]);
  };

  /** Deletes a block, recording it for undo. */
  const deleteBlock = useCallback(
    (id: number): boolean => {
      const deletion = removeBlock(id);
      if (deletion) deletionUndoStackRef.current.push(deletion);
      return !!deletion;
    },
    [removeBlock],
  );

  /** Whether a block taken out can come back: its lane is still there and no block has taken its place. */
  const canRestore = ({ block }: BlockDeletion) => {
    const { lanes, blocks } = latestRef.current;
    return (
      lanes.some((lane) => lane.id === block.laneId) &&
      !blocks.some((b) => b.id === block.id || (b.laneId === block.laneId && b.start < block.end && b.end > block.start))
    );
  };

  /**
   * Whether a block taken out can come back once the blocks with the given ids are gone: its lane is still there and
   * no other block has taken its place.
   */
  const canRestoreBesides = (block: Block, ignoredIds: number[]) => {
    const { lanes, blocks } = latestRef.current;
    return (
      lanes.some((lane) => lane.id === block.laneId) &&
      !blocks.some((b) => !ignoredIds.includes(b.id) && (b.id === block.id || blocksOverlap(b, block)))
    );
  };

  /**
   * The chains blocks coming back refer to, from the given sets of chains that left the pool: a chain shared by a
   * deleted block and a pasted one leaves the pool with whichever goes last.
   */
  const chainsOf = (blocks: Block[], ...sets: PooledChain[][]) => {
    const ids = new Set(blocks.flatMap((b) => [b.startChainId, b.endChainId]));
    return sets.flat().filter((chain, i, all) => ids.has(chain.id) && all.findIndex((c) => c.id === chain.id) === i);
  };

  /** Puts a block taken out back, with the chains that left the pool with it. */
  const restoreBlock = ({ block, chains }: BlockDeletion) => {
    setBlocks((current) => [...current, block]);
    const missing = chains.filter((chain) => !chainsRef.current.some((entry) => entry.id === chain.id));
    if (missing.length > 0) updateChains([...chainsRef.current, ...missing]);
  };

  const deleteHighlightedBlock = useCallback(() => {
    const { highlightedId } = layoutRef.current;
    if (highlightedId !== null && deleteBlock(highlightedId)) deletionRedoStackRef.current = [];
  }, [deleteBlock]);

  /**
   * Brings back the rulers the highlighted block's edges lie on, reusing whatever part of their chains still exists,
   * and selects its start edge's ruler.
   */
  const recreateHighlightedRuler = useCallback(() => {
    const { rows, blocks, highlightedId } = layoutRef.current;
    const block = blocks.find((b) => b.id === highlightedId);
    const chainOfId = (id: number) => chainsRef.current.find((entry) => entry.id === id)?.chain;
    const startChain = block && chainOfId(block.startChainId);
    const endChain = block && chainOfId(block.endChainId);
    if (!startChain || !endChain) return;
    const newId = () => nextIdRef.current++;
    const withEnd = mergeChain(
      rows.map((row) => row.node),
      endChain,
      newId,
    );
    const merged = mergeChain(withEnd.rulers, startChain, newId);
    setRulers(selectRuler(merged.rulers, merged.id));
  }, []);

  // Arrow keys move the highlight between blocks, D deletes the highlighted one and R recreates its ruler,
  // only in depeche mode and the user isn't typing in a text field. Described in the help (modes.ts).
  useEffect(() => {
    const directions: Record<string, Direction> = {
      ArrowLeft: 'left',
      ArrowRight: 'right',
      ArrowUp: 'up',
      ArrowDown: 'down',
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const { blocks, laneRows, highlightedId } = layoutRef.current;
      if (highlightedId === null || modeRef.current !== 'depeche' || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as Element).closest?.('input, textarea, select')) return;
      if (e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        deleteHighlightedBlock();
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        recreateHighlightedRuler();
        return;
      }
      const direction = directions[e.key];
      if (!direction) return;
      e.preventDefault();
      const laneIds = laneRows.map((row) => row.lane.id);
      const next = neighbourBlock(blocks, laneIds, highlightedId, direction);
      if (next) setHighlightedId(next.id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteHighlightedBlock, recreateHighlightedRuler]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      const dpr = window.devicePixelRatio || 1;
      sizeRef.current = { width, height };
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      const rulerWidth = width - layoutRef.current.gutter - RIGHT_GUTTER_PX;
      if (!fittedRef.current && rulerWidth > 0) {
        viewRef.current = fitFirstMarks(INITIAL_MARK_COUNT, rulerWidth);
        fittedRef.current = true;
      }
      draw();
    });
    observer.observe(canvas);

    // Redraw when the colour scheme changes, since the ink colour comes from CSS.
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    scheme.addEventListener('change', requestDraw);

    return () => {
      observer.disconnect();
      scheme.removeEventListener('change', requestDraw);
      cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    };
  }, [draw, requestDraw]);

  const contentLeft = useCallback(() => layoutRef.current.gutter, []);
  // A click in a lane's segment part, or in the upper part of the BPM lane, sets or removes a segment line; a click in
  // the lower part of the BPM lane opens the field for the speed of the segment there; a click on a ruler selects it.
  const clickAt = (x: number, y: number) => {
    const tempoLine = tempoLineTarget(x, y);
    if (tempoLine) {
      setTempoEdit(null);
      setTempo((current) => (tempoLine.existing ? removeTempoLine : addTempoLine)(current, tempoLine.x));
      return;
    }
    const segment = tempoSpeedTarget(x, y);
    if (segment !== undefined) {
      setTempoEdit(segment);
      return;
    }
    const target = segmentTarget(x, y);
    if (target) {
      const { laneRow, x: line, existing } = target;
      setLanes((current) => (existing ? removeSegmentLine : addSegmentLine)(current, laneRow.lane.id, line));
      return;
    }
    const row = rowAt(layoutRef.current.rows, y);
    if (row) setRulers((current) => selectRuler(current, row.node.id));
  };
  const clickAtRef = useRef(clickAt);
  clickAtRef.current = clickAt;
  const onClickAt = useCallback((x: number, y: number) => clickAtRef.current(x, y), []);
  usePanZoom(containerRef, viewRef, requestDraw, contentLeft, onClickAt);

  useEffect(() => {
    if (!segmentation && !bpmLane) containerRef.current?.classList.remove('segmenting');
    if (!bpmLane) containerRef.current?.classList.remove('tempo-speeds');
    if (!bpmLane) setTempoEdit(null);
  }, [segmentation, bpmLane]);

  // The segment line under the pointer follows it; it goes away when the pointer leaves the segment part.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      // The BPM lane's upper part takes segment lines like a lane's segment part.
      const inLines = ({ y }: { y: number }) => {
        const { laneRows, tempoRow } = layoutRef.current;
        return segmentRowAt(laneRows, y) !== undefined || (tempoRow !== null && y >= tempoRow.segmentTop && y < tempoRow.top);
      };
      const wasInSegments = pointerRef.current !== null && inLines(pointerRef.current);
      pointerRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const inSegments = inLines(pointerRef.current);
      container.classList.toggle('segmenting', inSegments);
      const { tempoRow } = layoutRef.current;
      const y = pointerRef.current.y;
      container.classList.toggle('tempo-speeds', tempoRow !== null && y >= tempoRow.top && y < tempoRow.top + LANE_HEIGHT_PX);
      if (wasInSegments || inSegments) requestDraw();
    };
    const onLeave = () => {
      pointerRef.current = null;
      container.classList.remove('segmenting', 'tempo-speeds');
      requestDraw();
    };
    container.addEventListener('pointermove', onMove);
    container.addEventListener('pointerleave', onLeave);
    return () => {
      container.removeEventListener('pointermove', onMove);
      container.removeEventListener('pointerleave', onLeave);
    };
  }, [requestDraw]);

  // A paste cursor shown when the placement changes moves to a place of the new placement.
  useEffect(() => {
    const context = placementContext();
    const paste = patternPasteRef.current;
    const pattern = copiedPatternRef.current;
    if (paste && pattern) patternPasteRef.current = { ...paste, x: firstCursorX(pattern, context, paste.x) };
    const single = pasteCursorRef.current;
    const copied = copiedRef.current;
    if (single && copied) pasteCursorRef.current = { ...single, x: firstCursorX(copied, context, single.x) };
    requestDraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placement]);

  useBranchDrag(containerRef, {
    rowAt: useCallback((y: number) => rowAt(layoutRef.current.rows, y), []),
    scale: useCallback(() => viewRef.current.scale, []),
    onShift: useCallback((id: number, steps: number) => setRulers((current) => shiftRuler(current, id, steps)), []),
  });

  useBlockDrawing(containerRef, {
    laneAt: (x, y) => {
      const { gutter, laneRows } = layoutRef.current;
      if (x < gutter || x > sizeRef.current.width - RIGHT_GUTTER_PX) return undefined;
      const laneRow = laneRows.find(({ top }) => y >= top && y < top + LANE_HEIGHT_PX);
      return laneRow && { laneId: laneRow.lane.id, worldX: toWorld(viewRef.current, x - gutter) };
    },
    worldX: (x) => toWorld(viewRef.current, x - layoutRef.current.gutter),
    // Blocks follow the marks described by the selected ruler's chain, the same chain they will reference.
    selectedGrid: () => {
      const chain = selectedChain();
      return chain && chainGrid(chain);
    },
    blocks: () => layoutRef.current.blocks,
    onCreate: (laneId, span) => {
      const drums = latestRef.current.lanes.find((lane) => lane.id === laneId)?.sound === 'drums';
      const chain = selectedChain()!;
      return addBlock(laneId, span, chain, chain, {
        pitch: drums ? DEFAULT_DRUM_PITCH : DEFAULT_PITCH,
        text: DEFAULT_TEXT,
        lyric: DEFAULT_LYRIC,
        chord: [],
      });
    },
    onResize: (id, span) => setBlocks((current) => current.map((b) => (b.id === id ? { ...b, ...span } : b))),
    onHighlight: (id) => {
      setHighlightedId(id);
      // In next mode the green line follows a click on a block, unless a new block is still getting its pitch.
      if (modeRef.current === 'next' && !nextRef.current?.editing) startNext(id);
      // In pattern mode the select cursor follows a click on a block that can be chosen.
      if (modeRef.current === 'pattern') {
        const block = patternChoice().candidates.find((b) => b.id === id);
        if (block) placePatternCursor(cursorOn(block));
      }
    },
    onPressStart: (id) => startAudition(id, 'press'),
    onPressEnd: endPress,
    onWheelOver: (id) => startAudition(id, 'wheel'),
    // In a drum lane the wheel moves through the drums in the order of the Pitch list.
    onPitchStep: (id, steps) =>
      setBlocks((current) => {
        const block = current.find((b) => b.id === id);
        if (!block) return current;
        const drums = latestRef.current.lanes.find((lane) => lane.id === block.laneId)?.sound === 'drums';
        return setBlockPitch(current, id, drums ? stepDrum(block.pitch, steps) : block.pitch + steps);
      }),
  });

  useImperativeHandle(
    ref,
    () => ({
      showFirstMarks: (count) => {
        pendingFitRef.current = count;
        requestDraw();
      },
      goToMark: (mark) => {
        viewRef.current = scrollToMark(viewRef.current, mark);
        requestDraw();
      },
      addLane: addNewLane,
      getState: () => ({
        lanes: storedLanes(latestRef.current.lanes),
        lanesCreated: lanesCreatedRef.current,
        worksheets: allSheets(),
        currentWorksheetId: currentSheetIdRef.current,
      }),
      loadState: (state) => {
        const ids = nextIds(state);
        nextIdRef.current = ids.node;
        nextBlockIdRef.current = ids.block;
        nextChainIdRef.current = ids.chain;
        nextSheetIdRef.current = ids.worksheet;
        lanesCreatedRef.current = state.lanesCreated;
        sessionsRef.current = new Map(state.worksheets.map((sheet) => [sheet.id, freshSession(sheet)]));
        setSheets(state.worksheets.map(({ id, name }) => ({ id, name })));
        setSelectedLaneId(null);
        undoStackRef.current = [];
        redoStackRef.current = [];
        // A copied rectangle or pattern doesn't depend on the work, so it stays for the next one.
        const current = state.worksheets.find((sheet) => sheet.id === state.currentWorksheetId) ?? state.worksheets[0];
        bringIn(sessionsRef.current.get(current.id)!, state.lanes);
      },
      newWorksheet: newSheet,
      copyWorksheet: copySheet,
      switchWorksheet: switchSheet,
      renameWorksheet: renameSheet,
      deleteWorksheet: deleteSheet,
      setHighlightedPitch: (pitch) => {
        const id = layoutRef.current.highlightedId;
        if (id !== null) setBlocks((current) => setBlockPitch(current, id, pitch));
      },
      setHighlightedText: (text) => {
        const id = layoutRef.current.highlightedId;
        if (id !== null) setBlocks((current) => setBlockText(current, id, text));
      },
      setHighlightedLyric: (lyric) => {
        const id = layoutRef.current.highlightedId;
        if (id !== null) setBlocks((current) => setBlockLyric(current, id, lyric));
      },
      setHighlightedChord: (chord) => {
        const id = layoutRef.current.highlightedId;
        if (id !== null) setBlocks((current) => setBlockChord(current, id, chord));
      },
      setSelectedLaneSound: (sound) => {
        const id = selectedLaneIdRef.current;
        if (id !== null) setLanes((current) => setLaneSound(current, id, sound));
      },
      leaveMode: (mode) => {
        if (mode === 'extension') extensionUndoStackRef.current = [];
        if (mode === 'content') stopAudition();
        if (mode === 'depeche' && pasteCursorRef.current) {
          pasteCursorRef.current = null;
          requestDraw();
        }
        if (mode === 'transport' && playheadRef.current !== null) {
          playheadRef.current = null;
          requestDraw();
        }
        if (mode === 'next') {
          nextRef.current = null;
          nextUndoStackRef.current = [];
          nextRedoStackRef.current = [];
          requestDraw();
        }
        // The chosen blocks and the copied pattern stay; the paste cursor and the undo history go.
        if (mode === 'pattern') {
          patternUndoStackRef.current = [];
          patternRedoStackRef.current = [];
          patternPasteRef.current = null;
          patternPasteUndoStackRef.current = [];
          patternPasteRedoStackRef.current = [];
          requestDraw();
        }
      },
      finishNext: () => {
        const next = nextRef.current;
        if (!next?.editing) return;
        next.editing = false;
        requestDraw();
      },
      enterMode: (mode) => {
        const { lanes, rulers } = latestRef.current;
        if (mode === 'lane') setSelectedLaneId(lanes[0]?.id ?? null);
        if (mode === 'ruler' && !rulers.some((node) => node.selected)) {
          const top = neighbourRuler(rulers, null, 0);
          if (top !== null) setRulers(selectRuler(rulers, top));
        }
        const row = selectedRulerRow();
        if (mode === 'border' && !bordersRef.current && row) {
          const width = Math.max(0, sizeRef.current.width - layoutRef.current.gutter - RIGHT_GUTTER_PX);
          bordersRef.current = placeBorders(row, viewRef.current, width);
          requestDraw();
        }
        const { highlightedId } = layoutRef.current;
        if (mode === 'next' && highlightedId !== null) startNext(highlightedId);
        if (mode === 'pattern') {
          // The cursor starts on the highlighted block, or where it was last time; blocks no longer between the
          // borders are let go.
          const { laneIds, candidates, cursor } = patternChoice();
          const state = patternRef.current;
          state.selection = new Set(candidates.filter((b) => state.selection.has(b.id)).map((b) => b.id));
          const preferred = candidates.some((b) => b.id === highlightedId) ? highlightedId : (cursor?.blockId ?? null);
          const start = startCursor(candidates, laneIds, preferred, cursor?.x ?? toWorld(viewRef.current, 0));
          if (start) placePatternCursor(start);
          else requestDraw();
        }
      },
      runCommand: (mode, command) => {
        if (mode === 'next') return nextCommand(command);
        if (mode === 'pattern') patternCommand(command);
        if (mode === 'depeche') depecheCommand(command);
        if (mode === 'content') contentCommand(command);
        if (mode === 'extension') extensionCommand(command);
        if (mode === 'lane') laneCommand(command);
        if (mode === 'ruler') rulerCommand(command);
        if (mode === 'border') borderCommand(command);
        if (mode === 'transport') transportCommand(command);
        return undefined;
      },
      setSelectedLaneKey: (key) => {
        const id = selectedLaneIdRef.current;
        if (id !== null) setLanes((current) => setLaneKey(current, id, key));
      },
      play: startPlayback,
      stop: () => stopPlayback(),
    }),
    [requestDraw, updateChains, startPlayback, stopPlayback],
  );

  /**
   * Sets the speed typed for the segment being edited, or with nothing typed lets it play at the default again, and
   * closes the field; returns false, leaving the field open, if the text is no speed.
   */
  const commitTempo = (text: string): boolean => {
    const index = tempoEditRef.current;
    if (index === null) return true;
    const empty = text.trim() === '';
    const value = empty ? null : parseBpm(text);
    if (!empty && value === null) return false;
    setTempoEdit(null);
    setTempo((current) => setSegmentBpm(current, index, value));
    return true;
  };

  const deriveRuler = (parentId: number) => {
    const id = nextIdRef.current++;
    setRulers((current) => addSubRuler(current, parentId, id));
  };

  return (
    <div ref={containerRef} className="workspace">
      <canvas ref={canvasRef} className="ruler-canvas" />
      <svg className="connectors" width={gutter} aria-hidden="true">
        {rows.map((row) => {
          const parent = row.node.parentId === null ? undefined : rowsById.get(row.node.parentId);
          return (
            parent && (
              <path key={row.node.id} d={connectorPath(parent, row)} style={{ stroke: rulerColor(parent.node.id) }} />
            )
          );
        })}
      </svg>
      {rows.map((row) => (
        <Fragment key={row.node.id}>
          <RatioLabel
            ratio={row.node.ratio}
            editable={row.node.parentId !== null}
            autoFocus={row.node.id === focusRatioId}
            onChange={(ratio) => setRulers((current) => setRatio(current, row.node.id, ratio))}
            style={{
              left: row.labelLeft,
              top: row.controlTop,
              width: LABEL_WIDTH_PX,
              height: CONTROL_SIZE_PX,
              borderLeftColor: rulerColor(row.node.id),
            }}
          />
          {row.node.parentId !== null && (
            <button
              type="button"
              className="ruler-button"
              style={{ top: row.controlTop, right: DELETE_BUTTON_RIGHT_PX, width: CONTROL_SIZE_PX, height: CONTROL_SIZE_PX }}
              data-help="Delete this sub-ruler and the rulers derived from it; z in ruler mode undoes it"
              aria-label="Delete sub-ruler"
              onClick={() => removeRulerAction(row.node.id)}
            >
              <TrashIcon />
            </button>
          )}
          <button
            type="button"
            className="ruler-button"
            style={{ top: row.controlTop, right: PLUS_BUTTON_RIGHT_PX, width: CONTROL_SIZE_PX, height: CONTROL_SIZE_PX }}
            data-help="Derive a sub-ruler"
            aria-label="Derive a sub-ruler"
            onClick={() => deriveRuler(row.node.id)}
          >
            +
          </button>
        </Fragment>
      ))}
      {laneRows.map(({ lane, top }) => (
        <input
          key={lane.id}
          className={lane.id === selectedLaneId ? 'lane-label selected' : 'lane-label'}
          style={{ left: GUTTER_PADDING_PX, top, width: gutter - 2 * GUTTER_PADDING_PX, height: LANE_HEIGHT_PX }}
          value={lane.name}
          spellCheck={false}
          aria-label="Lane name"
          aria-current={lane.id === selectedLaneId}
          data-help={`${lane.name} · key ${lane.key}`}
          onFocus={() => setSelectedLaneId(lane.id)}
          onChange={(e) => setLanes((current) => renameLane(current, lane.id, e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
          }}
        />
      ))}
      {tempoRow && (
        <div
          className="lane-label tempo-label"
          style={{ left: GUTTER_PADDING_PX, top: tempoRow.top, width: gutter - 2 * GUTTER_PADDING_PX, height: LANE_HEIGHT_PX }}
          data-help="The BPM lane: click above to set or remove a segment line, click a segment to give it its own speed; the others play at the BPM of the tool bar"
        >
          BPM
        </div>
      )}
      {tempoRow && tempoEdit !== null && (
        <input
          key={tempoEdit}
          ref={tempoInputRef}
          className="tempo-input"
          style={{ top: tempoRow.top, height: LANE_HEIGHT_PX, ...tempoInputBox(tempoEdit, gutter) }}
          defaultValue={tempo.bpms[tempoEdit] ?? ''}
          placeholder={String(bpm)}
          autoFocus
          spellCheck={false}
          autoComplete="off"
          aria-label="Speed of this segment in BPM"
          data-help={`Speed of this segment in BPM (${MIN_BPM}–${MAX_BPM}); left empty, it plays at the BPM of the tool bar. Enter sets it, Escape cancels`}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => e.currentTarget.classList.remove('invalid')}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setTempoEdit(null);
            else if (e.key === 'Enter' && !commitTempo(e.currentTarget.value)) e.currentTarget.classList.add('invalid');
          }}
          onBlur={(e) => {
            if (!commitTempo(e.currentTarget.value)) setTempoEdit(null);
          }}
        />
      )}
      {laneRows.map(({ lane, top }) => (
        <VolumeLabel
          key={lane.id}
          volume={lane.volume}
          laneName={lane.name}
          onStep={(percent) => setLanes((current) => changeLaneVolume(current, lane.id, percent))}
          style={{ right: PLUS_BUTTON_RIGHT_PX, top, width: VOLUME_LABEL_WIDTH_PX, height: LANE_HEIGHT_PX }}
        />
      ))}
    </div>
  );
});

function TrashIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path
        d="M1.5 3h9M4.5 3V1.5h3V3M2.5 3l.6 7.5h5.8L9.5 3M5 5v4M7 5v4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
