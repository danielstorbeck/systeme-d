import { describe, expect, it } from 'vitest';
import { HELP_ORDER, isOverlayMode, MODE_COMMANDS, MODE_KEYS, MODES, modeHelp, readModeKey } from '../modes';

describe('mode commands', () => {
  it('reads "m" and then the mode key', () => {
    expect(readModeKey(false, 'm')).toEqual({ pending: true, consumed: true });
    expect(readModeKey(true, 'e')).toEqual({ pending: false, mode: 'extension', consumed: true });
    expect(readModeKey(true, 'd')).toEqual({ pending: false, mode: 'depeche', consumed: true });
    expect(readModeKey(true, 'E')).toMatchObject({ mode: 'extension' });
  });

  it('waits through modifier keys and swallows an unknown mode key', () => {
    expect(readModeKey(true, 'Shift')).toEqual({ pending: true, consumed: false });
    expect(readModeKey(true, 'x')).toEqual({ pending: false, mode: undefined, consumed: true });
  });

  it('leaves other keys alone', () => {
    expect(readModeKey(false, 'g')).toEqual({ pending: false, consumed: false });
    expect(readModeKey(false, '5')).toEqual({ pending: false, consumed: false });
  });
});

describe('about mode', () => {
  it('is set with "m a", shows a box over the work like help mode, and Esc goes back', () => {
    expect(readModeKey(true, 'a')).toMatchObject({ mode: 'about' });
    expect(MODE_COMMANDS.about).toEqual({ escape: { action: 'leave' } });
    expect(isOverlayMode('about')).toBe(true);
    expect(isOverlayMode('help')).toBe(true);
    expect(isOverlayMode('depeche')).toBe(false);
  });
});

describe('why mode', () => {
  it('is set with "m y", shows a box over the work like help mode, scrolls with j and k, and Esc goes back', () => {
    expect(readModeKey(true, 'y')).toMatchObject({ mode: 'why' });
    expect(MODE_COMMANDS.why).toEqual({
      j: { action: 'scroll', offset: 1 },
      k: { action: 'scroll', offset: -1 },
      escape: { action: 'leave' },
    });
    expect(isOverlayMode('why')).toBe(true);
    expect(HELP_ORDER).toContain('why');
  });
});

describe('what mode', () => {
  it('is set with "m w", shows a box over the work like why mode, scrolls with j and k, and Esc goes back', () => {
    expect(readModeKey(true, 'w')).toMatchObject({ mode: 'what' });
    expect(MODE_COMMANDS.what).toEqual(MODE_COMMANDS.why);
    expect(isOverlayMode('what')).toBe(true);
    expect(HELP_ORDER).toContain('what');
  });
});

describe('undo and redo', () => {
  it('are z and y in every mode but the overlays', () => {
    for (const mode of MODES) {
      const expected = isOverlayMode(mode) ? undefined : { action: 'undo' };
      expect(MODE_COMMANDS[mode].z).toEqual(expected);
      expect(MODE_COMMANDS[mode].y).toEqual(isOverlayMode(mode) ? undefined : { action: 'redo' });
    }
  });
});

describe('sheet mode', () => {
  it('is set with "m s" and copies, creates, renames, goes to and deletes worksheets with c, n, s, g and d', () => {
    expect(readModeKey(true, 's')).toMatchObject({ mode: 'sheet' });
    expect(MODE_COMMANDS.sheet).toEqual({
      c: { action: 'copySheet' },
      n: { action: 'newSheet' },
      s: { action: 'sheetName' },
      g: { action: 'goSheet' },
      d: { action: 'deleteSheet' },
      z: { action: 'undo' },
      y: { action: 'redo' },
    });
  });
});

describe('content mode', () => {
  it('is set with "m c", moves the highlight with h, j, k and l and goes to the fields with p and t', () => {
    expect(readModeKey(true, 'c')).toMatchObject({ mode: 'content' });
    expect(MODE_COMMANDS.content.h).toEqual({ action: 'highlight', direction: 'left' });
    expect(MODE_COMMANDS.content.k).toEqual({ action: 'highlight', direction: 'up' });
    expect(MODE_COMMANDS.content.p).toEqual({ action: 'pitch' });
    expect(MODE_COMMANDS.content.t).toEqual({ action: 'text' });
    expect(MODE_COMMANDS.content.n).toEqual({ action: 'lyric' });
    expect(MODE_COMMANDS.content.v).toEqual({ action: 'chord' });
    expect(MODE_COMMANDS.content.i).toEqual({ action: 'listen' });
    expect(MODE_COMMANDS.content.o).toEqual({ action: 'silence' });
  });

  it('chooses a drum with b, s, f, g, c, r, q, w and e', () => {
    const drums = Object.fromEntries('bsfgcrqwe'.split('').map((key) => [key, MODE_COMMANDS.content[key]]));
    expect(drums).toEqual({
      b: { action: 'drum', drum: 'bd' },
      s: { action: 'drum', drum: 'sn' },
      f: { action: 'drum', drum: 'hc' },
      g: { action: 'drum', drum: 'ho' },
      c: { action: 'drum', drum: 'cr' },
      r: { action: 'drum', drum: 'rd' },
      q: { action: 'drum', drum: 't1' },
      w: { action: 'drum', drum: 't2' },
      e: { action: 'drum', drum: 't3' },
    });
  });

  it('gives each content mode command its own key', () => {
    const keys = modeHelp('content').map((row) => row.keys).filter((keys) => keys.length === 1);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('lane mode', () => {
  it('is set with "m l"', () => {
    expect(readModeKey(true, 'l')).toMatchObject({ mode: 'lane' });
  });
});

describe('ruler mode', () => {
  it('is set with "m r" and reads n as deriving a ruler', () => {
    expect(readModeKey(true, 'r')).toMatchObject({ mode: 'ruler' });
    expect(MODE_COMMANDS.ruler?.n).toEqual({ action: 'derive' });
    expect(MODE_COMMANDS.lane.n).toEqual({ action: 'create' });
  });
});

describe('help mode', () => {
  it('is set with "m h", scrolls with j and k and closes with Escape', () => {
    expect(readModeKey(true, 'h')).toMatchObject({ mode: 'help' });
    expect(MODE_COMMANDS.help.j).toEqual({ action: 'scroll', offset: 1 });
    expect(MODE_COMMANDS.help.k).toEqual({ action: 'scroll', offset: -1 });
    expect(MODE_COMMANDS.help.escape).toEqual({ action: 'leave' });
  });

  it('explains every mode, help first, and every command of each mode', () => {
    expect(HELP_ORDER[0]).toBe('help');
    expect([...HELP_ORDER].sort()).toEqual([...MODES].sort());
    for (const mode of MODES) {
      const keys = modeHelp(mode).flatMap((row) =>
        row.keys === 'Esc' ? ['escape'] : row.keys === '0–9' ? [...'0123456789'] : [row.keys.toLowerCase()],
      );
      for (const key of Object.keys(MODE_COMMANDS[mode])) expect(keys).toContain(key);
    }
  });

  it('gives every mode its own key', () => {
    expect(new Set(Object.values(MODE_KEYS)).size).toBe(MODES.length);
  });
});

describe('border mode', () => {
  it('is set with "m b" and moves the borders with s, g, h and l', () => {
    expect(readModeKey(true, 'b')).toMatchObject({ mode: 'border' });
    expect(MODE_COMMANDS.border.s).toEqual({ action: 'border', side: 'left', offset: -1 });
    expect(MODE_COMMANDS.border.g).toEqual({ action: 'border', side: 'left', offset: 1 });
    expect(MODE_COMMANDS.border.h).toEqual({ action: 'border', side: 'right', offset: -1 });
    expect(MODE_COMMANDS.border.l).toEqual({ action: 'border', side: 'right', offset: 1 });
    expect(MODE_COMMANDS.border.r).toEqual({ action: 'hide' });
  });
});

describe('border mode keys', () => {
  it('no longer reads a and ö', () => {
    expect(MODE_COMMANDS.border.a).toBeUndefined();
    expect(MODE_COMMANDS.border['ö']).toBeUndefined();
  });
});

describe('transport mode', () => {
  it('is set with "m t" and reads p, s, r and l', () => {
    expect(readModeKey(true, 't')).toMatchObject({ mode: 'transport' });
    expect(MODE_COMMANDS.transport.p).toEqual({ action: 'play' });
    expect(MODE_COMMANDS.transport.s).toEqual({ action: 'stop' });
    expect(MODE_COMMANDS.transport.r).toEqual({ action: 'reset' });
    expect(MODE_COMMANDS.transport.l).toEqual({ action: 'loop' });
  });
});

describe('next mode', () => {
  it('is set with "m n" and reads digits, Backspace, Esc, r, p, z and y', () => {
    expect(readModeKey(true, 'n')).toMatchObject({ mode: 'next' });
    expect(MODE_COMMANDS.next['0']).toEqual({ action: 'digit', digit: 0 });
    expect(MODE_COMMANDS.next['7']).toEqual({ action: 'digit', digit: 7 });
    expect(MODE_COMMANDS.next.backspace).toEqual({ action: 'erase' });
    expect(MODE_COMMANDS.next.escape).toEqual({ action: 'clear' });
    expect(MODE_COMMANDS.next.r).toEqual({ action: 'space' });
    expect(MODE_COMMANDS.next.p).toEqual({ action: 'rectangle' });
    expect(MODE_COMMANDS.next.z).toEqual({ action: 'undo' });
    expect(MODE_COMMANDS.next.h).toEqual({ action: 'line', direction: 'left' });
    expect(MODE_COMMANDS.next.j).toEqual({ action: 'line', direction: 'down' });
    expect(MODE_COMMANDS.next.y).toEqual({ action: 'redo' });
  });

  it('describes the digits in one row of the help', () => {
    const rows = modeHelp('next');
    expect(rows.filter((row) => /^\d$/.test(row.keys))).toEqual([]);
    expect(rows.some((row) => row.keys === '0–9')).toBe(true);
  });
});

describe('pattern mode', () => {
  it('is set with "m p" and reads h, j, k, l, a, s, d, c, z and y', () => {
    expect(readModeKey(true, 'p')).toMatchObject({ mode: 'pattern' });
    expect(MODE_COMMANDS.pattern.h).toEqual({ action: 'highlight', direction: 'left' });
    expect(MODE_COMMANDS.pattern.k).toEqual({ action: 'highlight', direction: 'up' });
    expect(MODE_COMMANDS.pattern.a).toEqual({ action: 'choose', scope: 'all' });
    expect(MODE_COMMANDS.pattern.s).toEqual({ action: 'choose', scope: 'lane' });
    expect(MODE_COMMANDS.pattern.d).toEqual({ action: 'choose', scope: 'one' });
    expect(MODE_COMMANDS.pattern.c).toEqual({ action: 'copy' });
    expect(MODE_COMMANDS.pattern.p).toEqual({ action: 'cursor' });
    expect(MODE_COMMANDS.pattern.v).toEqual({ action: 'paste' });
    expect(MODE_COMMANDS.pattern.i).toEqual({ action: 'integrate' });
    expect(MODE_COMMANDS.pattern.o).toEqual({ action: 'overwrite' });
    expect(MODE_COMMANDS.pattern.t).toEqual({ action: 'trim' });
    expect(MODE_COMMANDS.pattern.x).toEqual({ action: 'cut' });
    expect(MODE_COMMANDS.pattern.z).toEqual({ action: 'undo' });
    expect(MODE_COMMANDS.pattern.y).toEqual({ action: 'redo' });
  });
});
