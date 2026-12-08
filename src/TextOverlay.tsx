import { forwardRef, type ReactNode } from 'react';

interface TextOverlayProps {
  /** The text of a markdown file, e.g. assets/y.md in why mode. */
  text: string;
  /** The class that gives the box its colour, e.g. why-overlay. */
  className: string;
  label: string;
}

/**
 * The box shown in why and what mode, centred over the work: the text of a markdown file.
 * The file is plain text with a few markdown marks, which are shown as such: "# " starts a heading,
 * "- " or "* " a list item, a blank line ends a paragraph, and **bold** and *italic* work within a line.
 */
export const TextOverlay = forwardRef<HTMLDivElement, TextOverlayProps>(function TextOverlay({ text, className, label }, ref) {
  return (
    <div ref={ref} className={`text-overlay ${className}`} role="dialog" aria-label={label}>
      {markdownBlocks(text)}
    </div>
  );
});

/** The headings, paragraphs and lists of a markdown text. */
function markdownBlocks(text: string): ReactNode[] {
  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (paragraph.length > 0) blocks.push(<p key={blocks.length}>{inline(paragraph.join(' '))}</p>);
    if (list.length > 0) {
      blocks.push(
        <ul key={blocks.length}>
          {list.map((item, i) => (
            <li key={i}>{inline(item)}</li>
          ))}
        </ul>,
      );
    }
    paragraph = [];
    list = [];
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const item = /^[-*]\s+(.*)$/.exec(line);
    if (line === '') flush();
    else if (heading) {
      flush();
      blocks.push(heading[1].length === 1 ? <h1 key={blocks.length}>{inline(heading[2])}</h1> : <h2 key={blocks.length}>{inline(heading[2])}</h2>);
    } else if (item) {
      if (paragraph.length > 0) flush();
      list.push(item[1]);
    } else if (list.length > 0) list[list.length - 1] += ` ${line}`;
    else paragraph.push(line);
  }
  flush();
  return blocks;
}

/** A line with its **bold** and *italic* parts. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) return <em key={i}>{part.slice(1, -1)}</em>;
    return part;
  });
}
