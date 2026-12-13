import { useEffect, useRef, useState } from 'react';

/**
 * The element whose explanation is shown for what is under the mouse pointer: the element or the nearest element
 * around it that has a data-help text; over a field's label, the field it labels. Null where nothing has one.
 */
function helpElementAt(target: EventTarget | null): Element | null {
  if (!(target instanceof Element)) return null;
  return target.closest('[data-help]') ?? target.closest('label')?.querySelector('[data-help]') ?? null;
}

/**
 * The explanation of what is under the mouse pointer: the data-help text of the element or of the nearest element
 * around it that has one. Over a field's label, that of the field it labels. Undefined where nothing has one.
 */
export function helpAt(target: EventTarget | null): string | undefined {
  return helpElementAt(target)?.getAttribute('data-help') ?? undefined;
}

const warningListeners = new Set<(text: string) => void>();

/**
 * Shows a warning in the help window, e.g. why an action was refused. It stays until the mouse pointer moves onto
 * something that has an explanation, other than what it was on when the warning came.
 */
export function showWarning(text: string): void {
  for (const listener of warningListeners) listener(text);
}

/**
 * What the help window shows: the latest warning while it lasts (see showWarning), and the explanation of what the
 * mouse pointer is over, anywhere in the window (undefined where there is none).
 */
export function useHoverHelp(): { help: string | undefined; warning: string | undefined } {
  const [help, setHelp] = useState<string | undefined>(undefined);
  const [warning, setWarning] = useState<string | undefined>(undefined);
  /** The element with an explanation the pointer is over. */
  const overRef = useRef<Element | null>(null);
  /** While a warning is shown, the element with an explanation the pointer was over when it came, until it leaves it. */
  const warnedOverRef = useRef<Element | null>(null);
  const warningRef = useRef(warning);
  warningRef.current = warning;
  useEffect(() => {
    const onWarning = (text: string) => {
      warnedOverRef.current = overRef.current;
      setWarning(text);
    };
    const onOver = (e: MouseEvent) => {
      const element = helpElementAt(e.target);
      overRef.current = element;
      setHelp(element?.getAttribute('data-help') ?? undefined);
      if (warningRef.current === undefined || element === warnedOverRef.current) return;
      if (element) setWarning(undefined);
      else warnedOverRef.current = null;
    };
    // The pointer left the window.
    const onOut = (e: MouseEvent) => {
      if (e.relatedTarget !== null) return;
      overRef.current = null;
      warnedOverRef.current = null;
      setHelp(undefined);
    };
    warningListeners.add(onWarning);
    window.addEventListener('mouseover', onOver);
    window.addEventListener('mouseout', onOut);
    return () => {
      warningListeners.delete(onWarning);
      window.removeEventListener('mouseover', onOver);
      window.removeEventListener('mouseout', onOut);
    };
  }, []);
  return { help, warning };
}
