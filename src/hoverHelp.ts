import { useEffect, useState } from 'react';

/**
 * The explanation of what is under the mouse pointer: the data-help text of the element or of the nearest element
 * around it that has one. Over a field's label, that of the field it labels. Undefined where nothing has one.
 */
export function helpAt(target: EventTarget | null): string | undefined {
  if (!(target instanceof Element)) return undefined;
  const element = target.closest('[data-help]') ?? target.closest('label')?.querySelector('[data-help]');
  return element?.getAttribute('data-help') ?? undefined;
}

/** The explanation of what the mouse pointer is over, anywhere in the window; undefined where there is none. */
export function useHoverHelp(): string | undefined {
  const [help, setHelp] = useState<string | undefined>(undefined);
  useEffect(() => {
    const onOver = (e: MouseEvent) => setHelp(helpAt(e.target));
    // The pointer left the window.
    const onOut = (e: MouseEvent) => {
      if (e.relatedTarget === null) setHelp(undefined);
    };
    window.addEventListener('mouseover', onOver);
    window.addEventListener('mouseout', onOut);
    return () => {
      window.removeEventListener('mouseover', onOver);
      window.removeEventListener('mouseout', onOut);
    };
  }, []);
  return help;
}
