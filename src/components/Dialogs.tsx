import { useEffect, useRef, useState } from 'react';
import { useUi, type DialogRequest } from '../state/ui';

function Dialog({ d }: { d: DialogRequest }) {
  const [value, setValue] = useState(d.input?.value ?? '');
  const inputRef = useRef<HTMLInputElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const finish = (button: string) => d.resolve({ button, input: value });

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.focus();
      const v = inputRef.current.value;
      const dot = v.lastIndexOf('.');
      inputRef.current.setSelectionRange(0, d.input?.selectStem && dot > 0 ? dot : v.length);
    } else primaryRef.current?.focus();
  }, [d.input?.selectStem]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finish('cancel');
    } else if (e.key === 'Enter' && inputRef.current && document.activeElement === inputRef.current) {
      e.preventDefault();
      const p = d.buttons.find((b) => b.primary);
      if (p) finish(p.value);
    } else if (e.key === 'Tab') {
      // Simple focus trap.
      const focusables = (e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('input, button');
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  return (
    <div className="modal-backdrop anim-fade" onMouseDown={(e) => e.target === e.currentTarget && finish('cancel')}>
      <div className="modal anim-modal" role="dialog" aria-modal="true" aria-labelledby={`dlg-${d.id}`} onKeyDown={onKey}>
        <h2 id={`dlg-${d.id}`} className="modal-title">
          {d.title}
        </h2>
        {d.message && <div className="modal-body">{d.message}</div>}
        {d.input && (
          <label className="field">
            {d.input.label && <span className="field-label">{d.input.label}</span>}
            <input ref={inputRef} className="input" type={d.input.password ? 'password' : 'text'} value={value} onChange={(e) => setValue(e.target.value)} />
          </label>
        )}
        <div className="modal-actions">
          {d.buttons.map((b) => (
            <button
              key={b.value}
              ref={b.primary ? primaryRef : undefined}
              className={`btn${b.primary ? ' btn-primary' : ''}${b.danger ? ' btn-danger' : ''}`}
              onClick={() => finish(b.value)}
            >
              {b.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function DialogHost() {
  const dialogs = useUi((s) => s.dialogs);
  return (
    <>
      {dialogs.map((d) => (
        <Dialog key={d.id} d={d} />
      ))}
    </>
  );
}
