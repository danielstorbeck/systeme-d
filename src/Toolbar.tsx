import { useEffect, useRef, useState } from 'react';
import { DRUMS, drumFor, type Drum } from './drums';
import { DEFAULT_MODE, isMode, isOverlayMode, MODE_COMMANDS, type Command, MODE_KEYS, MODE_LABELS, MODES, readModeKey, type Mode } from './modes';
import { isKey, MAJOR_KEYS, MINOR_KEYS, type Key } from './keys';
import { MAX_PITCH, MIN_PITCH, parsePitch, pitchName } from './pitch';
import { MAX_BPM, MIN_BPM, parseBpm } from './playback';
import { isPlacement, nextPlacement, PLACEMENT_LABELS, PLACEMENTS, type Placement } from './ruler/pattern';
import { cleanProjectName } from './project';
import { isVoiceText } from './xsampa';
import { formatChord, parseChord, type Chord } from './chord';
import { isSound, isWaveform, SOUND_LABELS, SOUNDS, type Sound } from './sound';
import { FIRST_MARK } from './ruler/viewport';
import { HelpOverlay } from './HelpOverlay';
import { AboutOverlay } from './AboutOverlay';
import { TextOverlay } from './TextOverlay';
import whatText from './assets/what.md?raw';
import whyText from './assets/y.md?raw';
import { useHoverHelp } from './hoverHelp';

/** How far j and k scroll the help, why and what overlays. */
const HELP_SCROLL_STEP_PX = 60;

interface ToolbarProps {
  onGoToMark: (mark: number) => void;
  playing: boolean;
  /** Starts playback at the mark in the Mark field, or at the first mark if the field is empty. */
  onPlay: (fromMark: number) => void;
  onStop: () => void;
  /** Whether playback starts again at its start when it reaches its end. */
  loop: boolean;
  onLoopChange: (loop: boolean) => void;
  /** How pastes place what was copied against the rulers. */
  placement: Placement;
  onPlacementChange: (placement: Placement) => void;
  bpm: number;
  onBpmChange: (bpm: number) => void;
  onNewLane: () => void;
  /** Whether the lanes show their segment lines in an upper part. */
  segmentation: boolean;
  onSegmentationChange: (segmentation: boolean) => void;
  /** Whether the BPM lane is shown below the rulers. */
  bpmLane: boolean;
  onBpmLaneChange: (bpmLane: boolean) => void;
  /** Called with every mode that is set, help included. */
  onModeChange: (mode: Mode) => void;
  /** Called when a mode is set, e.g. to select the top lane in lane mode. */
  onModeEnter: (mode: Mode) => void;
  /** Called when a mode is left for another one; looking at the help in between doesn't count as leaving. */
  onModeLeave: (mode: Mode) => void;
  /** A key read as a command of a mode; true when next mode has put a rectangle whose pitch is to be set. */
  onCommand: (mode: Mode, command: Command) => number | undefined;
  /** Id of the highlighted block; undefined while no block is highlighted. */
  blockId: number | undefined;
  /** The Pitch field was left after next mode had put a rectangle, whether its pitch was confirmed or not. */
  onPitchDone: () => void;
  /** Key of the selected lane; undefined while no lane is selected. */
  laneKey: Key | undefined;
  onKeyChange: (key: Key) => void;
  /** Sound of the selected lane; undefined while no lane is selected. */
  laneSound: Sound | undefined;
  onSoundChange: (sound: Sound) => void;
  /** Pitch of the highlighted block; undefined while no block is highlighted. */
  pitch: number | undefined;
  /** Key of the highlighted block's lane; the pitch names are spelled in it. */
  pitchKey: Key | undefined;
  /** Sound of the highlighted block's lane; in a drum lane the list offers the drums instead of notes. */
  pitchSound: Sound | undefined;
  onPitchChange: (pitch: number) => void;
  /** Sung text of the highlighted block; it can only be edited in voice lanes. */
  text: string | undefined;
  onTextChange: (text: string) => void;
  /** Lyric of the highlighted block, in the normal spelling of its language; it can only be edited in voice lanes. */
  lyric: string | undefined;
  onLyricChange: (lyric: string) => void;
  /** Chord of the highlighted block; it can only be edited in lanes with a waveform sound. */
  chord: Chord | undefined;
  onChordChange: (chord: Chord) => void;
  projectName: string;
  onProjectNameChange: (name: string) => void;
  onSave: () => void;
  onOpen: (file: File) => void;
  /** Saves a security copy and starts over with only the main ruler; the tool bar then sets depeche mode. */
  onNew: () => void;
  /** Downloads the rectangles as MIDI files. */
  onMidiExport: () => void;
  /** Downloads the rectangles as a LilyPond score. */
  onScoreExport: () => void;
  /** Name of the current worksheet. */
  sheetName: string;
  onSheetNameChange: (name: string) => void;
  /** Adds an empty worksheet after the current one. */
  onNewSheet: () => void;
  /** Adds a copy of the current worksheet after it. */
  onCopySheet: () => void;
  /** While true, e.g. while the list of worksheets is open, the tool bar leaves the keys alone. */
  keysTaken: boolean;
}

/** Highest pitch first, so that up in the list is up in pitch, like rolling the wheel away from you. */
const PITCHES_HIGH_TO_LOW = Array.from({ length: MAX_PITCH - MIN_PITCH + 1 }, (_, i) => MAX_PITCH - i);

/** Accepts a whole number of at least FIRST_MARK; returns null for anything else. */
export function parseMark(text: string): number | null {
  if (!/^\s*\d+\s*$/.test(text)) return null;
  const mark = Number(text);
  return Number.isSafeInteger(mark) && mark >= FIRST_MARK ? mark : null;
}

/** Controls below the rulers. The bar itself has no visible frame, only its content. */
export function Toolbar({
  onGoToMark,
  playing,
  onPlay,
  onStop,
  loop,
  onLoopChange,
  placement,
  onPlacementChange,
  bpm,
  onBpmChange,
  onNewLane,
  segmentation,
  onSegmentationChange,
  bpmLane,
  onBpmLaneChange,
  onModeChange,
  onModeEnter,
  onModeLeave,
  onCommand,
  onPitchDone,
  blockId,
  laneKey,
  onKeyChange,
  laneSound,
  onSoundChange,
  pitch,
  pitchKey,
  pitchSound,
  onPitchChange,
  text: blockText,
  onTextChange,
  lyric: blockLyric,
  onLyricChange,
  chord,
  onChordChange,
  projectName,
  onProjectNameChange,
  onSave,
  onOpen,
  onNew,
  onMidiExport,
  onScoreExport,
  sheetName,
  onSheetNameChange,
  onNewSheet,
  onCopySheet,
  keysTaken,
}: ToolbarProps) {
  const sheetInputRef = useRef<HTMLInputElement>(null);
  const keysTakenRef = useRef(keysTaken);
  keysTakenRef.current = keysTaken;
  /** The explanation of the element under the mouse pointer, shown in the help window. */
  const { help: hoverHelp, warning } = useHoverHelp();
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState(false);
  const markInputRef = useRef<HTMLInputElement>(null);
  const [markFocused, setMarkFocused] = useState(false);
  const [mode, setMode] = useState<Mode>(DEFAULT_MODE);
  /** An "m" was typed; the next key names the mode. */
  const [modePending, setModePending] = useState(false);
  // The key listener reads these between renders.
  const modeRef = useRef(mode);
  const modePendingRef = useRef(modePending);
  const helpRef = useRef<HTMLDivElement>(null);
  /** The mode before help, about, why or what mode, which Escape goes back to. */
  const modeBeforeHelpRef = useRef<Mode>(DEFAULT_MODE);
  const onCommandRef = useRef(onCommand);
  onCommandRef.current = onCommand;
  const onPitchDoneRef = useRef(onPitchDone);
  onPitchDoneRef.current = onPitchDone;
  /** Next mode's new rectangle is getting its pitch; leaving the Pitch field moves the green line on. */
  const nextPitchRef = useRef(false);
  const leavePitchField = () => {
    if (!nextPitchRef.current) return;
    nextPitchRef.current = false;
    onPitchDoneRef.current();
  };
  /** A rectangle next mode has just put, whose Pitch field opens as soon as the fields show it. */
  const pendingPitchBlockRef = useRef<number | null>(null);
  // Runs after the render in which the fields (fieldsRef) belong to the new rectangle, which may be on another
  // lane, e.g. a drum lane, than the rectangle highlighted before.
  useEffect(() => {
    if (blockId === undefined || pendingPitchBlockRef.current !== blockId) return;
    pendingPitchBlockRef.current = null;
    nextPitchRef.current = true;
    if (!startPitch()) leavePitchField();
  }, [blockId]);
  const loopRef = useRef({ loop, onLoopChange });
  loopRef.current = { loop, onLoopChange };
  const placementRef = useRef({ placement, onPlacementChange });
  placementRef.current = { placement, onPlacementChange };
  const fileInputRef = useRef<HTMLInputElement>(null);
  const drums = pitchSound === 'drums';
  const textEditable = blockText !== undefined && pitchSound === 'voice';
  const [textDraft, setTextDraft] = useState(blockText ?? '');
  const textInvalid = textEditable && !isVoiceText(textDraft);
  // Show the text of a newly highlighted block; the user's own typing changes it to the same text.
  useEffect(() => {
    setTextDraft((draft) => (draft === blockText ? draft : (blockText ?? '')));
  }, [blockText]);
  const [lyricDraft, setLyricDraft] = useState(blockLyric ?? '');
  // Likewise for the lyric, which can be any text.
  useEffect(() => {
    setLyricDraft((draft) => (draft === blockLyric ? draft : (blockLyric ?? '')));
  }, [blockLyric]);
  const lyricInputRef = useRef<HTMLInputElement>(null);
  const [lyricFocused, setLyricFocused] = useState(false);
  const pitchSelectRef = useRef<HTMLSelectElement>(null);
  const [pitchFocused, setPitchFocused] = useState(false);
  /** The pitch being typed after p in content mode; null while the Pitch list is shown. */
  const [pitchEntry, setPitchEntry] = useState<string | null>(null);
  const [pitchEntryInvalid, setPitchEntryInvalid] = useState(false);
  /** The drum chosen in content mode, in a drum lane, until Enter makes it the rectangle's; null otherwise. */
  const [drumEntry, setDrumEntry] = useState<number | null>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const [textFocused, setTextFocused] = useState(false);
  // A typed pitch belongs to the rectangle it was started on.
  useEffect(() => {
    if (pitch === undefined || drums) setPitchEntry(null);
    if (pitch === undefined || !drums) setDrumEntry(null);
  }, [pitch, drums]);
  const chordEditable = chord !== undefined && pitchSound !== undefined && isWaveform(pitchSound);
  const chordText = chord === undefined ? '' : formatChord(chord);
  const [chordDraft, setChordDraft] = useState(chordText);
  const chordInvalid = chordEditable && parseChord(chordDraft) === null;
  // Show the chord of a newly highlighted block; the user's own typing changes it to the same chord.
  useEffect(() => {
    setChordDraft((draft) => {
      const typed = parseChord(draft);
      return typed !== null && formatChord(typed) === chordText ? draft : chordText;
    });
  }, [chordText]);
  const chordInputRef = useRef<HTMLInputElement>(null);
  const [chordFocused, setChordFocused] = useState(false);
  // The key listener reads these between renders.
  const fieldsRef = useRef({ pitch, drums, textEditable, chordEditable, onPitchChange });
  fieldsRef.current = { pitch, drums, textEditable, chordEditable, onPitchChange };
  const keyless = laneKey === undefined || laneSound === 'drums';
  const nameInvalid = cleanProjectName(projectName) === null;
  const [bpmText, setBpmText] = useState(String(bpm));
  const bpmInvalid = parseBpm(bpmText) === null;
  // Show a BPM that changed elsewhere, e.g. by opening a project; the user's own typing changes it to the same value.
  useEffect(() => {
    setBpmText((text) => (parseBpm(text) === bpm ? text : String(bpm)));
  }, [bpm]);

  /** Focuses the Mark field with its text selected for typing over. */
  const focusMark = () => {
    markInputRef.current?.focus();
    markInputRef.current?.select();
  };

  /**
   * Content mode's p: in a drum lane the Pitch list takes the keys, to choose a drum with the arrow keys or the drum
   * keys and confirm it with Enter; elsewhere a pitch is typed, e.g. 5a#, in a text field shown in its place.
   */
  const startPitch = (): boolean => {
    const { pitch, drums } = fieldsRef.current;
    if (pitch === undefined) return false;
    if (drums) {
      if (document.activeElement !== pitchSelectRef.current) setDrumEntry(drumFor(pitch).pitch);
      pitchSelectRef.current?.focus();
    } else {
      setPitchEntry('');
      setPitchEntryInvalid(false);
    }
    return true;
  };

  /** Content mode's drum keys: in a drum lane, the Pitch list shows that drum; Enter makes it the rectangle's. */
  const chooseDrum = (name: Drum['name']) => {
    const { pitch, drums } = fieldsRef.current;
    const drum = DRUMS.find((d) => d.name === name);
    if (pitch === undefined || !drums || !drum) return;
    setDrumEntry(drum.pitch);
    pitchSelectRef.current?.focus();
  };

  /** Content mode's v: the Chord field takes the keys, if the highlighted rectangle is in a lane with a waveform. */
  const startChord = () => {
    if (!fieldsRef.current.chordEditable) return;
    chordInputRef.current?.focus();
    chordInputRef.current?.select();
  };

  /** Content mode's t: the X-SAMPA field takes the keys, if the highlighted rectangle is in a voice lane. */
  const startText = () => {
    if (!fieldsRef.current.textEditable) return;
    textInputRef.current?.focus();
    textInputRef.current?.select();
  };

  /** Content mode's n: the Lyric field takes the keys, if the highlighted rectangle is in a voice lane. */
  const startLyric = () => {
    if (!fieldsRef.current.textEditable) return;
    lyricInputRef.current?.focus();
    lyricInputRef.current?.select();
  };

  /** Sheet mode's s: the Sheet field takes the keys, to rename the worksheet. */
  const startSheetName = () => {
    sheetInputRef.current?.focus();
    sheetInputRef.current?.select();
  };

  /** Sets a mode; going back to the mode before help or about keeps that mode's state, e.g. the selected lane. */
  const changeMode = (next: Mode, prepare = true) => {
    const left = isOverlayMode(modeRef.current) ? modeBeforeHelpRef.current : modeRef.current;
    if (!isOverlayMode(next) && next !== left) onModeLeave(left);
    if (isOverlayMode(next) && !isOverlayMode(modeRef.current)) modeBeforeHelpRef.current = modeRef.current;
    modeRef.current = next;
    setMode(next);
    onModeChange(next);
    const active = document.activeElement;
    if (
      active === markInputRef.current ||
      active === pitchSelectRef.current ||
      active === chordInputRef.current ||
      active === textInputRef.current ||
      active === lyricInputRef.current ||
      active === sheetInputRef.current
    ) {
      (active as HTMLElement).blur();
    }
    setPitchEntry(null);
    if (prepare) onModeEnter(next);
  };

  const setPending = (pending: boolean) => {
    modePendingRef.current = pending;
    setModePending(pending);
  };

  // "m" starts a mode command anywhere except in fields where letters are text; other keys are commands of the
  // mode (see MODE_COMMANDS).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Ctrl+Z undoes and Ctrl+Y or Ctrl+Shift+Z redoes the last change to the work, except in text fields, which
      // keep their own undo.
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.isComposing && (key === 'z' || key === 'y')) {
        const target = e.target instanceof Element ? e.target : null;
        if (target?.closest('textarea, [contenteditable="true"], input:not([type="range"]):not([type="checkbox"]):not([type="radio"])')) return;
        e.preventDefault();
        onCommandRef.current(modeRef.current, { action: key === 'y' || e.shiftKey ? 'redo' : 'undo' });
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || keysTakenRef.current) return;
      const target = e.target instanceof Element ? e.target : null;
      const inLetterField =
        target !== markInputRef.current &&
        !!target?.closest('textarea, input:not([inputmode="numeric"]):not([inputmode="decimal"])');
      if (!inLetterField) {
        const result = readModeKey(modePendingRef.current, e.key);
        if (result.pending !== modePendingRef.current) setPending(result.pending);
        if (result.consumed) {
          e.preventDefault();
          e.stopPropagation();
          if (result.mode) changeMode(result.mode);
        }
        if (result.consumed || result.pending) return;
      }
      // In next mode the Pitch list of a drum lane also takes content mode's drum keys.
      const drumCommand = MODE_COMMANDS.content[e.key.toLowerCase()];
      const command =
        modeRef.current === 'next' && target === pitchSelectRef.current && drumCommand?.action === 'drum'
          ? drumCommand
          : MODE_COMMANDS[modeRef.current]?.[e.key.toLowerCase()];
      if (command && !inLetterField) {
        e.preventDefault();
        e.stopPropagation();
        // Other commands, e.g. highlighting another rectangle, leave the Pitch list and drop a drum not yet confirmed.
        if (command.action !== 'drum' && command.action !== 'pitch' && document.activeElement === pitchSelectRef.current) {
          pitchSelectRef.current?.blur();
        }
        if (command.action === 'scroll') helpRef.current?.scrollBy({ top: command.offset * HELP_SCROLL_STEP_PX });
        else if (command.action === 'leave') changeMode(modeBeforeHelpRef.current, false);
        else if (command.action === 'loop') loopRef.current.onLoopChange(!loopRef.current.loop);
        else if (command.action === 'placement') placementRef.current.onPlacementChange(nextPlacement(placementRef.current.placement));
        else if (command.action === 'mark') focusMark();
        else if (command.action === 'pitch') startPitch();
        else if (command.action === 'text') startText();
        else if (command.action === 'lyric') startLyric();
        else if (command.action === 'sheetName') startSheetName();
        else if (command.action === 'chord') startChord();
        else if (command.action === 'drum') chooseDrum(command.drum);
        else {
          // Next mode put a rectangle; its Pitch field opens once it is highlighted (see below).
          const blockId = onCommandRef.current(modeRef.current, command);
          if (blockId !== undefined) pendingPitchBlockRef.current = blockId;
        }
        return;
      }
      // While the overview, the about box, the why box or the what box is open, other keys don't change the work behind it.
      if (isOverlayMode(modeRef.current) && !inLetterField && (e.key.length === 1 || e.key.startsWith('Arrow'))) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    // Capture, so that the keys of a mode command never reach the rulers' own shortcuts.
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const pitchClasses = ['toolbar-select', pitchFocused && 'active'].filter(Boolean).join(' ');
  const pitchEntryClasses = ['toolbar-input pitch active', pitchEntryInvalid && 'invalid'].filter(Boolean).join(' ');
  const chordClasses = ['toolbar-input chord', chordInvalid && 'invalid', chordFocused && 'active'].filter(Boolean).join(' ');
  const textClasses = ['toolbar-input text', textInvalid && 'invalid', textFocused && 'active'].filter(Boolean).join(' ');
  const lyricClasses = ['toolbar-input lyric', lyricFocused && 'active'].filter(Boolean).join(' ');
  const markClasses = ['toolbar-input', invalid && 'invalid', markFocused && 'active'].filter(Boolean).join(' ');

  const play = () => {
    if (text.trim() === '') {
      onPlay(FIRST_MARK);
      return;
    }
    const mark = parseMark(text);
    if (mark === null) setInvalid(true);
    else onPlay(mark);
  };

  return (
    <footer className="toolbar">
      {mode === 'help' && <HelpOverlay ref={helpRef} />}
      {mode === 'about' && <AboutOverlay />}
      {mode === 'why' && <TextOverlay ref={helpRef} text={whyText} className="why-overlay" label="Why Système D" />}
      {mode === 'what' && <TextOverlay ref={helpRef} text={whatText} className="what-overlay" label="What is in Système D" />}
      {/* Five rows, each a row label and its controls, snapped to a grid of 20 columns: rows of five take 4 columns per control, rows of four take 5. */}
      <div className="toolbar-grid">
        <span className="toolbar-row-label">Misc:</span>
        <label className="toolbar-field toolbar-cell span-4">
          Mode:
          <select
            className={modePending ? 'toolbar-select mode pending' : 'toolbar-select mode'}
            value={mode}
            data-help={`How key strokes are read. Type m and then ${MODES.map((m) => `${MODE_KEYS[m]} for ${MODE_LABELS[m]}`).join(', ')}`}
            onChange={(e) => {
              if (isMode(e.target.value)) changeMode(e.target.value);
            }}
          >
            {MODES.map((m) => (
              <option key={m} value={m}>
                {MODE_LABELS[m]}
              </option>
            ))}
          </select>
          {modePending && <span className="mode-pending">m…</span>}
        </label>
        <label className="toolbar-field toolbar-cell span-4">
          Mark:
          <input
            ref={markInputRef}
            className={markClasses}
            value={text}
            inputMode="numeric"
            spellCheck={false}
            aria-invalid={invalid}
            data-help="Press Enter to scroll this main-ruler mark to the left end"
            onFocus={() => setMarkFocused(true)}
            onBlur={() => setMarkFocused(false)}
            onChange={(e) => {
              setText(e.target.value);
              setInvalid(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') e.currentTarget.blur();
              if (e.key !== 'Enter') return;
              // The rulers only move once the number is confirmed.
              const mark = parseMark(text);
              if (mark === null) {
                setInvalid(true);
                return;
              }
              onGoToMark(mark);
              e.currentTarget.blur();
            }}
          />
        </label>
        <button
          type="button"
          className="toolbar-button play toolbar-cell span-4"
          data-help={playing ? 'Stop playback' : 'Play from the mark in the Mark field, or from mark 1 if it is empty'}
          onClick={playing ? onStop : play}
        >
          {playing ? 'Stop' : 'Play'}
        </button>
        <label className="toolbar-field toolbar-cell span-4">
          Loop:
          <select
            className="toolbar-select"
            value={loop ? 'on' : 'off'}
            data-help="At the end, playback starts again at its start (l in transport mode toggles this)"
            onChange={(e) => onLoopChange(e.target.value === 'on')}
          >
            <option value="on">On</option>
            <option value="off">Off</option>
          </select>
        </label>
        <label className="toolbar-field toolbar-cell span-4">
          BPM:
          <input
            className={bpmInvalid ? 'toolbar-input bpm invalid' : 'toolbar-input bpm'}
            value={bpmText}
            inputMode="decimal"
            spellCheck={false}
            aria-invalid={bpmInvalid}
            data-help={`Playback speed in beats per minute (${MIN_BPM}–${MAX_BPM}); a beat is a quarter of a main-ruler interval`}
            onChange={(e) => {
              setBpmText(e.target.value);
              const value = parseBpm(e.target.value);
              if (value !== null) onBpmChange(value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
            }}
            onBlur={() => setBpmText(String(bpm))}
          />
        </label>
        <span className="toolbar-row-label">Rectangles:</span>
        <label className="toolbar-field toolbar-cell span-4">
          Pitch:
          {pitchEntry !== null ? (
            <input
              className={pitchEntryClasses}
              value={pitchEntry}
              autoFocus
              spellCheck={false}
              autoComplete="off"
              placeholder={pitch === undefined ? '' : pitchName(pitch, pitchKey).replace(' ', '')}
              aria-invalid={pitchEntryInvalid}
              data-help="Type <octave><letter><accidental>, e.g. 5a# or 3bb, and press Enter; Enter alone or Esc keeps the pitch shown"
              onChange={(e) => {
                setPitchEntry(e.target.value);
                setPitchEntryInvalid(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') e.currentTarget.blur();
                if (e.key !== 'Enter') return;
                // Enter in the empty field confirms the pitch shown greyed out, e.g. the copy next mode gives a new rectangle.
                if (pitchEntry.trim() === '') {
                  e.currentTarget.blur();
                  return;
                }
                const typed = parsePitch(pitchEntry);
                if (typed === null) {
                  setPitchEntryInvalid(true);
                  return;
                }
                onPitchChange(typed);
                e.currentTarget.blur();
              }}
              onBlur={() => {
                setPitchEntry(null);
                leavePitchField();
              }}
            />
          ) : (
          <select
            ref={pitchSelectRef}
            className={pitchClasses}
            value={pitch === undefined ? '' : drums ? (drumEntry ?? drumFor(pitch).pitch) : pitch}
            disabled={pitch === undefined}
            data-help={
              pitch === undefined
                ? 'Click a rectangle, or roll the mouse wheel over it, to set its pitch'
                : drumEntry !== null
                  ? 'Press Enter to make the highlighted rectangle this drum; Esc keeps its drum'
                  : 'Pitch of the highlighted rectangle; rolling the mouse wheel over a rectangle changes it too'
            }
            onChange={(e) => {
              // A drum chosen with the keys after p or a drum key waits for Enter.
              if (drumEntry !== null) setDrumEntry(Number(e.target.value));
              else onPitchChange(Number(e.target.value));
            }}
            onFocus={() => setPitchFocused(true)}
            onBlur={() => {
              setPitchFocused(false);
              setDrumEntry(null);
              leavePitchField();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && drumEntry !== null && pitch !== undefined && drumEntry !== drumFor(pitch).pitch) {
                onPitchChange(drumEntry);
              }
              if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
            }}
          >
            {pitch === undefined && <option value="">–</option>}
            {drums
              ? DRUMS.map((drum) => (
                  <option key={drum.pitch} value={drum.pitch} data-help={drum.label}>
                    {drum.name}
                  </option>
                ))
              : PITCHES_HIGH_TO_LOW.map((p) => (
                  <option key={p} value={p}>
                    {pitchName(p, pitchKey)}
                  </option>
                ))}
          </select>
          )}
        </label>
        <label className="toolbar-field toolbar-cell span-4">
          Chord:
          <input
            ref={chordInputRef}
            className={chordClasses}
            value={chordEditable ? chordDraft : ''}
            disabled={!chordEditable}
            spellCheck={false}
            autoComplete="off"
            placeholder={chordEditable ? 'e.g. 4 7' : ''}
            aria-invalid={chordInvalid}
            data-help={
              chordEditable
                ? 'Notes played with the pitch of the highlighted rectangle, in semitones above it, separated by spaces: 4 7 is a major chord, 3 7 a minor one'
                : 'Highlight a rectangle in a lane with a waveform sound (sine, triangle, square, sawtooth) to give it a chord'
            }
            onChange={(e) => {
              setChordDraft(e.target.value);
              const typed = parseChord(e.target.value);
              if (typed !== null) onChordChange(typed);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
            }}
            onFocus={() => setChordFocused(true)}
            onBlur={() => {
              setChordFocused(false);
              setChordDraft(chordText);
            }}
          />
        </label>
        <label className="toolbar-field toolbar-cell span-4">
          X-SAMPA:
          <input
            ref={textInputRef}
            className={textClasses}
            value={textEditable ? textDraft : ''}
            disabled={!textEditable}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={textInvalid}
            data-help={
              textEditable
                ? 'What the highlighted rectangle sings, in X-SAMPA: pulmonic consonants and vowels, "~" after a vowel nasalizes it'
                : 'Highlight a rectangle in a Voice lane to edit what it sings'
            }
            onChange={(e) => {
              setTextDraft(e.target.value);
              if (isVoiceText(e.target.value)) onTextChange(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
            }}
            onFocus={() => setTextFocused(true)}
            onBlur={() => {
              setTextFocused(false);
              setTextDraft(blockText ?? '');
            }}
          />
        </label>
        <label className="toolbar-field toolbar-cell span-4">
          Lyric:
          <input
            ref={lyricInputRef}
            className={lyricClasses}
            value={textEditable ? lyricDraft : ''}
            disabled={!textEditable}
            autoComplete="off"
            data-help={
              textEditable
                ? 'The lyric of the highlighted rectangle, in the normal spelling of its language; it is not sung, but the MIDI and LilyPond exports take it'
                : 'Highlight a rectangle in a Voice lane to edit its lyric'
            }
            onChange={(e) => {
              setLyricDraft(e.target.value);
              onLyricChange(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
            }}
            onFocus={() => setLyricFocused(true)}
            onBlur={() => {
              setLyricFocused(false);
              setLyricDraft(blockLyric ?? '');
            }}
          />
        </label>
        <label className="toolbar-field toolbar-cell span-4">
          Placement:
          <select
            className="toolbar-select"
            value={placement}
            data-help="How pasting places what was copied: Exact keeps every edge on its ruler, Free goes to any line of the selected ruler, Quantized moves the edges to the nearest lines of the selected ruler, Scaled stretches the copy onto the selected ruler (r in pattern mode switches)"
            onChange={(e) => {
              if (isPlacement(e.target.value)) onPlacementChange(e.target.value);
            }}
          >
            {PLACEMENTS.map((p) => (
              <option key={p} value={p}>
                {PLACEMENT_LABELS[p]}
              </option>
            ))}
          </select>
        </label>
        <span className="toolbar-row-label">Lanes:</span>
        <button type="button" className="toolbar-button toolbar-cell span-4" data-help="Add a lane below the others, in every worksheet" onClick={onNewLane}>
          New lane
        </button>
        <label className="toolbar-field toolbar-cell span-4">
          Key:
          <select
            className="toolbar-select"
            value={laneKey ?? ''}
            disabled={keyless}
            data-help={
              laneKey === undefined
                ? 'Click a lane name to select a lane'
                : laneSound === 'drums'
                  ? 'Drums have no key'
                  : 'Key of the selected lane'
            }
            onChange={(e) => {
              if (isKey(e.target.value)) onKeyChange(e.target.value);
            }}
          >
            {laneKey === undefined && <option value="">–</option>}
            <optgroup label="Major">
              {MAJOR_KEYS.map((key) => (
                <option key={key} value={key}>
                  {key}
                </option>
              ))}
            </optgroup>
            <optgroup label="Minor">
              {MINOR_KEYS.map((key) => (
                <option key={key} value={key}>
                  {key}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <label className="toolbar-field toolbar-cell span-4">
          Sound:
          <select
            className="toolbar-select"
            value={laneSound ?? ''}
            disabled={laneSound === undefined}
            data-help={laneSound === undefined ? 'Click a lane name to select a lane' : 'Sound of the selected lane'}
            onChange={(e) => {
              if (isSound(e.target.value)) onSoundChange(e.target.value);
            }}
          >
            {laneSound === undefined && <option value="">–</option>}
            {SOUNDS.map((sound) => (
              <option key={sound} value={sound}>
                {SOUND_LABELS[sound]}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className={segmentation ? 'toolbar-button toggle on toolbar-cell span-4' : 'toolbar-button toggle toolbar-cell span-4'}
          aria-pressed={segmentation}
          data-help={
            segmentation
              ? 'Hide the segment lines above the lanes'
              : 'Show segment lines above the lanes: click there to set a line on a mark of the selected ruler, which needs a lighter background; click a line to remove it. Every lane also shows the lines of the BPM lane greyed out, as they are bar lines in the score too'
          }
          onClick={() => onSegmentationChange(!segmentation)}
        >
          Segmentation
        </button>
        <button
          type="button"
          className={bpmLane ? 'toolbar-button toggle on toolbar-cell span-4' : 'toolbar-button toggle toolbar-cell span-4'}
          aria-pressed={bpmLane}
          data-help={
            bpmLane
              ? 'Hide the BPM lane; the speeds set in it still apply'
              : 'Show the BPM lane below the rulers: click its upper part to set a segment line on a mark of the selected ruler (one with a lighter background) or remove one, click a segment to give it its own speed'
          }
          onClick={() => onBpmLaneChange(!bpmLane)}
        >
          BPM lane
        </button>
        <span className="toolbar-row-label">Sheet:</span>
        <label className="toolbar-field toolbar-cell span-4">
          Name:
          <input
            ref={sheetInputRef}
            className="toolbar-input sheet-name"
            value={sheetName}
            spellCheck={false}
            autoComplete="off"
            data-help="The name of the worksheet; m s then g lists the worksheets to go to another one"
            onChange={(e) => onSheetNameChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
            }}
          />
        </label>
        <button type="button" className="toolbar-button toolbar-cell span-4" data-help="Add an empty worksheet after this one and go to it" onClick={onNewSheet}>
          New sheet
        </button>
        <button
          type="button"
          className="toolbar-button toolbar-cell span-4"
          data-help="Copy this worksheet, with its sub-rulers, rectangles, segment lines and BPM lane, and go to the copy"
          onClick={onCopySheet}
        >
          Copy sheet
        </button>
        <button
          type="button"
          className="toolbar-button toolbar-cell span-4"
          data-help="Download the worksheet's rectangles as MIDI files: <name>.<sheet>.<date_time>.all.mid with every lane, then one file per lane"
          onClick={onMidiExport}
        >
          Midi export
        </button>
        <button
          type="button"
          className="toolbar-button toolbar-cell span-4"
          data-help="Download the worksheet's rectangles as a LilyPond score, <name>.<sheet>.<date_time>.ly: a staff per lane, bars from the lane's segment lines, or else from the BPM lane's"
          onClick={onScoreExport}
        >
          Score export
        </button>
        <span className="toolbar-row-label">Project:</span>
        <label className="toolbar-field toolbar-cell span-4">
          Name:
          <input
            className={nameInvalid ? 'toolbar-input project-name invalid' : 'toolbar-input project-name'}
            value={projectName}
            spellCheck={false}
            aria-invalid={nameInvalid}
            data-help="File name for saving all worksheets; the date and time are added when saving"
            onChange={(e) => onProjectNameChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
            }}
          />
        </label>
        <button
          type="button"
          className="toolbar-button toolbar-cell span-4"
          disabled={nameInvalid}
          data-help="Download the project as <name>.<date_time>.json"
          onClick={onSave}
        >
          Save
        </button>
        <button
          type="button"
          className="toolbar-button toolbar-cell span-4"
          data-help="Open a project file, replacing the current work"
          onClick={() => fileInputRef.current?.click()}
        >
          Open…
        </button>
        <button
          type="button"
          className="toolbar-button toolbar-cell span-4"
          data-help="Download a security copy as dump.<name>.<date_time>.json, then start over with one worksheet with only the main ruler and the default settings"
          onClick={() => {
            onNew();
            setPending(false);
            changeMode('depeche');
          }}
        >
          New
        </button>
        <button
          type="button"
          className="toolbar-button toolbar-cell span-4"
          data-help="Show the overview of the keyboard shortcuts, like m h; Esc closes it"
          onClick={(e) => {
            e.currentTarget.blur();
            setPending(false);
            changeMode('help');
          }}
        >
          Help
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            // Reset so that choosing the same file again still triggers a change.
            e.target.value = '';
            if (file) onOpen(file);
          }}
        />
      </div>
      {/* The help window: a warning, shown inverted; else the explanation of the element under the mouse pointer; else
          how to find help. */}
      <aside className={warning !== undefined ? 'toolbar-help warning' : 'toolbar-help'} aria-live="polite">
        {warning !== undefined ? (
          <p className="hint">{warning}</p>
        ) : hoverHelp !== undefined ? (
          <p className="hint">{hoverHelp}</p>
        ) : (
          <>
            <p className="hint">Press the &quot;Help&quot; button or type &quot;m&quot; and then &quot;h&quot; to explain the keyboard commands.</p>
            <p className="hint">Move the mouse pointer over any UI element to display an explanation here.</p>
            <p className="hint">With the mouse:</p>
            <ul className="hint">
              <li>Drag, or roll the wheel, to move along the rulers.</li>
              <li>Click a ruler to select it.</li>
              <li>Press in a lane and drag to draw a rectangle over the intervals of the selected ruler.</li>
              <li>Click a rectangle to highlight it; hold the button down on it to hear it.</li>
              <li>Roll the wheel over a rectangle to change its pitch.</li>
              <li>Click a lane name to select the lane; roll the wheel over its volume to change it.</li>
              <li>With &quot;Segmentation&quot; on, click above a lane to set a segment line on a mark of the selected ruler, if it has a lighter background, or to remove a line. Every lane also shows the BPM lane's lines greyed out: they are bar lines in the score too, and a lane without lines of its own takes its bars from them.</li>
              <li>With &quot;BPM lane&quot; on, click its upper part to set or remove a segment line, and a segment to type its own speed.</li>
            </ul>
            <p className="hint">With mouse and keyboard:</p>
            <ul className="hint">
              <li>Ctrl + wheel, or pinch on a trackpad, zooms at the mouse pointer.</li>
              <li>Ctrl + drag on a sub-ruler moves it, with the rulers derived from it, against its parent.</li>
              <li>Shift + wheel, or a sideways trackpad swipe, moves along the rulers even over a rectangle, without changing its pitch.</li>
              <li>Ctrl + Z undoes the last change to the project, Ctrl + Y redoes it (z and y without Ctrl do the same).</li>
            </ul>
          </>
        )}
      </aside>
    </footer>
  );
}
