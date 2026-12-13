import { describe, expect, it } from 'vitest';
import { MAX_STEPS, record, redo, settle, startHistory, undo, type History } from '../history';

/** Work is a string here, its own key; the screen a number. */
const keyOf = (doc: string) => doc;
const start = (doc: string) => startHistory<string, number>(doc, doc);
const change = (history: History<string, number>, doc: string, ui = 0, merge = false) => record(history, doc, doc, ui, merge);

describe('the undo history', () => {
  it('makes a step of each change, with the screen as it was when the change began', () => {
    const h = change(change(start('a'), 'b', 1), 'c', 2);
    expect(h.past).toEqual([
      { doc: 'a', ui: 1 },
      { doc: 'b', ui: 2 },
    ]);
    expect(h.present).toBe('c');
  });

  it('makes no step when the key stays the same', () => {
    const h = record(start('a'), 'a, seen otherwise', 'a', 1, false);
    expect(h.past).toEqual([]);
    expect(h.present).toBe('a, seen otherwise');
  });

  it('merges changes made during one input into one step', () => {
    const h = change(change(start('a'), 'b', 1), 'c', 1, true);
    expect(h.past).toEqual([{ doc: 'a', ui: 1 }]);
    expect(h.present).toBe('c');
    // The first change can't be merged into a step that isn't there.
    expect(change(start('a'), 'b', 1, true).past).toEqual([{ doc: 'a', ui: 1 }]);
  });

  it('undoes and redoes step by step, keeping the screen of each side', () => {
    const h = change(change(start('a'), 'b', 1), 'c', 2);
    const back = undo(h, 3, keyOf)!;
    expect(back.step).toEqual({ doc: 'b', ui: 2 });
    expect(back.history.present).toBe('b');
    expect(back.history.presentKey).toBe('b');
    const again = redo(back.history, 4, keyOf)!;
    expect(again.step).toEqual({ doc: 'c', ui: 3 });
    expect(again.history.past).toEqual([
      { doc: 'a', ui: 1 },
      { doc: 'b', ui: 4 },
    ]);
    expect(undo(start('a'), 0, keyOf)).toBeUndefined();
    expect(redo(h, 0, keyOf)).toBeUndefined();
  });

  it('forgets what was undone once a new change is made', () => {
    const back = undo(change(start('a'), 'b'), 0, keyOf)!.history;
    expect(back.future).toHaveLength(1);
    expect(change(back, 'c').future).toEqual([]);
  });

  it('takes the work as it is after undo without making a step', () => {
    const back = undo(change(start('a'), 'b'), 0, keyOf)!.history;
    const settled = settle(back, 'a, redrawn', 'a');
    expect(settled.past).toEqual([]);
    expect(settled.future).toHaveLength(1);
    expect(settled.present).toBe('a, redrawn');
  });

  it(`keeps at most ${MAX_STEPS} steps`, () => {
    let h = start('0');
    for (let i = 1; i <= MAX_STEPS + 5; i++) h = change(h, String(i));
    expect(h.past).toHaveLength(MAX_STEPS);
    expect(h.past[0].doc).toBe('5');
  });
});
