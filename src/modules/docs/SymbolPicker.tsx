import { useRef, useState } from 'react';
import { ChevronDown, Omega } from 'lucide-react';
import { Popover, type Anchor } from '../../components/Popover';
import { Tooltip } from '../../components/Tooltip';
import { activeEditor } from './registry';
import { SYMBOLS } from './moreCommands';

/** Insert ▸ Symbol: a grid of common symbols. */
export function SymbolPicker() {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const ref = useRef<HTMLButtonElement>(null);
  const ed = activeEditor();
  return (
    <>
      <Tooltip tip={{ title: 'Symbol', description: 'Insert a symbol that is not on your keyboard.' }}>
        <button
          ref={ref}
          className="rb-btn rb-large"
          disabled={!ed || !ed.isEditable}
          data-command="docs.symbol"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const r = ref.current!.getBoundingClientRect();
            setAnchor({ x: r.left, y: r.top, h: r.height });
          }}
        >
          <Omega size={26} strokeWidth={1.5} />
          <span className="rb-label">
            Symbol <ChevronDown size={10} />
          </span>
        </button>
      </Tooltip>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} role="dialog">
          <div className="symbol-picker">
            {SYMBOLS.map((s) => (
              <button
                key={s}
                className="symbol-cell"
                aria-label={`Insert ${s}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  activeEditor()?.chain().focus().insertContent(s).run();
                  setAnchor(null);
                }}
              >
                {s}
              </button>
            ))}
          </div>
        </Popover>
      )}
    </>
  );
}
