import { isChord } from './chord';
import { DEFAULT_KEY, isKey } from './keys';
import { DEFAULT_PITCH, isPitch } from './pitch';
import { DEFAULT_BPM, isBpm } from './playback';
import { DEFAULT_SOUND, isSound } from './sound';
import { DEFAULT_LYRIC, DEFAULT_TEXT, isVoiceText } from './xsampa';
import { findChain, type PooledChain } from './ruler/chains';
import { keepOrAttribute } from './ruler/edges';
import { isPlacement, type Placement } from './ruler/pattern';
import { DEFAULT_VOLUME, isVolume, type Block, type Lane, type StoredLane } from './ruler/lanes';
import { isSegments } from './ruler/segments';
import { MAIN_RULER_ID, withSelection, type Ratio, type RulerNode } from './ruler/rulers';
import { clampView, INITIAL_VIEW, type View } from './ruler/viewport';
import { emptyWorksheet, type Worksheet } from './ruler/worksheets';
import { EMPTY_TEMPO, isTempoLane } from './tempo';

/** Everything the workspace needs to restore the user's work: the shared lanes and the worksheets. */
export interface WorkspaceState {
  lanes: StoredLane[];
  /** Lanes created so far, for naming the next one "Lane <n>". */
  lanesCreated: number;
  /** In the order they are listed. */
  worksheets: Worksheet[];
  /** The worksheet shown. */
  currentWorksheetId: number;
}

/** The tool bar's settings that are saved with the project. */
export interface ProjectSettings {
  loop: boolean;
  segmentation: boolean;
  bpmLane: boolean;
  placement: Placement;
}

export const DEFAULT_SETTINGS: ProjectSettings = { loop: false, segmentation: false, bpmLane: false, placement: 'exact' };

/** What is autosaved and written to project files. Bump the version when the format changes. */
export interface ProjectDocument extends WorkspaceState {
  version: typeof PROJECT_VERSION;
  name: string;
  /** Playback speed. */
  bpm: number;
  settings: ProjectSettings;
}

/**
 * Version 3 gives each edge of a rectangle its own ruler chain; version 2 had one chain per rectangle; version 1 had one
 * set of rulers, blocks and chains and kept the segment lines in the lanes.
 */
export const PROJECT_VERSION = 3;
export const DEFAULT_PROJECT_NAME = 'composition';
/** The name of the project "New" starts. */
export const NEW_PROJECT_NAME = 'unnamed';
/** The name of the first worksheet of a new project, and of the one a version 1 project becomes. */
export const FIRST_WORKSHEET_NAME = 'Sheet 1';
export const AUTOSAVE_KEY = 'systeme-d.autosave';
/** Where the autosave was kept while the project was called "conlon"; moved to AUTOSAVE_KEY on loading. */
export const LEGACY_AUTOSAVE_KEY = 'conlon.autosave';

/** One worksheet with only the main ruler, and no lanes. */
export function emptyState(view: View = INITIAL_VIEW): WorkspaceState {
  return { lanes: [], lanesCreated: 0, worksheets: [emptyWorksheet(1, FIRST_WORKSHEET_NAME, view)], currentWorksheetId: 1 };
}

export function toDocument(
  name: string,
  state: WorkspaceState,
  bpm: number = DEFAULT_BPM,
  settings: ProjectSettings = DEFAULT_SETTINGS,
): ProjectDocument {
  return { version: PROJECT_VERSION, name, bpm, settings, ...state };
}

/**
 * A key for comparing the work of states, with the project's BPM: equal exactly when they differ at most in what is
 * no change to the work, i.e. which worksheet is current, the views, the borders and which ruler is selected.
 */
export function workKey(state: WorkspaceState, bpm: number): string {
  // Objects are written with their keys in order, so that the same work built in different ways gives the same key.
  const sorted = (_key: string, value: unknown) =>
    isObject(value) && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : value;
  return JSON.stringify({
    bpm,
    lanes: state.lanes,
    lanesCreated: state.lanesCreated,
    worksheets: state.worksheets.map(({ view: _view, borders: _borders, rulers, ...sheet }) => ({
      ...sheet,
      rulers: rulers.map(({ selected: _selected, ...ruler }) => ruler),
    })),
  }, sorted);
}

export function serializeProject(doc: ProjectDocument): string {
  return JSON.stringify(compact(doc), null, 2);
}

/** The document as it is saved: a block whose edges are on one ruler leaves out the end edge's chain id. */
function compact(doc: ProjectDocument) {
  return {
    ...doc,
    worksheets: doc.worksheets.map((sheet) => ({
      ...sheet,
      blocks: sheet.blocks.map(({ endChainId, ...block }) => (endChainId === block.startChainId ? block : { ...block, endChainId })),
    })),
  };
}

/** Reads a project document, throwing an Error that says what is wrong if the text isn't one. */
export function parseProject(text: string): ProjectDocument {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('The file is not valid JSON.');
  }
  if (!isObject(data)) throw new Error('The file does not contain a project.');
  if (data.version !== PROJECT_VERSION && data.version !== 2 && data.version !== 1) {
    throw new Error(`Unsupported project version ${JSON.stringify(data.version)}; expected ${PROJECT_VERSION}.`);
  }
  const { name, bpm, lanes, lanesCreated, settings } = data;
  check(typeof name === 'string', 'name');
  check(bpm === undefined || isBpm(bpm), 'bpm');
  check(settings === undefined || isObject(settings), 'settings');
  const setting = <T>(key: keyof ProjectSettings, valid: (value: unknown) => value is T): T => {
    const value = settings?.[key];
    check(value === undefined || valid(value), `settings.${key}`);
    return (value ?? DEFAULT_SETTINGS[key]) as T;
  };
  const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';
  check(Array.isArray(lanes) && lanes.every(isLane), 'lanes');
  check(isCount(lanesCreated), 'lanesCreated');

  let worksheets: Worksheet[];
  let currentWorksheetId: number;
  if (data.version === 1) {
    // A version 1 project becomes one worksheet, which takes over the lanes' segment lines.
    const segments: Record<number, number[]> = {};
    for (const lane of lanes) if (lane.segments && lane.segments.length > 0) segments[lane.id] = lane.segments;
    worksheets = [parseWorksheet({ ...data, id: 1, name: FIRST_WORKSHEET_NAME, segments }, '')];
    currentWorksheetId = 1;
  } else {
    check(Array.isArray(data.worksheets) && data.worksheets.length > 0, 'worksheets');
    worksheets = data.worksheets.map((sheet, i) => parseWorksheet(sheet, `worksheets[${i}].`));
    check(isCount(data.currentWorksheetId), 'currentWorksheetId');
    currentWorksheetId = data.currentWorksheetId;
  }

  const doc: ProjectDocument = {
    version: PROJECT_VERSION,
    name,
    // Projects saved before playback get the default speed.
    bpm: bpm ?? DEFAULT_BPM,
    // Projects saved before the settings were saved get the defaults.
    settings: {
      loop: setting('loop', isBoolean),
      segmentation: setting('segmentation', isBoolean),
      bpmLane: setting('bpmLane', isBoolean),
      placement: setting('placement', isPlacement),
    },
    // Projects saved before lanes had keys, sounds or volumes get the defaults.
    lanes: lanes.map(({ segments: _, ...lane }) => ({
      ...lane,
      key: lane.key ?? DEFAULT_KEY,
      sound: lane.sound ?? DEFAULT_SOUND,
      volume: lane.volume ?? DEFAULT_VOLUME,
    })),
    lanesCreated,
    worksheets,
    currentWorksheetId,
  };
  checkReferences(doc);
  return doc;
}

/** Reads a worksheet; error messages name its fields with `prefix` before them. */
function parseWorksheet(data: unknown, prefix: string): Worksheet {
  check(isObject(data), 'worksheets');
  const { id, name, rulers, blocks, chains, segments, tempo, view, borders } = data;
  const field = (name: string) => `${prefix}${name}`;
  check(isCount(id), field('id'));
  check(typeof name === 'string', field('name'));
  check(Array.isArray(rulers) && rulers.every(isRuler), field('rulers'));
  check(Array.isArray(blocks) && blocks.every(isBlock), field('blocks'));
  check(Array.isArray(chains) && chains.every(isPooledChain), field('chains'));
  check(
    isObject(segments) && Object.entries(segments).every(([laneId, lines]) => isCount(Number(laneId)) && isSegments(lines)),
    field('segments'),
  );
  check(tempo === undefined || isTempoLane(tempo), field('tempo'));
  check(isObject(view) && isFiniteNumber(view.offsetX) && isFiniteNumber(view.scale) && view.scale > 0, field('view'));
  check(borders === undefined || (isObject(borders) && isFiniteNumber(borders.left) && isFiniteNumber(borders.right)), field('borders'));
  return {
    id,
    name,
    // Projects saved when the main ruler couldn't be selected may have no ruler selected: then the main ruler is.
    rulers: withSelection(rulers),
    // Blocks saved before they had a pitch, a text, a lyric or a chord get the defaults.
    ...edgeChains(
      blocks.map(({ chainId, ...block }) => ({
        ...block,
        startChainId: block.startChainId ?? chainId!,
        endChainId: block.endChainId ?? block.startChainId ?? chainId!,
        pitch: block.pitch ?? DEFAULT_PITCH,
        text: block.text ?? DEFAULT_TEXT,
        lyric: block.lyric ?? DEFAULT_LYRIC,
        chord: block.chord ?? [],
      })),
      chains,
      rulers,
    ),
    segments: segments as Record<number, number[]>,
    // Worksheets saved before the BPM lane get an empty one.
    tempo: tempo ?? EMPTY_TEMPO,
    view: clampView({ offsetX: view.offsetX, scale: view.scale }),
    ...(isObject(borders) ? { borders: { left: borders.left as number, right: borders.right as number } } : {}),
  };
}

/**
 * Makes each edge of the blocks lie on a line of its chain: an edge that doesn't (in projects saved before edges had
 * their own chains, where a block could be resized with another ruler or pasted off its ruler's lines) takes the
 * coarsest ruler of the worksheet that has a line there, or else a q:1 sub-ruler of the main ruler. Nothing moves.
 */
function edgeChains(blocks: Block[], chains: PooledChain[], rulers: RulerNode[]): { blocks: Block[]; chains: PooledChain[] } {
  const pool = [...chains];
  let nextId = Math.max(0, ...chains.map((c) => c.id)) + 1;
  const fix = (chainId: number, x: number): number => {
    const pooled = pool.find((c) => c.id === chainId);
    if (!pooled) return chainId;
    const chain = keepOrAttribute(pooled.chain, x, rulers);
    if (chain === pooled.chain) return chainId;
    const found = findChain(pool, chain);
    if (found) return found.id;
    pool.push({ id: nextId, chain });
    return nextId++;
  };
  const fixed = blocks.map((b) => ({ ...b, startChainId: fix(b.startChainId, b.start), endChainId: fix(b.endChainId, b.end) }));
  return { blocks: fixed, chains: pool };
}

/**
 * Ruler and lane ids share one counter, blocks, chains and worksheets have their own. Rulers and chains are a
 * worksheet's, so a copied worksheet has the same ones; the next ids are above those of all worksheets.
 */
export function nextIds(state: WorkspaceState): { node: number; block: number; chain: number; worksheet: number } {
  const next = (ids: number[]) => Math.max(0, ...ids) + 1;
  const sheets = state.worksheets;
  return {
    node: next([...sheets.flatMap((s) => s.rulers.map((r) => r.id)), ...state.lanes.map((l) => l.id)]),
    block: next(sheets.flatMap((s) => s.blocks.map((b) => b.id))),
    chain: next(sheets.flatMap((s) => s.chains.map((c) => c.id))),
    worksheet: next(sheets.map((s) => s.id)),
  };
}

/** Characters not allowed in file names on common systems, plus control characters. */
const UNSAFE_FILE_NAME = /[<>:"/\\|?*\u0000-\u001f]/g;

/** The name as a file name stem, or null when nothing usable is left. A trailing ".json" is dropped. */
export function cleanProjectName(name: string): string | null {
  const cleaned = name
    .replace(UNSAFE_FILE_NAME, '')
    .trim()
    .replace(/\.json$/i, '')
    .replace(/[. ]+$/, '');
  return cleaned === '' ? null : cleaned;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "<name>.<YYYY-MM-DD_HH-MM-SS>.json", in local time. */
export function projectFileName(name: string, date: Date): string {
  return `${name}.${timestamp(date)}.json`;
}

function timestamp(date: Date): string {
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const time = `${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
  return `${day}_${time}`;
}

/**
 * Names for the MIDI files of one export, "<name>.<YYYY-MM-DD_HH-MM-SS>.<label>.mid", so that they sort together.
 * A label that is no file name becomes "Track <i>", i being its position counting from 0 (with "all" first, a
 * lane's track number in the file with all lanes); repeated labels get " 2", " 3", … added.
 */
export function midiFileNames(name: string, labels: string[], date: Date): string[] {
  const taken = new Set<string>();
  return labels.map((label, i) => {
    const base = cleanProjectName(label) ?? `Track ${i}`;
    let unique = base;
    for (let n = 2; taken.has(unique.toLowerCase()); n++) unique = `${base} ${n}`;
    taken.add(unique.toLowerCase());
    return `${name}.${timestamp(date)}.${unique}.mid`;
  });
}

/** "<name>.<YYYY-MM-DD_HH-MM-SS>.ly": the score, named like the project file but with LilyPond's extension. */
export function scoreFileName(name: string, date: Date): string {
  return projectFileName(name, date).replace(/\.json$/, '.ly');
}

/** "dump.<name>.<YYYY-MM-DD_HH-MM-SS>.json": the security copy written before "New" clears the work. */
export function dumpFileName(name: string, date: Date): string {
  return `${DUMP_PREFIX}${projectFileName(name, date)}`;
}

const DUMP_PREFIX = 'dump.';
const TIMESTAMP_SUFFIX = /\.\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/;

/**
 * The project name in a file name written by projectFileName or dumpFileName; other names just lose ".json".
 * Opening a security copy thus gives the project its name back.
 */
export function projectNameFromFileName(fileName: string): string {
  const stem = fileName.replace(/\.json$/i, '');
  if (!TIMESTAMP_SUFFIX.test(stem)) return stem;
  const name = stem.replace(TIMESTAMP_SUFFIX, '');
  return name.startsWith(DUMP_PREFIX) && name.length > DUMP_PREFIX.length ? name.slice(DUMP_PREFIX.length) : name;
}

/** The autosaved project, or undefined if there is none or it can't be read. */
export function loadAutosave(storage: Storage | undefined = safeLocalStorage()): ProjectDocument | undefined {
  try {
    const text = storage?.getItem(AUTOSAVE_KEY);
    if (text) return parseProject(text);
    const legacy = storage?.getItem(LEGACY_AUTOSAVE_KEY);
    if (!legacy) return undefined;
    const doc = parseProject(legacy);
    // Move it under the new key; the old one is dropped only once the copy is stored.
    storage!.setItem(AUTOSAVE_KEY, legacy);
    storage!.removeItem(LEGACY_AUTOSAVE_KEY);
    return doc;
  } catch (error) {
    console.warn('Ignoring the autosaved project:', error);
    return undefined;
  }
}

export function saveAutosave(doc: ProjectDocument, storage: Storage | undefined = safeLocalStorage()): void {
  try {
    storage?.setItem(AUTOSAVE_KEY, JSON.stringify(compact(doc)));
  } catch (error) {
    // Storage may be full or disabled; the work is still there until the page closes.
    console.warn('Autosave failed:', error);
  }
}

function safeLocalStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function check(condition: boolean, field: string): asserts condition {
  if (!condition) throw new Error(`The project's "${field}" is missing or malformed.`);
}

/**
 * Ids must be unique (block ids in the project, ruler and chain ids in each worksheet, ruler ids also apart from lane
 * ids), the current worksheet must exist, and each worksheet must be sound (see checkWorksheet).
 */
function checkReferences({ lanes, worksheets, currentWorksheetId }: WorkspaceState): void {
  check(new Set(lanes.map((l) => l.id)).size === lanes.length, 'lanes (duplicate ids)');
  check(new Set(worksheets.map((s) => s.id)).size === worksheets.length, 'worksheets (duplicate ids)');
  check(worksheets.some((s) => s.id === currentWorksheetId), 'currentWorksheetId (no such worksheet)');
  const blockIds = worksheets.flatMap((s) => s.blocks.map((b) => b.id));
  check(new Set(blockIds).size === blockIds.length, 'blocks (duplicate ids)');
  for (const sheet of worksheets) checkWorksheet(sheet, lanes);
}

/** The main ruler must be the root of the tree, and blocks must point at existing lanes and chains. */
function checkWorksheet({ rulers, blocks, chains }: Worksheet, lanes: StoredLane[]): void {
  const nodeIds = [...rulers.map((r) => r.id), ...lanes.map((l) => l.id)];
  check(new Set(nodeIds).size === nodeIds.length, 'rulers/lanes (duplicate ids)');
  check(new Set(chains.map((c) => c.id)).size === chains.length, 'chains (duplicate ids)');

  const byId = new Map(rulers.map((r) => [r.id, r]));
  const main = byId.get(MAIN_RULER_ID);
  check(main !== undefined && main.parentId === null, 'rulers (no main ruler)');
  for (const ruler of rulers) {
    // Walking up must reach the main ruler; more steps than rulers means a cycle.
    let current: RulerNode | undefined = ruler;
    for (let steps = 0; current && current.id !== MAIN_RULER_ID; steps++) {
      check(steps <= rulers.length && current.parentId !== null, 'rulers (broken tree)');
      current = byId.get(current.parentId);
    }
    check(current !== undefined, 'rulers (missing parent)');
  }

  const laneIds = new Set(lanes.map((l) => l.id));
  const chainIds = new Set(chains.map((c) => c.id));
  check(
    blocks.every((b) => laneIds.has(b.laneId) && chainIds.has(b.startChainId) && chainIds.has(b.endChainId)),
    'blocks (unknown lane or chain)',
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isRatio(value: unknown): value is Ratio {
  return isObject(value) && isCount(value.m) && isCount(value.n) && value.m > 0 && value.n > 0;
}

function isRuler(value: unknown): value is RulerNode {
  return (
    isObject(value) &&
    isCount(value.id) &&
    (value.parentId === null || isCount(value.parentId)) &&
    isRatio(value.ratio) &&
    Number.isSafeInteger(value.offset) &&
    typeof value.selected === 'boolean'
  );
}

/** A lane, possibly without a key, sound, volume or segments as in projects saved before lanes had them. */
function isLane(
  value: unknown,
): value is Omit<Lane, 'key' | 'sound' | 'volume' | 'segments'> & Partial<Pick<Lane, 'key' | 'sound' | 'volume' | 'segments'>> {
  return (
    isObject(value) &&
    isCount(value.id) &&
    typeof value.name === 'string' &&
    (value.key === undefined || isKey(value.key)) &&
    (value.sound === undefined || isSound(value.sound)) &&
    (value.volume === undefined || isVolume(value.volume)) &&
    (value.segments === undefined || isSegments(value.segments))
  );
}

/** A block, possibly without a pitch, text, lyric or chord as in projects saved before blocks had them. */
function isBlock(
  value: unknown,
): value is Omit<Block, 'pitch' | 'text' | 'lyric' | 'chord' | 'startChainId' | 'endChainId'> &
  Partial<Pick<Block, 'pitch' | 'text' | 'lyric' | 'chord' | 'startChainId' | 'endChainId'>> & { chainId?: number } {
  return (
    isObject(value) &&
    (value.chord === undefined || isChord(value.chord)) &&
    (value.pitch === undefined || isPitch(value.pitch)) &&
    (value.text === undefined || isVoiceText(value.text)) &&
    (value.lyric === undefined || typeof value.lyric === 'string') &&
    isCount(value.id) &&
    isCount(value.laneId) &&
    // Version 3 has a chain for each edge (the end's left out if it is the start's), earlier versions one for the block.
    ((isCount(value.startChainId) && (value.endChainId === undefined || isCount(value.endChainId))) || isCount(value.chainId)) &&
    isFiniteNumber(value.start) &&
    isFiniteNumber(value.end) &&
    value.start < value.end
  );
}

function isPooledChain(value: unknown): value is PooledChain {
  return (
    isObject(value) &&
    isCount(value.id) &&
    Array.isArray(value.chain) &&
    value.chain.every((link) => isObject(link) && isRatio(link.ratio) && Number.isSafeInteger(link.offset))
  );
}
