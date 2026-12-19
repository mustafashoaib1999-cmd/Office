import { useRef, useState } from 'react';
import { ChevronDown, Table } from 'lucide-react';
import { Popover, type Anchor } from '../../components/Popover';
import { Tooltip } from '../../components/Tooltip';
import { activeEditor } from './registry';

/** Insert ▸ Table: hover a grid to choose rows × columns, like Office. */
export function TablePicker(props: { onPick?: (rows: number, cols: number) => void; disabled?: boolean; command?: string } = {}) {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [hover, setHover] = useState({ r: 0, c: 0 });
  const ref = useRef<HTMLButtonElement>(null);
  const ed = activeEditor();
  const disabled = props.onPick ? !!props.disabled : !ed || !ed.isEditable;
  const insert = (rows: number, cols: number) => {
    if (props.onPick) props.onPick(rows, cols);
    else activeEditor()?.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
    setAnchor(null);
  };
  return (
    <>
      <Tooltip tip={{ title: 'Table', description: 'Choose a size to insert a table.' }}>
        <button
          ref={ref}
          className="rb-btn rb-large"
          disabled={disabled}
          data-command={props.command ?? "docs.tablePicker"}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const r = ref.current!.getBoundingClientRect();
            setHover({ r: 0, c: 0 });
            setAnchor({ x: r.left, y: r.top, h: r.height });
          }}
        >
          <Table size={26} strokeWidth={1.5} />
          <span className="rb-label">
            Table <ChevronDown size={10} />
          </span>
        </button>
      </Tooltip>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} role="dialog">
          <div className="table-picker" onMouseLeave={() => setHover({ r: 0, c: 0 })}>
            <div className="table-picker-grid">
              {Array.from({ length: 80 }, (_, i) => {
                const r = Math.floor(i / 10) + 1;
                const c = (i % 10) + 1;
                return (
                  <button
                    key={i}
                    aria-label={`${r} by ${c} table`}
                    className={`table-picker-cell${r <= hover.r && c <= hover.c ? ' on' : ''}`}
                    onMouseEnter={() => setHover({ r, c })}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => insert(r, c)}
                  />
                );
              })}
            </div>
            <div className="table-picker-label">{hover.r ? `${hover.c} × ${hover.r} table` : 'Insert table'}</div>
          </div>
        </Popover>
      )}
    </>
  );
}
