/**
 * Slide renderer: HTML + SVG in point units (1 slide pt = 1 CSS pt), scaled by the caller.
 * Used for thumbnails, the editing canvas, the slide show and printing, so they all match.
 */
import { memo, type CSSProperties, type ReactNode } from 'react';
import {
  type Background, type Cell, type Elem, type Fill, type ImageElem, type Inherited, type Layout, type LevelStyle, type Line, type Media,
  type Para, type Pres, type RawElem, type Run, type ShapeElem, type Slide, type TableElem, type TextBody, type Theme,
  cssColor, fillCss, fontCss, inherited, layoutOf, slideBg,
} from './model';
import { geomPath, isLineGeom } from './geometry';

export interface RenderCtx {
  pres: Pres;
  theme: Theme;
  clrMap: Record<string, string>;
  layout: Layout | undefined;
  media: (key: string) => string | undefined;
  /** Editor only: show prompts in empty placeholders. */
  prompts?: boolean;
  /** Replaces the text of one element (the live text editor). */
  editor?: { id: string; render: (e: Elem, ctx: RenderCtx, inh: Inherited) => ReactNode };
  /** Slide show: ids hidden until their entrance animation plays, and the animation styles. */
  anim?: Record<string, CSSProperties>;
  hiddenIds?: Set<string>;
}

const PT = (v: number) => `${+v.toFixed(3)}pt`;

/** Wingdings/Symbol bullet characters that have a Unicode look-alike. */
const BULLET_MAP: Record<string, string> = { '§': '▪', Ø: '➢', ü: '✓', q: '❑', v: '❖', n: '■', l: '●', o: '○', w: '◆', Ü: '➔', è: '➔', '\uF0A7': '▪', '\uF0B7': '•', '\uF0D8': '➢', '\uF0FC': '✓' };

export function levelOf(body: TextBody | undefined, inh: Inherited, p: Para): LevelStyle {
  const l = p.lvl ?? 0;
  return { ...inh.levels[l], ...body?.lst?.[l], ...p.st };
}

export function paraStyle(p: Para, lv: LevelStyle, body: TextBody | undefined, ctx: RenderCtx, defColor: string | undefined, first: boolean): CSSProperties {
  const scale = body?.fontScale ?? 1;
  const r0 = p.runs.find((r) => !r.br);
  const sz = (r0?.sz ?? p.endSz ?? lv.sz ?? 18) * scale;
  const bu = p.bu ?? lv.bu;
  const marL = lv.marL ?? 0;
  const indent = lv.indent ?? 0;
  const hang = bu === 'char' || bu === 'num' ? Math.max(-indent, sz * 0.6) : 0;
  const ln = (lv.lnSpc ?? 1) * (1 - (body?.lnReduce ?? 0));
  return {
    textAlign: (p.algn ?? lv.algn) === 'ctr' ? 'center' : (p.algn ?? lv.algn) === 'r' ? 'right' : (p.algn ?? lv.algn) === 'just' ? 'justify' : 'left',
    paddingLeft: PT(Math.max(marL, hang)),
    textIndent: bu === 'char' || bu === 'num' ? undefined : indent ? PT(indent) : undefined,
    marginTop: !first && lv.spcBef ? PT(lv.spcBef * scale) : undefined,
    lineHeight: +(1.2 * ln).toFixed(3),
    fontSize: PT(sz),
    fontFamily: fontCss(r0?.font ?? lv.font ?? '+mn-lt', ctx.theme),
    color: cssColor(r0?.color ?? lv.color ?? defColor ?? 'tx1', ctx.theme, ctx.clrMap),
    fontWeight: (r0?.b ?? lv.b) ? 700 : 400,
    fontStyle: (r0?.i ?? lv.i) ? 'italic' : undefined,
    ['--hang' as string]: PT(hang),
  };
}

export function paraData(p: Para, lv: LevelStyle): Record<string, string | undefined> {
  const bu = p.bu ?? lv.bu;
  const ch = p.buChar ?? lv.buChar ?? '•';
  return {
    'data-lvl': String(p.lvl ?? 0),
    'data-bu': bu === 'char' || bu === 'num' ? bu : undefined,
    'data-buchar': bu === 'char' ? (BULLET_MAP[ch] ?? ch) : undefined,
    'data-num': bu === 'num' ? (p.numType ?? lv.numType ?? 'arabicPeriod') : undefined,
  };
}

export function runStyle(r: Run, lv: LevelStyle, body: TextBody | undefined, ctx: RenderCtx, defColor?: string): CSSProperties {
  const scale = body?.fontScale ?? 1;
  const dec = [r.u ?? lv.b === undefined ? r.u : undefined, r.s].some(Boolean);
  void defColor;
  return {
    fontSize: r.sz !== undefined ? PT(r.sz * scale) : undefined,
    fontFamily: r.font ? fontCss(r.font, ctx.theme) : undefined,
    color: r.color ? cssColor(r.color, ctx.theme, ctx.clrMap) : undefined,
    fontWeight: r.b === undefined ? undefined : r.b ? 700 : 400,
    fontStyle: r.i === undefined ? undefined : r.i ? 'italic' : 'normal',
    textDecoration: dec ? [r.u ? 'underline' : '', r.s ? 'line-through' : ''].filter(Boolean).join(' ') : undefined,
  };
}

function TextView({ body, inh, ctx, defColor, prompt }: { body: TextBody; inh: Inherited; ctx: RenderCtx; defColor?: string; prompt?: string }) {
  const empty = body.paras.every((p) => p.runs.every((r) => !r.t && !r.br));
  if (empty && prompt && ctx.prompts) {
    const p0 = body.paras[0] ?? { runs: [] };
    const lv = levelOf(body, inh, p0);
    return (
      <div className="sl-txt sl-prompt">
        <p className="sl-p" style={{ ...paraStyle(p0, lv, body, ctx, defColor, true), color: undefined }}>{prompt}</p>
      </div>
    );
  }
  return (
    <div className="sl-txt">
      {body.paras.map((p, i) => {
        const lv = levelOf(body, inh, p);
        const st = paraStyle(p, lv, body, ctx, defColor, i === 0);
        const runs = p.runs.filter((r) => r.br || r.t);
        return (
          <p key={i} className="sl-p" style={st} {...paraData(runs.length ? p : { ...p, bu: 'none' }, lv)}>
            {runs.length ? (
              runs.map((r, j) => (r.br ? <br key={j} /> : <span key={j} style={runStyle(r, lv, body, ctx, defColor)}>{r.t}</span>))
            ) : (
              <br />
            )}
          </p>
        );
      })}
    </div>
  );
}

function bodyBox(body: TextBody | undefined, inh: Inherited): CSSProperties {
  const ins = body?.inset ?? inh.inset ?? [7.2, 3.6, 7.2, 3.6];
  const anchor = body?.anchor ?? inh.anchor ?? 't';
  return {
    padding: `${PT(ins[1])} ${PT(ins[2])} ${PT(ins[3])} ${PT(ins[0])}`,
    justifyContent: anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start',
    whiteSpace: body?.wrap === false ? 'pre' : undefined,
    writingMode: body?.vert === 'vert' || body?.vert === 'eaVert' ? 'vertical-rl' : undefined,
  };
}

let markerSeq = 0;

function strokeProps(l: Line | undefined, ctx: RenderCtx) {
  if (!l || l.color === null || l.color === undefined) return { stroke: 'none' };
  const w = l.w ?? 0.75;
  const dash: Record<string, string> = { dash: `${w * 4} ${w * 3}`, lgDash: `${w * 8} ${w * 3}`, dot: `${w} ${w * 2}`, sysDot: `${w} ${w}`, sysDash: `${w * 3} ${w}`, dashDot: `${w * 4} ${w * 3} ${w} ${w * 3}` };
  return { stroke: cssColor(l.color, ctx.theme, ctx.clrMap), strokeWidth: w, strokeDasharray: l.dash && l.dash !== 'solid' ? dash[l.dash] : undefined };
}

function Marker({ id, kind, color, w }: { id: string; kind: string; color: string; w: number }) {
  const s = Math.max(3, 3 + w);
  const shape =
    kind === 'oval' ? <circle cx="5" cy="5" r="4" fill={color} /> : kind === 'diamond' ? <path d="M5 0 L10 5 L5 10 L0 5 Z" fill={color} /> : kind === 'arrow' ? <path d="M0 0 L10 5 L0 10" fill="none" stroke={color} strokeWidth="1.6" /> : kind === 'stealth' ? <path d="M0 0 L10 5 L0 10 L3 5 Z" fill={color} /> : <path d="M0 0 L10 5 L0 10 Z" fill={color} />;
  return (
    <marker id={id} viewBox="0 0 10 10" refX="8" refY="5" markerWidth={s} markerHeight={s} markerUnits="userSpaceOnUse" orient="auto-start-reverse">
      {shape}
    </marker>
  );
}

function shapeFill(s: ShapeElem, inh: Inherited): Fill | undefined {
  return s.fill ?? (s.ph ? inh.fill : undefined) ?? s.styleFill;
}

function shapeLine(s: ShapeElem, inh: Inherited): Line | undefined {
  const base = s.ph ? inh.line : undefined;
  const style = s.styleLine;
  if (!s.line) return base ?? style;
  return { ...(style ?? {}), ...(base ?? {}), ...s.line, color: s.line.color !== undefined ? s.line.color : (base?.color ?? style?.color ?? '#000000') } as Line;
}

function frameStyle(e: Elem, extra?: CSSProperties): CSSProperties {
  return {
    left: PT(e.x),
    top: PT(e.y),
    width: PT(e.w),
    height: PT(e.h),
    transform: e.rot ? `rotate(${e.rot}deg)` : undefined,
    ...extra,
  };
}

function ShapeView({ s, ctx }: { s: ShapeElem; ctx: RenderCtx }) {
  const inh = s.ph ? inherited(ctx.pres, ctx.layout, s.ph) : inherited(ctx.pres, undefined, undefined);
  const fill = shapeFill(s, inh);
  const line = shapeLine(s, inh);
  const open = isLineGeom(s.geom) || s.cxn;
  const sp = strokeProps(line, ctx);
  const fillStr = open ? 'none' : fill ? (fill.type === 'image' ? `url(#img-${s.id})` : fill.type === 'grad' ? `url(#grad-${s.id})` : fillCss(fill, ctx.theme, ctx.media, ctx.clrMap) ?? 'none') : 'none';
  const mid = `m${(markerSeq = (markerSeq + 1) % 1e9)}`;
  const lc = sp.stroke !== 'none' ? sp.stroke! : '#000';
  const w = Math.max(s.w, 0.01), h = Math.max(s.h, 0.01);
  const flip = s.flipH || s.flipV ? `translate(${s.flipH ? w : 0} ${s.flipV ? h : 0}) scale(${s.flipH ? -1 : 1} ${s.flipV ? -1 : 1})` : undefined;
  const paths = s.geom === 'custom' && s.paths?.length ? s.paths.map((p) => ({ d: p.d, fill: p.fill, stroke: p.stroke })) : [{ d: geomPath(s.geom, w, h, s.adj), fill: !open, stroke: true }];
  const textColor = s.styleText;
  return (
    <div className="sl-el sl-shape" data-eid={s.id} style={frameStyle(s)}>
      <svg className="sl-geom" width={PT(w)} height={PT(h)} viewBox={`0 0 ${w} ${h}`} overflow="visible">
        <defs>
          {line?.head && line.head !== 'none' && <Marker id={`${mid}h`} kind={line.head} color={lc} w={sp.strokeWidth ?? 1} />}
          {line?.tail && line.tail !== 'none' && <Marker id={`${mid}t`} kind={line.tail} color={lc} w={sp.strokeWidth ?? 1} />}
          {fill?.type === 'grad' && (
            <linearGradient id={`grad-${s.id}`} gradientTransform={`rotate(${fill.angle} 0.5 0.5)`}>
              {fill.stops.map((g, i) => (
                <stop key={i} offset={g.pos} stopColor={cssColor(g.color, ctx.theme, ctx.clrMap)} />
              ))}
            </linearGradient>
          )}
          {fill?.type === 'image' && (
            <pattern id={`img-${s.id}`} width="1" height="1" patternContentUnits="objectBoundingBox">
              <image href={ctx.media(fill.media)} width="1" height="1" preserveAspectRatio="xMidYMid slice" />
            </pattern>
          )}
        </defs>
        <g transform={flip}>
          {paths.map((p, i) => (
            <path
              key={i}
              d={p.d}
              fill={p.fill ? fillStr : 'none'}
              {...(p.stroke ? sp : { stroke: 'none' })}
              strokeLinejoin="round"
              markerStart={line?.head && line.head !== 'none' ? `url(#${mid}h)` : undefined}
              markerEnd={line?.tail && line.tail !== 'none' ? `url(#${mid}t)` : undefined}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {open && <path className="sl-hit" d={paths[0].d} fill="none" stroke="transparent" strokeWidth={12} />}
        </g>
      </svg>
      {ctx.editor?.id === s.id ? (
        <div className="sl-body" style={bodyBox(s.text, inh)}>
          {ctx.editor.render(s, ctx, inh)}
        </div>
      ) : (
        s.text && (
          <div className="sl-body" style={bodyBox(s.text, inh)}>
            <TextView body={s.text} inh={inh} ctx={ctx} defColor={textColor} prompt={s.ph ? inh.prompt : undefined} />
          </div>
        )
      )}
    </div>
  );
}

function ImageView({ im, ctx }: { im: ImageElem; ctx: RenderCtx }) {
  const url = ctx.media(im.media);
  const c = im.crop ?? { l: 0, t: 0, r: 0, b: 0 };
  const iw = im.w / Math.max(0.01, 1 - c.l - c.r), ih = im.h / Math.max(0.01, 1 - c.t - c.b);
  const sp = im.line && im.line.color ? strokeProps(im.line, ctx) : null;
  return (
    <div className="sl-el sl-image" data-eid={im.id} style={frameStyle(im, { outline: sp ? `${PT(sp.strokeWidth ?? 0.75)} solid ${sp.stroke}` : undefined, outlineOffset: sp ? PT(-(sp.strokeWidth ?? 0.75) / 2) : undefined })}>
      {url ? (
        <img
          src={url}
          alt={im.descr ?? ''}
          draggable={false}
          style={{ left: PT(-c.l * iw), top: PT(-c.t * ih), width: PT(iw), height: PT(ih), transform: im.flipH || im.flipV ? `scale(${im.flipH ? -1 : 1}, ${im.flipV ? -1 : 1})` : undefined }}
        />
      ) : (
        <div className="sl-missing">Picture</div>
      )}
    </div>
  );
}

const TABLE_DEFAULT = '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}';

function cellFill(t: TableElem, r: number, c: Cell, ctx: RenderCtx): string | undefined {
  if (c.fill) return fillCss(c.fill, ctx.theme, ctx.media, ctx.clrMap);
  if (!t.styleId) return undefined;
  // Built-in style look (accent 1 header and banding) for any referenced table style.
  if (t.firstRow && r === 0) return cssColor('accent1', ctx.theme, ctx.clrMap);
  const band = t.bandRow ? (r - (t.firstRow ? 1 : 0)) % 2 === 0 : false;
  return cssColor(band ? 'accent1/tint:40000' : 'accent1/tint:20000', ctx.theme, ctx.clrMap);
}

function TableView({ t, ctx }: { t: TableElem; ctx: RenderCtx }) {
  const inh = inherited(ctx.pres, undefined, undefined);
  const styled = !!t.styleId;
  const total = t.cols.reduce((a, b) => a + b, 0);
  return (
    <div className="sl-el sl-table" data-eid={t.id} style={frameStyle(t, { height: 'auto', minHeight: PT(t.h) })}>
      <table style={{ width: PT(total) }} className={styled ? 'styled' : undefined} data-style={t.styleId === TABLE_DEFAULT ? 'default' : undefined}>
        <colgroup>
          {t.cols.map((w, i) => (
            <col key={i} style={{ width: PT(w) }} />
          ))}
        </colgroup>
        <tbody>
          {t.rows.map((row, r) => (
            <tr key={r} style={{ height: PT(row.h) }}>
              {row.cells.map((c, ci) => {
                if (c.hMerge || c.vMerge) return null;
                const head = t.firstRow && r === 0 && styled;
                const key = `${t.id}:${r}:${ci}`;
                return (
                  <td
                    key={ci}
                    colSpan={c.span}
                    rowSpan={c.rowSpan}
                    data-cell={`${r}:${ci}`}
                    style={{ background: cellFill(t, r, c, ctx), verticalAlign: c.text.anchor === 'ctr' ? 'middle' : c.text.anchor === 'b' ? 'bottom' : 'top', fontWeight: head ? 700 : undefined }}
                  >
                    {ctx.editor?.id === key ? (
                      ctx.editor.render({ ...t, id: key } as Elem, ctx, inh)
                    ) : (
                      <TextView body={c.text} inh={inh} ctx={ctx} defColor={head ? 'lt1' : undefined} />
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RawView({ r, ctx }: { r: RawElem; ctx: RenderCtx }) {
  const url = r.preview ? ctx.media(r.preview) : undefined;
  return (
    <div className="sl-el sl-raw" data-eid={r.id} style={frameStyle(r)} title={`${r.label}: kept unchanged. Edit its contents in the app that made it.`}>
      {url ? <img src={url} alt="" draggable={false} /> : <div className="sl-raw-label">{r.label}</div>}
    </div>
  );
}

export function ElemView({ e, ctx }: { e: Elem; ctx: RenderCtx }): ReactNode {
  if (e.hidden) return null;
  const st = ctx.anim?.[e.id];
  const hide = ctx.hiddenIds?.has(e.id);
  let node: ReactNode;
  switch (e.kind) {
    case 'shape':
      node = <ShapeView s={e} ctx={ctx} />;
      break;
    case 'image':
      node = <ImageView im={e} ctx={ctx} />;
      break;
    case 'table':
      node = <TableView t={e} ctx={ctx} />;
      break;
    case 'raw':
      node = <RawView r={e} ctx={ctx} />;
      break;
    case 'group':
      node = (
        <div className="sl-group" data-eid={e.id}>
          {e.children.map((c) => (
            <ElemView key={c.id} e={c} ctx={ctx} />
          ))}
        </div>
      );
      break;
  }
  if (st || hide) {
    return (
      <div className="sl-anim" key={e.id} style={{ ...st, visibility: hide ? 'hidden' : undefined, ['--ox' as string]: PT(e.x + e.w / 2), ['--oy' as string]: PT(e.y + e.h / 2), ['--eb' as string]: PT(e.y + e.h), ['--et' as string]: PT(ctx.pres.h - e.y), ['--el' as string]: PT(ctx.pres.w - e.x), ['--er' as string]: PT(e.x + e.w) }}>
        {node}
      </div>
    );
  }
  return node;
}

export function bgCss(b: Background, ctx: Pick<RenderCtx, 'theme' | 'media' | 'clrMap'>): string {
  return fillCss(b, ctx.theme, ctx.media, ctx.clrMap) ?? '#fff';
}

export function makeCtx(pres: Pres, slide: Slide | undefined, media: Map<string, Media>, extra?: Partial<RenderCtx>): RenderCtx {
  return {
    pres,
    theme: pres.theme,
    clrMap: pres.clrMap,
    layout: slide ? layoutOf(pres, slide) : pres.layouts[0],
    media: (k) => media.get(k)?.url || undefined,
    ...extra,
  };
}

/** The slide at its natural size (w × h pt). */
export function SlideContent({ slide, ctx }: { slide: Slide; ctx: RenderCtx }) {
  const { pres } = ctx;
  const layout = ctx.layout;
  const master = layout?.showMasterSp !== false ? pres.master.elements : [];
  return (
    <div className="sl-slide" style={{ width: PT(pres.w), height: PT(pres.h), background: bgCss(slideBg(pres, slide), ctx) }}>
      {master.map((e) => (
        <ElemView key={e.id} e={e} ctx={{ ...ctx, editor: undefined, prompts: false, anim: undefined, hiddenIds: undefined }} />
      ))}
      {layout?.elements.map((e) => (
        <ElemView key={e.id} e={e} ctx={{ ...ctx, editor: undefined, prompts: false, anim: undefined, hiddenIds: undefined }} />
      ))}
      {slide.elements.map((e) => (
        <ElemView key={e.id} e={e} ctx={ctx} />
      ))}
    </div>
  );
}

/** A slide scaled to a box `width` px wide (thumbnails, slide show, printing). */
export const SlideBox = memo(function SlideBox({ pres, slide, media, width, extra }: { pres: Pres; slide: Slide; media: Map<string, Media>; width: number; extra?: Partial<RenderCtx> }) {
  const k = width / (pres.w * (4 / 3));
  const ctx = makeCtx(pres, slide, media, extra);
  return (
    <div className="sl-box" style={{ width, height: pres.h * (4 / 3) * k }}>
      <div className="sl-scale" style={{ transform: `scale(${k})` }}>
        <SlideContent slide={slide} ctx={ctx} />
      </div>
    </div>
  );
});
