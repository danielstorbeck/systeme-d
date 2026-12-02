import { useEffect, useRef, useState } from 'react';
import type { WorksheetEntry } from './ruler/RulerWorkspace';

interface WorksheetPickerProps {
  worksheets: WorksheetEntry[];
  currentId: number;
  /** A worksheet was chosen with Enter or a click. */
  onPick: (id: number) => void;
  /** Escape closes the list without going anywhere. */
  onClose: () => void;
}

/**
 * The list of worksheets, centred over the work, that g in worksheet mode shows. It starts on the current worksheet;
 * j and k (or the arrow keys) move the selection, Enter goes to the selected worksheet, Escape closes the list. While
 * it is open it takes every key, so nothing else reacts to them.
 */
export function WorksheetPicker({ worksheets, currentId, onPick, onClose }: WorksheetPickerProps) {
  const [index, setIndex] = useState(() => Math.max(0, worksheets.findIndex((sheet) => sheet.id === currentId)));
  // The key listener reads these between renders.
  const latest = useRef({ worksheets, index, onPick, onClose });
  latest.current = { worksheets, index, onPick, onClose };
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const { worksheets, index, onPick, onClose } = latest.current;
      e.preventDefault();
      e.stopPropagation();
      const key = e.key.toLowerCase();
      if (key === 'j' || key === 'arrowdown') setIndex(Math.min(worksheets.length - 1, index + 1));
      else if (key === 'k' || key === 'arrowup') setIndex(Math.max(0, index - 1));
      else if (key === 'enter') onPick(worksheets[index].id);
      else if (key === 'escape') onClose();
    };
    // Capture, ahead of every other key listener.
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  useEffect(() => {
    listRef.current?.children[index]?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  return (
    <div className="sheet-picker" role="dialog" aria-label="Go to worksheet">
      <h2>Go to worksheet · j k Enter · Esc</h2>
      <ol ref={listRef} role="listbox">
        {worksheets.map((sheet, i) => (
          <li
            key={sheet.id}
            role="option"
            aria-selected={i === index}
            className={[i === index && 'selected', sheet.id === currentId && 'current'].filter(Boolean).join(' ')}
            onMouseEnter={() => setIndex(i)}
            onClick={() => onPick(sheet.id)}
          >
            {sheet.name.trim() === '' ? '(unnamed)' : sheet.name}
          </li>
        ))}
      </ol>
    </div>
  );
}
