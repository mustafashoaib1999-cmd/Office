/** Right-hand panel: Format (slide or selected object) and the Animation pane. */
import { useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Play, Trash2, X, Crop, RotateCcw, ImagePlus, Info } from 'lucide-react';
import {
  type Anim, type AnimEffect, type Background, type Color, type Dir, type Elem, type Fill, type Line, ANIM_LABEL, THEME_SLOTS, cssColor, elemLabel, findElem, layoutOf, slideBg,
} from './model';
import { curSlide, select, selected, useSlides, type SlidesDoc } from './store';
import { setFrame } from './ops';
import { isLineGeom } from './geometry';
import * as act from './actions';
import { pickImage, previewAnimations } from './commands';
import { runCommand } from '../../services/commands';

const IN = 72; // points per inch
const fmt = (v: number) => (Math.round((v / IN) * 100) / 100).toString();

function Num({ label, value, onChange, step = 0.1, min, suffix = '″', title }: { label: string; value: number; onChange: (v: number) => void; step?: number; min?: number; suffix?: string; title?: string }) {
  const [txt, setTxt] = useState<string | null>(null);
  return (
    <label className="sp-num" title={title}>
      <span>{label}</span>
      <input
        className="input"
        type="number"
        step={step}
        min={min}
        value={txt ?? String(value)}
        onChange={(e) => {
          setTxt(e.target.value);
          const n = parseFloat(e.target.value);
          if (Number.isFinite(n)) onChange(n);
        }}
        onBlur={() => setTxt(null)}
      />
      <em>{suffix}</em>
    </label>
  );
}

const STANDARD = ['#000000', '#FFFFFF', '#C00000', '#FF0000', '#FFC000', '#FFFF00', '#92D050', '#00B050', '#00B0F0', '#0070C0', '#002060', '#7030A0'];

export function ColorRow({ d, value, onPick, none, label }: { d: SlidesDoc; value?: Color | null; onPick: (c: Color | null) => void; none?: string; label: string }) {
  const theme = d.pres.theme;
  const hex = value ? (cssColor(value, theme, d.pres.clrMap) ?? '#000000') : '#000000';
  return (
    <div className="sp-colors" role="group" aria-label={label}>
      {none && (
        <button className={`sp-sw none${value === null ? ' on' : ''}`} title={none} aria-label={none} onClick={() => onPick(null)}>
          <X size={12} />
        </button>
      )}
      {['tx1', 'bg1', 'tx2', 'bg2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'].map((c) => (
        <button key={c} className={`sp-sw${value === c ? ' on' : ''}`} style={{ background: cssColor(c, theme, d.pres.clrMap) }} title={`Theme: ${c}`} aria-label={`Theme colour ${c}`} onClick={() => onPick(c)} />
      ))}
      <span className="sp-sep" />
      {STANDARD.map((c) => (
        <button key={c} className={`sp-sw${value?.toUpperCase() === c ? ' on' : ''}`} style={{ background: c }} title={c} aria-label={`Colour ${c}`} onClick={() => onPick(c)} />
      ))}
      <label className="sp-sw custom" title="More colours…">
        <input type="color" value={/^#[0-9a-f]{6}$/i.test(hex) ? hex : '#000000'} onChange={(e) => onPick(e.target.value.toUpperCase())} aria-label={`${label}: custom colour`} />
      </label>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="sp-sec">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function SlideFormat({ d }: { d: SlidesDoc }) {
  const s = curSlide(d)!;
  const bg = slideBg(d.pres, s);
  const own = s.bg;
  const kind = !own ? 'auto' : own.type;
  const set = (b: Background | undefined) => act.setBackground(b);
  return (
    <>
      <Section title="Slide">
        <label className="sp-field">
          <span>Layout</span>
          <select className="input" value={s.layout} onChange={(e) => act.setLayout(e.target.value)} aria-label="Layout">
            {d.pres.layouts.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={!!s.hidden} onChange={() => act.toggleHidden()} /> Hide in slide show
        </label>
      </Section>
      <Section title="Background">
        <div className="segmented sp-seg">
          {(['auto', 'solid', 'grad', 'image'] as const).map((k) => (
            <button
              key={k}
              className={kind === k ? 'selected' : ''}
              onClick={() => {
                if (k === 'auto') set(undefined);
                else if (k === 'solid') set({ type: 'solid', color: bg.type === 'solid' ? bg.color : 'bg1' });
                else if (k === 'grad') set({ type: 'grad', angle: 90, stops: [{ pos: 0, color: 'bg1' }, { pos: 1, color: 'accent1/tint:40000' }] });
                else void pickImage().then((m) => m && set({ type: 'image', media: m }));
              }}
            >
              {k === 'auto' ? 'Layout' : k === 'solid' ? 'Solid' : k === 'grad' ? 'Gradient' : 'Picture'}
            </button>
          ))}
        </div>
        {own?.type === 'solid' && <ColorRow d={d} label="Background colour" value={own.color} onPick={(c) => c && set({ type: 'solid', color: c })} />}
        {own?.type === 'grad' && (
          <>
            <ColorRow d={d} label="Gradient start" value={own.stops[0]?.color} onPick={(c) => c && set({ ...own, stops: [{ pos: 0, color: c }, ...own.stops.slice(1)] })} />
            <ColorRow d={d} label="Gradient end" value={own.stops[own.stops.length - 1]?.color} onPick={(c) => c && set({ ...own, stops: [...own.stops.slice(0, -1), { pos: 1, color: c }] })} />
            <Num label="Angle" suffix="°" step={15} value={own.angle} onChange={(v) => set({ ...own, angle: ((v % 360) + 360) % 360 })} />
          </>
        )}
        {own?.type === 'image' && (
          <button className="btn btn-sm" onClick={() => void pickImage().then((m) => m && set({ type: 'image', media: m }))}>
            <ImagePlus size={13} /> Change picture…
          </button>
        )}
        <div className="sp-actions">
          <button className="btn btn-sm" onClick={() => act.setBackground(own, true)} disabled={!own}>
            Apply to all slides
          </button>
          <button className="btn btn-sm" onClick={() => set(undefined)} disabled={!own}>
            <RotateCcw size={13} /> Reset
          </button>
        </div>
      </Section>
      <Section title="Slide size">
        <SizePicker d={d} />
      </Section>
    </>
  );
}

export const SIZES: { label: string; w: number; h: number }[] = [
  { label: 'Widescreen 16:9', w: 960, h: 540 },
  { label: 'Standard 4:3', w: 720, h: 540 },
  { label: '16:10', w: 720, h: 450 },
  { label: 'A4 landscape', w: 780, h: 540 },
];

function SizePicker({ d }: { d: SlidesDoc }) {
  const cur = SIZES.find((s) => Math.abs(s.w / s.h - d.pres.w / d.pres.h) < 0.01);
  return (
    <>
      <select className="input" aria-label="Slide size" value={cur?.label ?? 'custom'} onChange={(e) => {
        const s = SIZES.find((x) => x.label === e.target.value);
        if (s) act.setSlideSize(s.w, s.h);
      }}>
        {SIZES.map((s) => (
          <option key={s.label}>{s.label}</option>
        ))}
        {!cur && <option value="custom">Custom ({fmt(d.pres.w)}″ × {fmt(d.pres.h)}″)</option>}
      </select>
      <p className="sp-note">Content is scaled to fit the new size.</p>
    </>
  );
}

function fillOf(e: Elem): Fill | undefined {
  return e.kind === 'shape' ? (e.fill ?? e.styleFill) : undefined;
}
function lineOf(e: Elem): Line | undefined {
  return e.kind === 'shape' ? (e.line ?? e.styleLine) : e.kind === 'image' ? e.line : undefined;
}

function ElemFormat({ d, els }: { d: SlidesDoc; els: Elem[] }) {
  const e = els[0];
  const one = els.length === 1;
  const line = e.kind === 'shape' && (e.cxn || isLineGeom(e.geom));
  const setF = (patch: Partial<{ x: number; y: number; w: number; h: number }>) =>
    act.editSelected((x) => setFrame(x, { x: patch.x ?? x.x, y: patch.y ?? x.y, w: Math.max(0, patch.w ?? x.w), h: Math.max(0, patch.h ?? x.h) }), 'frame');
  const fill = fillOf(e);
  const ln = lineOf(e);
  return (
    <>
      <Section title={one ? elemLabel(e) : `${els.length} objects`}>
        <div className="sp-grid">
          <Num label="X" value={+fmt(e.x)} onChange={(v) => setF({ x: v * IN })} />
          <Num label="Y" value={+fmt(e.y)} onChange={(v) => setF({ y: v * IN })} />
          {one && <Num label="W" min={0} value={+fmt(e.w)} onChange={(v) => setF({ w: v * IN })} />}
          {one && <Num label="H" min={0} value={+fmt(e.h)} onChange={(v) => setF({ h: v * IN })} />}
          {one && e.kind !== 'table' && <Num label="↻" suffix="°" step={1} value={Math.round(e.rot ?? 0)} onChange={(v) => act.editSelected((x) => void (x.rot = ((v % 360) + 360) % 360 || undefined), 'rot')} title="Rotation" />}
        </div>
      </Section>
      {e.kind === 'raw' && (
        <Section title="Kept content">
          <p className="sp-note">
            <Info size={13} /> This {e.label.toLowerCase()} is kept exactly as it was and saved back unchanged. Qalam Slides can move, resize or delete it; to edit its contents, use the app that made it.
          </p>
        </Section>
      )}
      {(e.kind === 'shape' && !line) || e.kind === 'table' ? (
        <Section title="Fill">
          <ColorRow d={d} label="Fill colour" none="No fill" value={fill?.type === 'solid' ? fill.color : fill?.type === 'none' ? null : undefined} onPick={(c) => act.setFill(c === null ? { type: 'none' } : { type: 'solid', color: c })} />
          {e.kind === 'shape' && (
            <button className="btn btn-sm" onClick={() => void pickImage().then((m) => m && act.setFill({ type: 'image', media: m }))}>
              <ImagePlus size={13} /> Picture fill…
            </button>
          )}
        </Section>
      ) : null}
      {(e.kind === 'shape' || e.kind === 'image') && (
        <Section title={line ? 'Line' : 'Outline'}>
          <ColorRow d={d} label="Line colour" none="No line" value={ln ? ln.color : undefined} onPick={(c) => act.setLine({ color: c })} />
          <div className="sp-grid">
            <Num label="Width" suffix="pt" step={0.25} min={0} value={ln?.w ?? 0.75} onChange={(v) => act.setLine({ w: v })} />
            <label className="sp-field">
              <span>Dash</span>
              <select className="input" value={ln?.dash ?? 'solid'} onChange={(ev) => act.setLine({ dash: ev.target.value as Line['dash'] })} aria-label="Dash type">
                <option value="solid">Solid</option>
                <option value="dash">Dash</option>
                <option value="sysDot">Dot</option>
                <option value="dashDot">Dash dot</option>
                <option value="lgDash">Long dash</option>
              </select>
            </label>
          </div>
          {line && (
            <div className="sp-grid">
              {(['head', 'tail'] as const).map((k) => (
                <label className="sp-field" key={k}>
                  <span>{k === 'head' ? 'Begin' : 'End'}</span>
                  <select className="input" value={ln?.[k] ?? 'none'} onChange={(ev) => act.setLine({ [k]: ev.target.value } as Partial<Line>)} aria-label={k === 'head' ? 'Begin arrow' : 'End arrow'}>
                    <option value="none">None</option>
                    <option value="triangle">Arrow</option>
                    <option value="stealth">Stealth</option>
                    <option value="arrow">Open arrow</option>
                    <option value="oval">Oval</option>
                    <option value="diamond">Diamond</option>
                  </select>
                </label>
              ))}
            </div>
          )}
        </Section>
      )}
      {e.kind === 'image' && one && (
        <Section title="Picture">
          <div className="sp-actions">
            <button className={`btn btn-sm${d.cropping ? ' btn-primary' : ''}`} onClick={() => act.toggleCrop()}>
              <Crop size={13} /> {d.cropping ? 'Done cropping' : 'Crop'}
            </button>
            <button className="btn btn-sm" onClick={() => act.resetCrop()} disabled={!e.crop}>
              <RotateCcw size={13} /> Reset crop
            </button>
          </div>
          <label className="sp-field">
            <span>Alt text</span>
            <input className="input" value={e.descr ?? ''} onChange={(ev) => act.editSelected((x) => x.kind === 'image' && void (x.descr = ev.target.value), 'alt')} placeholder="Describe the picture" />
          </label>
        </Section>
      )}
      {e.kind === 'table' && one && (
        <Section title="Table">
          <label className="check">
            <input type="checkbox" checked={!!e.firstRow} onChange={(ev) => act.editSelected((x) => x.kind === 'table' && void (x.firstRow = ev.target.checked))} /> Header row
          </label>
          <label className="check">
            <input type="checkbox" checked={!!e.bandRow} onChange={(ev) => act.editSelected((x) => x.kind === 'table' && void (x.bandRow = ev.target.checked))} /> Banded rows
          </label>
          <div className="sp-actions wrap">
            <button className="btn btn-sm" onClick={() => act.tableOp('rowAbove')}>Row above</button>
            <button className="btn btn-sm" onClick={() => act.tableOp('rowBelow')}>Row below</button>
            <button className="btn btn-sm" onClick={() => act.tableOp('colLeft')}>Column left</button>
            <button className="btn btn-sm" onClick={() => act.tableOp('colRight')}>Column right</button>
            <button className="btn btn-sm" onClick={() => act.tableOp('delRow')}>Delete row</button>
            <button className="btn btn-sm" onClick={() => act.tableOp('delCol')}>Delete column</button>
          </div>
          <p className="sp-note">Double-click a cell to type in it. The row and column buttons act on that cell.</p>
        </Section>
      )}
    </>
  );
}

const EFFECTS: AnimEffect[] = ['appear', 'fade', 'fly', 'wipe', 'zoom'];
const DIRS: { v: Dir; l: string }[] = [
  { v: 'b', l: 'From bottom' },
  { v: 't', l: 'From top' },
  { v: 'l', l: 'From left' },
  { v: 'r', l: 'From right' },
];

function AnimPane({ d }: { d: SlidesDoc }) {
  const s = curSlide(d);
  if (!s) return null;
  const list = s.anims;
  let click = 0;
  return (
    <>
      <div className="sp-actions">
        <button className="btn btn-sm btn-primary" onClick={() => previewAnimations()} disabled={!list.length}>
          <Play size={13} /> Play
        </button>
        <span className="sp-note">{d.sel.length ? 'Pick an effect in the Animations tab to animate the selection.' : 'Select an object, then choose an effect.'}</span>
      </div>
      {!list.length && <p className="sp-empty">No animations on this slide.</p>}
      <ol className="sp-anims">
        {list.map((a: Anim, i) => {
          const el = findElem(s.elements, a.target);
          if (a.trigger === 'click' || i === 0) click += a.trigger === 'click' ? 1 : 0;
          const on = d.sel.includes(a.target);
          return (
            <li key={a.id} className={on ? 'on' : ''}>
              <div className="sp-anim-head">
                <span className="sp-anim-n">{a.trigger === 'click' ? click : ''}</span>
                <button className="sp-anim-name" onClick={() => select(d.id, { sel: [a.target], editing: null })}>
                  {el ? elemLabel(el) : 'Object'}
                </button>
                <button className="icon-btn" aria-label="Move earlier" disabled={i === 0} onClick={() => act.moveAnim(a.id, -1)}>
                  <ArrowUp size={13} />
                </button>
                <button className="icon-btn" aria-label="Move later" disabled={i === list.length - 1} onClick={() => act.moveAnim(a.id, 1)}>
                  <ArrowDown size={13} />
                </button>
                <button className="icon-btn" aria-label="Remove animation" onClick={() => act.removeAnim(a.id)}>
                  <Trash2 size={13} />
                </button>
              </div>
              <div className="sp-grid">
                <label className="sp-field">
                  <span>Effect</span>
                  <select className="input" value={a.effect} onChange={(ev) => act.setAnimProp([a.id], { effect: ev.target.value as AnimEffect })} aria-label="Effect">
                    {EFFECTS.map((x) => (
                      <option key={x} value={x}>
                        {ANIM_LABEL[x]}
                      </option>
                    ))}
                    {a.effect === 'other' && <option value="other">{a.label ?? 'Other'} (kept)</option>}
                  </select>
                </label>
                <label className="sp-field">
                  <span>Start</span>
                  <select className="input" value={a.trigger} onChange={(ev) => act.setAnimProp([a.id], { trigger: ev.target.value as Anim['trigger'] })} aria-label="Start">
                    <option value="click">On click</option>
                    <option value="with">With previous</option>
                    <option value="after">After previous</option>
                  </select>
                </label>
                {(a.effect === 'fly' || a.effect === 'wipe') && (
                  <label className="sp-field">
                    <span>Direction</span>
                    <select className="input" value={a.dir ?? 'b'} onChange={(ev) => act.setAnimProp([a.id], { dir: ev.target.value as Dir })} aria-label="Direction">
                      {DIRS.map((x) => (
                        <option key={x.v} value={x.v}>
                          {x.l}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {a.effect !== 'appear' && <Num label="Duration" suffix="s" step={0.25} min={0.05} value={Math.round(a.dur / 10) / 100} onChange={(v) => act.setAnimProp([a.id], { dur: Math.max(50, v * 1000) })} />}
                <Num label="Delay" suffix="s" step={0.25} min={0} value={Math.round(a.delay / 10) / 100} onChange={(v) => act.setAnimProp([a.id], { delay: Math.max(0, v * 1000) })} />
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}

export function Panel({ d }: { d: SlidesDoc }) {
  const tab = useSlides((s) => s.panelTab);
  const set = useSlides((s) => s.set);
  const els = selected(d);
  const s = curSlide(d);
  void layoutOf;
  void THEME_SLOTS;
  return (
    <aside className="sl-panel" aria-label="Format and animation">
      <div className="sl-panel-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'format'} className={tab === 'format' ? 'on' : ''} onClick={() => set({ panelTab: 'format' })}>
          Format
        </button>
        <button role="tab" aria-selected={tab === 'animations'} className={tab === 'animations' ? 'on' : ''} onClick={() => set({ panelTab: 'animations' })}>
          Animations{s?.anims.length ? ` (${s.anims.length})` : ''}
        </button>
        <button className="icon-btn" aria-label="Close panel" onClick={() => void runCommand('slides.panel')}>
          <X size={14} />
        </button>
      </div>
      <div className="sl-panel-body">
        {!s ? <p className="sp-empty">Add a slide to start.</p> : tab === 'animations' ? <AnimPane d={d} /> : els.length ? <ElemFormat d={d} els={els} /> : <SlideFormat d={d} />}
      </div>
    </aside>
  );
}
