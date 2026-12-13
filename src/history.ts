/**
 * The undo history of the project: snapshots of the work (D), each with what was on screen when the change after it
 * began (U), such as the highlight and the cursors, so that undo can put those back too.
 *
 * A change is recorded when the work's key differs from the present one's: things that are saved but are no change
 * to the work, such as which ruler is selected or the view, leave the key as it is. Changes within one step (one key
 * press, one press of the pointer, one visit to a text field) are merged into one.
 */

export interface Step<D, U> {
  doc: D;
  ui: U;
}

export interface History<D, U> {
  past: Step<D, U>[];
  present: D;
  presentKey: string;
  future: Step<D, U>[];
}

/** The most steps kept; older ones are forgotten. */
export const MAX_STEPS = 500;

export const startHistory = <D, U>(doc: D, key: string): History<D, U> => ({ past: [], present: doc, presentKey: key, future: [] });

/**
 * Takes the work as it is now. Unless its key is the present one's, the present becomes a step to undo to, with the
 * screen as it was when the change began; with merge, the change is part of the last step instead, which already
 * leads back to before it. Either way what was undone can't be redone any more.
 */
export function record<D, U>(history: History<D, U>, doc: D, key: string, uiBefore: U, merge: boolean): History<D, U> {
  if (key === history.presentKey) return { ...history, present: doc };
  if (merge && history.past.length > 0) return { ...history, present: doc, presentKey: key, future: [] };
  const past = [...history.past, { doc: history.present, ui: uiBefore }].slice(-MAX_STEPS);
  return { past, present: doc, presentKey: key, future: [] };
}

/** Takes the work as it is now without making it a step, e.g. right after undo put it there. */
export const settle = <D, U>(history: History<D, U>, doc: D, key: string): History<D, U> => ({ ...history, present: doc, presentKey: key });

/** Goes one step back: the step to show, and the history with the present kept for redo. Undefined if there is none. */
export function undo<D, U>(history: History<D, U>, uiNow: U, keyOf: (doc: D) => string): { history: History<D, U>; step: Step<D, U> } | undefined {
  const step = history.past[history.past.length - 1];
  if (!step) return undefined;
  return {
    step,
    history: { past: history.past.slice(0, -1), present: step.doc, presentKey: keyOf(step.doc), future: [{ doc: history.present, ui: uiNow }, ...history.future] },
  };
}

/** Goes one step forward again after undo; undefined if there is nothing to redo. */
export function redo<D, U>(history: History<D, U>, uiNow: U, keyOf: (doc: D) => string): { history: History<D, U>; step: Step<D, U> } | undefined {
  const [step, ...future] = history.future;
  if (!step) return undefined;
  return {
    step,
    history: { past: [...history.past, { doc: history.present, ui: uiNow }], present: step.doc, presentKey: keyOf(step.doc), future },
  };
}
