import { useCallback, useEffect, useRef, useState } from 'react';
import { showWarning } from './hoverHelp';
import type { Chord } from './chord';
import type { Key } from './keys';
import { exportMidi } from './midi';
import { DEFAULT_BPM } from './playback';
import { exportScore } from './score';
import type { Sound } from './sound';
import {
  cleanProjectName,
  DEFAULT_PROJECT_NAME,
  dumpFileName,
  emptyState,
  loadAutosave,
  midiFileNames,
  NEW_PROJECT_NAME,
  parseProject,
  projectFileName,
  projectNameFromFileName,
  saveAutosave,
  scoreFileName,
  serializeProject,
  toDocument,
  DEFAULT_SETTINGS,
  type ProjectSettings,
  type ProjectDocument,
  type WorkspaceState,
} from './project';
import type { Placement } from './ruler/pattern';
import { RulerWorkspace, type RulerWorkspaceHandle, type WorksheetEntry } from './ruler/RulerWorkspace';
import { withSegments } from './ruler/worksheets';
import { Toolbar } from './Toolbar';
import { WorksheetPicker } from './WorksheetPicker';
import { DEFAULT_MODE, type Command, type Mode } from './modes';

/** Changes are written to localStorage this long after the last one. */
const AUTOSAVE_DELAY_MS = 500;
/** "New" zooms so that this many main-ruler marks, from mark 1 on, are visible. */
const NEW_PROJECT_MARK_COUNT = 7;

/** Lets the browser download the project as a JSON file with the given name. */
function download(fileName: string, doc: ProjectDocument): void {
  downloadBlob(fileName, new Blob([serializeProject(doc)], { type: 'application/json' }));
}

function downloadBlob(fileName: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  // Some browsers start reading the file only after the click has returned.
  window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

const REVOKE_DELAY_MS = 10_000;
/** Browsers may drop downloads that start at the same moment, so the MIDI files follow each other at this pace. */
const DOWNLOAD_SPACING_MS = 250;

/** The worksheet shown, with the lanes as they are in it (with its segment lines). */
function currentSheet(state: WorkspaceState) {
  const sheet = state.worksheets.find((s) => s.id === state.currentWorksheetId) ?? state.worksheets[0];
  return { sheet, lanes: withSegments(state.lanes, sheet.segments) };
}

export function App() {
  const workspaceRef = useRef<RulerWorkspaceHandle>(null);
  const [restored] = useState(loadAutosave);
  const [projectName, setProjectName] = useState(restored?.name ?? DEFAULT_PROJECT_NAME);
  const projectNameRef = useRef(projectName);
  projectNameRef.current = projectName;
  const [bpm, setBpm] = useState(restored?.bpm ?? DEFAULT_BPM);
  const bpmRef = useRef(bpm);
  bpmRef.current = bpm;
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(restored?.settings.loop ?? DEFAULT_SETTINGS.loop);
  const [segmentation, setSegmentation] = useState(restored?.settings.segmentation ?? DEFAULT_SETTINGS.segmentation);
  const [bpmLane, setBpmLane] = useState(restored?.settings.bpmLane ?? DEFAULT_SETTINGS.bpmLane);
  const [placement, setPlacement] = useState<Placement>(restored?.settings.placement ?? DEFAULT_SETTINGS.placement);
  /** The settings saved with the project. */
  const settings: ProjectSettings = { loop, segmentation, bpmLane, placement };
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const applySettings = (settings: ProjectSettings) => {
    setLoop(settings.loop);
    setSegmentation(settings.segmentation);
    setBpmLane(settings.bpmLane);
    setPlacement(settings.placement);
  };
  const [mode, setMode] = useState<Mode>(DEFAULT_MODE);
  const [laneKey, setLaneKey] = useState<Key | undefined>();
  const [laneSound, setLaneSound] = useState<Sound | undefined>();
  const [pitch, setPitch] = useState<number | undefined>();
  /** Id of the highlighted block. */
  const [blockId, setBlockId] = useState<number | undefined>();
  /** Key of the highlighted block's lane, which spells the pitch names. */
  const [pitchKey, setPitchKey] = useState<Key | undefined>();
  /** Sound of the highlighted block's lane; with drums the pitches are drums. */
  const [pitchSound, setPitchSound] = useState<Sound | undefined>();
  /** Sung text of the highlighted block. */
  const [text, setText] = useState<string | undefined>();
  /** Lyric of the highlighted block. */
  const [lyric, setLyric] = useState<string | undefined>();
  /** Chord of the highlighted block. */
  const [chord, setChord] = useState<Chord | undefined>();
  const [worksheets, setWorksheets] = useState<WorksheetEntry[]>([]);
  const [sheetId, setSheetId] = useState<number | undefined>();
  const sheetName = worksheets.find((sheet) => sheet.id === sheetId)?.name ?? '';
  /** The list of worksheets that g in sheet mode shows. */
  const [pickerOpen, setPickerOpen] = useState(false);

  const autosaveNow = useCallback(() => {
    const workspace = workspaceRef.current;
    if (workspace) saveAutosave(toDocument(projectNameRef.current, workspace.getState(), bpmRef.current, settingsRef.current));
  }, []);

  // Changes are saved shortly after they happen; the view (pan and zoom) is saved along with them
  // and whenever the page is hidden or closed.
  const timerRef = useRef(0);
  const scheduleAutosave = useCallback(() => {
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(autosaveNow, AUTOSAVE_DELAY_MS);
  }, [autosaveNow]);

  useEffect(scheduleAutosave, [projectName, bpm, loop, segmentation, bpmLane, placement, scheduleAutosave]);

  useEffect(() => {
    const flush = () => {
      window.clearTimeout(timerRef.current);
      autosaveNow();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      flush();
    };
  }, [autosaveNow]);

  const save = () => {
    const workspace = workspaceRef.current;
    const name = cleanProjectName(projectName);
    if (!workspace) return;
    if (name === null) {
      showWarning('The project needs a name to be saved: type one in the Name field.');
      return;
    }
    download(projectFileName(name, new Date()), toDocument(name, workspace.getState(), bpm, settings));
  };

  /** The project's name for file names, and the current worksheet's after it: "<project>.<sheet>". */
  const exportStem = (worksheetName: string) =>
    `${cleanProjectName(projectName) ?? NEW_PROJECT_NAME}.${cleanProjectName(worksheetName) ?? 'sheet'}`;

  /** Downloads the current worksheet's blocks as MIDI files: one with all lanes, then one per lane (see exportMidi). */
  const exportMidiFiles = () => {
    const workspace = workspaceRef.current;
    if (!workspace) return;
    const { sheet, lanes } = currentSheet(workspace.getState());
    const files = exportMidi(`${projectName}: ${sheet.name}`, lanes, sheet.blocks, bpm, sheet.tempo);
    if (files.length === 0) {
      showWarning('There is nothing to export: no lane of this worksheet has any rectangles.');
      return;
    }
    const fileNames = midiFileNames(exportStem(sheet.name), files.map((file) => file.label), new Date());
    files.forEach((file, i) => {
      const blob = new Blob([file.bytes], { type: 'audio/midi' });
      window.setTimeout(() => downloadBlob(fileNames[i], blob), i * DOWNLOAD_SPACING_MS);
    });
  };

  /**
   * Downloads the current worksheet's blocks as a LilyPond score, titled with the worksheet's name under the project's,
   * named "<project>.<sheet>.<date_time>.ly" (see exportScore).
   */
  const exportScoreFile = () => {
    const workspace = workspaceRef.current;
    if (!workspace) return;
    const { sheet, lanes } = currentSheet(workspace.getState());
    const score = exportScore(sheet.name, lanes, sheet.blocks, bpm, projectName, sheet.tempo);
    if (score === undefined) {
      showWarning('There is nothing to export: no lane of this worksheet has any rectangles.');
      return;
    }
    downloadBlob(scoreFileName(exportStem(sheet.name), new Date()), new Blob([score], { type: 'text/x-lilypond;charset=utf-8' }));
  };

  /** Sheet mode's commands, but s, which the tool bar handles. */
  const worksheetCommand = (command: Command) => {
    const workspace = workspaceRef.current;
    if (!workspace) return;
    if (command.action === 'newSheet') workspace.newWorksheet();
    else if (command.action === 'copySheet') workspace.copyWorksheet();
    else if (command.action === 'goSheet') setPickerOpen(true);
    else if (command.action === 'deleteSheet') {
      if (worksheets.length <= 1) showWarning('The last worksheet cannot be deleted.');
      else workspace.deleteWorksheet();
    }
  };

  /**
   * Starts over: first downloads a security copy of the current work as dump.<name>.<date_time>.json (always, even
   * right after saving), then keeps one worksheet with only the main ruler, zoomed so that marks 1 to 7 fill the width, with the default settings (looping, segmentation and the BPM lane off, Exact placement), the default speed and
   * the name "unnamed". The tool bar sets depeche mode.
   */
  const startNew = () => {
    const workspace = workspaceRef.current;
    if (!workspace) return;
    const state = workspace.getState();
    const name = cleanProjectName(projectName) ?? NEW_PROJECT_NAME;
    download(dumpFileName(name, new Date()), toDocument(name, state, bpm, settings));
    workspace.loadState(emptyState(currentSheet(state).sheet.view));
    workspace.showFirstMarks(NEW_PROJECT_MARK_COUNT);
    applySettings(DEFAULT_SETTINGS);
    setBpm(DEFAULT_BPM);
    setProjectName(NEW_PROJECT_NAME);
  };

  const open = async (file: File) => {
    let doc;
    try {
      doc = parseProject(await file.text());
    } catch (error) {
      showWarning(`Could not open "${file.name}".\n${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    if (!window.confirm(`Open "${file.name}"? This replaces the current work.`)) return;
    workspaceRef.current?.loadState(doc);
    setProjectName(projectNameFromFileName(file.name) || doc.name);
    setBpm(doc.bpm);
    applySettings(doc.settings);
  };

  return (
    <main className="app">
      <RulerWorkspace
        ref={workspaceRef}
        initialState={restored}
        onChange={scheduleAutosave}
        bpm={bpm}
        onBpmChange={setBpm}
        loop={loop}
        mode={mode}
        segmentation={segmentation}
        bpmLane={bpmLane}
        placement={placement}
        onPlayingChange={setPlaying}
        onWorksheetsChange={(list, id) => {
          setWorksheets(list);
          setSheetId(id);
        }}
        onSelectedLaneChange={(lane) => {
          setLaneKey(lane?.key);
          setLaneSound(lane?.sound);
        }}
        onHighlightedBlockChange={(block, lane) => {
          setBlockId(block?.id);
          setPitch(block?.pitch);
          setText(block?.text);
          setLyric(block?.lyric);
          setChord(block?.chord);
          setPitchKey(lane?.key);
          setPitchSound(lane?.sound);
        }}
      />
      <Toolbar
        onGoToMark={(mark) => workspaceRef.current?.goToMark(mark)}
        playing={playing}
        onPlay={(mark) => workspaceRef.current?.play(mark)}
        onStop={() => workspaceRef.current?.stop()}
        loop={loop}
        onLoopChange={setLoop}
        placement={placement}
        onPlacementChange={setPlacement}
        bpm={bpm}
        onBpmChange={setBpm}
        onNewLane={() => workspaceRef.current?.addLane()}
        segmentation={segmentation}
        onSegmentationChange={setSegmentation}
        bpmLane={bpmLane}
        onBpmLaneChange={setBpmLane}
        onModeChange={setMode}
        onModeEnter={(mode) => workspaceRef.current?.enterMode(mode)}
        onModeLeave={(mode) => workspaceRef.current?.leaveMode(mode)}
        onCommand={(mode, command) => {
          if (mode !== 'sheet' || command.action === 'undo' || command.action === 'redo') return workspaceRef.current?.runCommand(mode, command);
          worksheetCommand(command);
          return undefined;
        }}
        onPitchDone={() => workspaceRef.current?.finishNext()}
        blockId={blockId}
        laneKey={laneKey}
        laneSound={laneSound}
        onSoundChange={(sound) => workspaceRef.current?.setSelectedLaneSound(sound)}
        onKeyChange={(key) => workspaceRef.current?.setSelectedLaneKey(key)}
        pitch={pitch}
        pitchKey={pitchKey}
        pitchSound={pitchSound}
        onPitchChange={(p) => workspaceRef.current?.setHighlightedPitch(p)}
        text={text}
        onTextChange={(t) => workspaceRef.current?.setHighlightedText(t)}
        lyric={lyric}
        onLyricChange={(l) => workspaceRef.current?.setHighlightedLyric(l)}
        chord={chord}
        onChordChange={(c) => workspaceRef.current?.setHighlightedChord(c)}
        projectName={projectName}
        onProjectNameChange={setProjectName}
        onSave={save}
        onOpen={open}
        onNew={startNew}
        onMidiExport={exportMidiFiles}
        onScoreExport={exportScoreFile}
        sheetName={sheetName}
        onSheetNameChange={(name) => workspaceRef.current?.renameWorksheet(name)}
        onNewSheet={() => workspaceRef.current?.newWorksheet()}
        onCopySheet={() => workspaceRef.current?.copyWorksheet()}
        keysTaken={pickerOpen}
      />
      {pickerOpen && sheetId !== undefined && (
        <WorksheetPicker
          worksheets={worksheets}
          currentId={sheetId}
          onPick={(id) => {
            setPickerOpen(false);
            workspaceRef.current?.switchWorksheet(id);
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </main>
  );
}
