import { describe, expect, it, vi } from 'vitest';
import {
  AUTOSAVE_KEY,
  DEFAULT_SETTINGS,
  LEGACY_AUTOSAVE_KEY,
  cleanProjectName,
  dumpFileName,
  emptyState,
  loadAutosave,
  nextIds,
  parseProject,
  projectFileName,
  projectNameFromFileName,
  PROJECT_VERSION,
  saveAutosave,
  serializeProject,
  toDocument,
  workKey,
  type WorkspaceState,
} from '../project';
import { chainOf } from '../ruler/chains';
import { addLane } from '../ruler/lanes';
import { addSubRuler, INITIAL_RULERS, selectRuler, setRatio } from '../ruler/rulers';
import { emptyWorksheet, storedLanes, type Worksheet } from '../ruler/worksheets';
import { EMPTY_TEMPO } from '../tempo';

const rulers = setRatio(addSubRuler(INITIAL_RULERS, 0, 1), 1, { m: 3, n: 2 });
const blocks = [{ id: 4, laneId: 2, start: 1, end: 5 / 3, startChainId: 7, endChainId: 7, pitch: 64, text: 'la', lyric: 'la', chord: [4, 7] }];
const chains = [{ id: 7, chain: chainOf(rulers, 1) }];
const sheet: Worksheet = { id: 1, name: 'Verse', rulers, blocks, chains, segments: { 2: [1.5, 3] }, tempo: { lines: [2], bpms: [null, 90] }, view: { offsetX: 0.5, scale: 40 } };
const lanes = storedLanes(addLane([], 2, 1));
const state: WorkspaceState = {
  lanes,
  lanesCreated: 1,
  worksheets: [sheet, { ...emptyWorksheet(3, 'Chorus', sheet.view), blocks: [{ ...blocks[0], id: 9, end: 2, startChainId: 1, endChainId: 1 }], chains: [{ id: 1, chain: [] }] }],
  currentWorksheetId: 3,
};
const doc = toDocument('Song', state);

/** A JSON text of the document with one field replaced. */
const withField = (field: string, value: unknown) => JSON.stringify({ ...doc, [field]: value });
/** A JSON text of the document with one field of the first worksheet replaced. */
const withSheetField = (field: string, value: unknown) =>
  JSON.stringify({ ...doc, worksheets: [{ ...doc.worksheets[0], [field]: value }, doc.worksheets[1]] });
/** A version 1 document: one set of rulers, blocks and chains, and the segment lines in the lanes. */
const version1 = {
  version: 1,
  name: 'Old',
  bpm: 90,
  rulers,
  lanes: [{ ...lanes[0], segments: [1.5, 3] }],
  lanesCreated: 1,
  blocks,
  chains,
  view: sheet.view,
};

class MemoryStorage {
  items = new Map<string, string>();
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
}

describe('project documents', () => {
  it('survive a round trip through JSON', () => {
    expect(parseProject(serializeProject(doc))).toEqual(doc);
  });

  it('keep the settings and the borders, defaulting the settings for projects saved without them', () => {
    const settings = { loop: true, segmentation: true, bpmLane: true, placement: 'scaled' as const };
    const bordered = { ...state, currentWorksheetId: 1, worksheets: [{ ...sheet, borders: { left: 1, right: 5 / 3 } }] };
    const saved = toDocument('Song', bordered, 96, settings);
    expect(parseProject(serializeProject(saved))).toEqual(saved);
    expect(parseProject(withField('settings', undefined)).settings).toEqual(DEFAULT_SETTINGS);
    expect(parseProject(withField('settings', { loop: true })).settings).toEqual({ ...DEFAULT_SETTINGS, loop: true });
    expect(() => parseProject(withField('settings', { placement: 'sideways' }))).toThrow(/settings.placement/);
    expect(() => parseProject(withSheetField('borders', { left: 1 }))).toThrow(/borders/);
  });

  it('have a key for undo that ignores the current worksheet, the views, the borders, the selected ruler and the order of keys', () => {
    const key = workKey(state, 120);
    const reordered = { ...state, worksheets: state.worksheets.map(({ view, blocks, ...sheet }) => ({ view: { ...view, offsetX: 9 }, ...sheet, blocks: blocks.map((b) => Object.fromEntries(Object.entries(b).reverse()) as typeof b) })) };
    expect(workKey({ ...reordered, currentWorksheetId: 1 }, 120)).toBe(key);
    expect(workKey({ ...state, worksheets: [{ ...sheet, rulers: selectRuler(sheet.rulers, 1) }, state.worksheets[1]] }, 120)).toBe(key);
    expect(workKey({ ...state, worksheets: [{ ...sheet, borders: { left: 1, right: 2 } }, state.worksheets[1]] }, 120)).toBe(key);
    expect(workKey(state, 90)).not.toBe(key);
    expect(workKey({ ...state, worksheets: [{ ...sheet, blocks: [{ ...blocks[0], pitch: 65 }] }, state.worksheets[1]] }, 120)).not.toBe(key);
    expect(workKey({ ...state, worksheets: [{ ...sheet, name: 'Bridge' }, state.worksheets[1]] }, 120)).not.toBe(key);
  });

  it('select the main ruler in worksheets saved without a selected ruler', () => {
    const [parsed] = parseProject(withSheetField('rulers', rulers.map((r) => ({ ...r, selected: false })))).worksheets;
    expect(parsed.rulers.filter((r) => r.selected).map((r) => r.id)).toEqual([0]);
  });

  it('leave out the end edge’s chain when it is the start edge’s', () => {
    const differing = { ...doc, currentWorksheetId: 1, worksheets: [{ ...sheet, blocks: [{ ...blocks[0], endChainId: 8 }], chains: [...chains, { id: 8, chain: [{ ratio: { m: 3, n: 1 }, offset: 0 }] }] }] };
    const saved = (d: typeof doc) => JSON.parse(serializeProject(d)).worksheets[0].blocks[0];
    expect(saved(doc)).not.toHaveProperty('endChainId');
    expect(saved(differing).endChainId).toBe(8);
    expect(parseProject(serializeProject(differing))).toEqual(differing);
  });

  it('give each edge of a version 2 block a chain it is on, moving nothing', () => {
    const { startChainId: _s, endChainId: _e, ...old } = blocks[0];
    // Chain 7 is the 3:2 ruler, with lines at 1, 5/3, 7/3, …: block 4 ends between them, block 5 on the main ruler.
    const version2 = { ...doc, version: 2, currentWorksheetId: 1, worksheets: [{ ...sheet, blocks: [{ ...old, end: 1.5, chainId: 7 }, { ...old, id: 5, start: 5 / 3, end: 4, chainId: 7 }] }] };
    const [parsed] = parseProject(JSON.stringify(version2)).worksheets;
    expect(parsed.blocks.map(({ id, start, end, startChainId, endChainId }) => ({ id, start, end, startChainId, endChainId }))).toEqual([
      { id: 4, start: 1, end: 1.5, startChainId: 7, endChainId: 8 },
      { id: 5, start: 5 / 3, end: 4, startChainId: 7, endChainId: 9 },
    ]);
    expect(parsed.chains).toEqual([...chains, { id: 8, chain: [{ ratio: { m: 2, n: 1 }, offset: 0 }] }, { id: 9, chain: [] }]);
  });

  it('keep the playback speed, defaulting to 120 BPM for projects saved before playback', () => {
    expect(parseProject(serializeProject(toDocument('Song', state, 96))).bpm).toBe(96);
    expect(parseProject(withField('bpm', undefined)).bpm).toBe(120);
    expect(() => parseProject(withField('bpm', 0))).toThrow(/"bpm"/);
  });

  it('reject text that is not a project', () => {
    expect(() => parseProject('not json')).toThrow(/not valid JSON/);
    expect(() => parseProject('[]')).toThrow(/does not contain a project/);
    expect(() => parseProject(withField('version', 99))).toThrow(/version/);
    expect(() => parseProject(withField('lanes', [{ id: 'x' }]))).toThrow(/"lanes"/);
    expect(() => parseProject(withField('worksheets', []))).toThrow(/"worksheets"/);
    expect(() => parseProject(withField('currentWorksheetId', 42))).toThrow(/currentWorksheetId/);
  });

  it('open a version 1 project as one worksheet, which takes over the segment lines of the lanes', () => {
    const parsed = parseProject(JSON.stringify(version1));
    expect(parsed.version).toBe(PROJECT_VERSION);
    expect(parsed.lanes).toEqual(lanes);
    expect(parsed.worksheets).toEqual([{ id: 1, name: 'Sheet 1', rulers, blocks, chains, segments: { 2: [1.5, 3] }, tempo: EMPTY_TEMPO, view: sheet.view }]);
    expect(parsed.currentWorksheetId).toBe(1);
    expect(() => parseProject(JSON.stringify({ ...version1, blocks: [{ ...blocks[0], pitch: 128 }] }))).toThrow(/"blocks"/);
  });

  it('give lanes from projects saved before keys, sounds and volumes existed the defaults', () => {
    const parsed = parseProject(withField('lanes', [{ id: 2, name: 'Lane 1' }]));
    expect(parsed.lanes).toEqual([{ id: 2, name: 'Lane 1', key: 'C', sound: 'sine', volume: 50 }]);
    expect(() => parseProject(withField('lanes', [{ id: 2, name: 'Lane 1', volume: 101 }]))).toThrow(/"lanes"/);
    expect(() => parseProject(withField('lanes', [{ id: 2, name: 'Lane 1', sound: 'noise' }]))).toThrow(/"lanes"/);
    expect(parseProject(withField('lanes', [{ id: 2, name: 'Lane 1', sound: 'drums' }])).lanes[0].sound).toBe('drums');
    expect(() => parseProject(withField('lanes', [{ id: 2, name: 'Lane 1', key: 'H' }]))).toThrow(/"lanes"/);
  });

  it("keep each worksheet's segment lines and reject broken ones", () => {
    expect(parseProject(serializeProject(doc)).worksheets[0].segments).toEqual({ 2: [1.5, 3] });
    expect(() => parseProject(withSheetField('segments', { 2: ['x'] }))).toThrow(/worksheets\[0\]\.segments/);
  });

  it('keep the BPM lane, give worksheets saved before it an empty one, and reject a broken one', () => {
    expect(parseProject(serializeProject(doc)).worksheets[0].tempo).toEqual({ lines: [2], bpms: [null, 90] });
    expect(parseProject(withSheetField('tempo', undefined)).worksheets[0].tempo).toEqual({ lines: [], bpms: [null] });
    expect(() => parseProject(withSheetField('tempo', { lines: [2], bpms: [90] }))).toThrow(/worksheets\[0\]\.tempo/);
  });

  it('give blocks from projects saved before pitches existed middle C', () => {
    const { pitch: _, ...withoutPitch } = blocks[0];
    expect(parseProject(withSheetField('blocks', [withoutPitch])).worksheets[0].blocks[0].pitch).toBe(60);
    expect(() => parseProject(withSheetField('blocks', [{ ...withoutPitch, pitch: 128 }]))).toThrow(/blocks/);
  });

  it('give blocks from projects saved before texts existed "la", and reject texts the voice cannot sing', () => {
    const { text: _, ...withoutText } = blocks[0];
    expect(parseProject(withSheetField('blocks', [withoutText])).worksheets[0].blocks[0].text).toBe('la');
    expect(parseProject(withSheetField('blocks', [{ ...withoutText, text: 'bO~ Zur' }])).worksheets[0].blocks[0].text).toBe('bO~ Zur');
    expect(() => parseProject(withSheetField('blocks', [{ ...withoutText, text: 'l_a' }]))).toThrow(/blocks/);
  });

  it('give blocks from projects saved before lyrics existed "la", keep any lyric and reject one that is no text', () => {
    const { lyric: _, ...withoutLyric } = blocks[0];
    expect(parseProject(withSheetField('blocks', [withoutLyric])).worksheets[0].blocks[0].lyric).toBe('la');
    expect(parseProject(withSheetField('blocks', [{ ...withoutLyric, lyric: 'Grüß Gott!' }])).worksheets[0].blocks[0].lyric).toBe('Grüß Gott!');
    expect(() => parseProject(withSheetField('blocks', [{ ...withoutLyric, lyric: 3 }]))).toThrow(/blocks/);
  });

  it('keep chords, give blocks from projects saved before chords existed none, and reject broken chords', () => {
    expect(parseProject(serializeProject(doc)).worksheets[0].blocks[0].chord).toEqual([4, 7]);
    const { chord: _, ...withoutChord } = blocks[0];
    expect(parseProject(withSheetField('blocks', [withoutChord])).worksheets[0].blocks[0].chord).toEqual([]);
    expect(() => parseProject(withSheetField('blocks', [{ ...withoutChord, chord: [4.5] }]))).toThrow(/blocks/);
    expect(() => parseProject(withSheetField('blocks', [{ ...withoutChord, chord: '4 7' }]))).toThrow(/blocks/);
  });

  it('reject broken references', () => {
    expect(() => parseProject(withSheetField('rulers', rulers.slice(1)))).toThrow(/main ruler/);
    const orphan = { ...rulers[1], parentId: 42 };
    expect(() => parseProject(withSheetField('rulers', [rulers[0], orphan]))).toThrow(/rulers/);
    const cycle = [rulers[0], { ...rulers[1], parentId: 3 }, { ...rulers[1], id: 3, parentId: 1 }];
    expect(() => parseProject(withSheetField('rulers', cycle))).toThrow(/broken tree/);
    expect(() => parseProject(withSheetField('chains', []))).toThrow(/unknown lane or chain/);
    expect(() => parseProject(withSheetField('blocks', [{ ...blocks[0], id: 9 }]))).toThrow(/duplicate ids/);
  });

  it('continue ids after the highest one in use in any worksheet', () => {
    expect(nextIds(state)).toEqual({ node: 3, block: 10, chain: 8, worksheet: 4 });
  });

  it('start with one empty worksheet', () => {
    const empty = emptyState(sheet.view);
    expect(empty.worksheets).toEqual([emptyWorksheet(1, 'Sheet 1', sheet.view)]);
    expect(empty.currentWorksheetId).toBe(1);
  });
});

describe('project file names', () => {
  const date = new Date(2026, 9, 30, 9, 5, 7);

  it('put the date and time between the name and .json', () => {
    expect(projectFileName('Song', date)).toBe('Song.2026-10-30_09-05-07.json');
  });

  it('give back the name when opening such a file', () => {
    expect(projectNameFromFileName(projectFileName('my.song', date))).toBe('my.song');
    expect(projectNameFromFileName('other.json')).toBe('other');
  });

  it('mark security copies with "dump." and give back the project name when opening one', () => {
    expect(dumpFileName('Song', date)).toBe('dump.Song.2026-10-30_09-05-07.json');
    expect(projectNameFromFileName(dumpFileName('my.song', date))).toBe('my.song');
    expect(projectNameFromFileName('dump.json')).toBe('dump');
    expect(projectNameFromFileName('dump.notes.json')).toBe('dump.notes');
  });

  it('only use names that are valid file names', () => {
    expect(cleanProjectName('  a/b:c?  ')).toBe('abc');
    expect(cleanProjectName('song.json')).toBe('song');
    expect(cleanProjectName('song. ')).toBe('song');
    expect(cleanProjectName(' :? ')).toBeNull();
  });
});

describe('autosave', () => {
  it('restores what was saved', () => {
    const storage = new MemoryStorage() as unknown as Storage;
    expect(loadAutosave(storage)).toBeUndefined();
    saveAutosave(doc, storage);
    expect(loadAutosave(storage)).toEqual(doc);
  });

  it('takes over the autosave kept under the old project name', () => {
    const storage = new MemoryStorage();
    storage.setItem(LEGACY_AUTOSAVE_KEY, serializeProject(doc));
    expect(loadAutosave(storage as unknown as Storage)).toEqual(doc);
    expect(storage.getItem(AUTOSAVE_KEY)).toBe(serializeProject(doc));
    expect(storage.getItem(LEGACY_AUTOSAVE_KEY)).toBeNull();
    expect(loadAutosave(storage as unknown as Storage)).toEqual(doc);
  });

  it('prefers the autosave under the new name', () => {
    const storage = new MemoryStorage();
    const newer = { ...doc, name: 'newer' };
    storage.setItem(LEGACY_AUTOSAVE_KEY, serializeProject(doc));
    storage.setItem(AUTOSAVE_KEY, serializeProject(newer));
    expect(loadAutosave(storage as unknown as Storage)).toEqual(newer);
  });

  it('ignores unreadable data', () => {
    const storage = new MemoryStorage();
    storage.setItem(AUTOSAVE_KEY, '{ broken');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(loadAutosave(storage as unknown as Storage)).toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
