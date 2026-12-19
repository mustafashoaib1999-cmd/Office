/**
 * Presentation model. Positions and sizes are in points (1 pt = 12700 EMU); a 16:9 slide
 * is 960 × 540 pt. Colours are strings: "#RRGGBB" or a theme slot ("accent1", "tx1", …),
 * optionally followed by DrawingML modifiers ("accent1/lumMod:75000/lumOff:25000").
 *
 * Everything read from a .pptx that the model does not describe is kept as XML (`x`, `xml`,
 * `raw`) and written back unchanged, so saving never drops what the editor cannot show.
 */

export const EMU = 12700;

export type Color = string;

export interface Run {
  t: string;
  /** Line break (a:br) instead of text. */
  br?: boolean;
  b?: boolean;
  i?: boolean;
  u?: boolean;
  s?: boolean;
  /** Size in points. */
  sz?: number;
  font?: string;
  color?: Color;
  /** Field type (slidenum, datetime…): text is shown as read. */
  fld?: string;
  /** Original a:rPr XML (keeps properties the model does not edit). */
  x?: string;
}

export type BulletKind = 'none' | 'char' | 'num';

export interface Para {
  runs: Run[];
  algn?: 'l' | 'ctr' | 'r' | 'just';
  lvl?: number;
  /** undefined = inherited from the placeholder / text style. */
  bu?: BulletKind;
  buChar?: string;
  numType?: string;
  /** Size of the end-of-paragraph mark (keeps empty lines their height). */
  endSz?: number;
  /** Paragraph-level spacing/indent read from the file (display only; kept in `x`). */
  st?: LevelStyle;
  /** Original a:pPr XML. */
  x?: string;
}

export interface TextBody {
  paras: Para[];
  anchor?: 't' | 'ctr' | 'b';
  /** Insets in points: left, top, right, bottom. */
  inset?: [number, number, number, number];
  wrap?: boolean;
  /** normAutofit font scale (1 = 100%). */
  fontScale?: number;
  lnReduce?: number;
  vert?: string;
  /** Level styles from the shape's own a:lstStyle. */
  lst?: LevelStyle[];
  /** Original a:bodyPr and a:lstStyle XML. */
  bodyX?: string;
  lstX?: string;
}

export type Fill =
  | { type: 'none' }
  | { type: 'solid'; color: Color }
  | { type: 'grad'; stops: { pos: number; color: Color }[]; angle: number }
  | { type: 'image'; media: string };

export type ArrowEnd = 'none' | 'triangle' | 'arrow' | 'stealth' | 'oval' | 'diamond';

export interface Line {
  /** null = no line. */
  color: Color | null;
  w?: number;
  dash?: 'solid' | 'dash' | 'dot' | 'dashDot' | 'lgDash' | 'sysDash' | 'sysDot';
  head?: ArrowEnd;
  tail?: ArrowEnd;
}

/** Inherited text style of one outline level (a:lvlNpPr + a:defRPr). */
export interface LevelStyle {
  sz?: number;
  b?: boolean;
  i?: boolean;
  color?: Color;
  font?: string;
  algn?: Para['algn'];
  bu?: BulletKind;
  buChar?: string;
  numType?: string;
  /** Left margin and first-line indent in points. */
  marL?: number;
  indent?: number;
  /** Space before in points, line spacing as a fraction (1 = single). */
  spcBef?: number;
  lnSpc?: number;
  anchor?: TextBody['anchor'];
}

export interface Placeholder {
  type: string;
  idx?: number;
}

interface ElemBase {
  id: string;
  /** cNvPr id inside the slide part. */
  nid?: number;
  name?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rot?: number;
  flipH?: boolean;
  flipV?: boolean;
  hidden?: boolean;
  /** Original XML of the element: written back verbatim while the element is unchanged. */
  xml?: string;
}

export interface CustPath {
  w: number;
  h: number;
  d: string;
  fill: boolean;
  stroke: boolean;
}

export interface ShapeElem extends ElemBase {
  kind: 'shape';
  geom: string;
  adj?: Record<string, number>;
  paths?: CustPath[];
  /** undefined = taken from the placeholder or the shape style. */
  fill?: Fill;
  line?: Line;
  text?: TextBody;
  ph?: Placeholder;
  txBox?: boolean;
  /** Connector (p:cxnSp). */
  cxn?: boolean;
  /** Fill/line/text colour from the shape's p:style (used when fill/line are not set). */
  styleFill?: Fill;
  styleLine?: Line;
  styleText?: Color;
}

export interface ImageElem extends ElemBase {
  kind: 'image';
  media: string;
  /** Cropped fractions of the picture (0–1) on each side. */
  crop?: { l: number; t: number; r: number; b: number };
  line?: Line;
  descr?: string;
  ph?: Placeholder;
}

export interface Cell {
  text: TextBody;
  fill?: Fill;
  span?: number;
  rowSpan?: number;
  hMerge?: boolean;
  vMerge?: boolean;
  /** Original a:tcPr XML. */
  x?: string;
}

export interface TableElem extends ElemBase {
  kind: 'table';
  cols: number[];
  rows: { h: number; cells: Cell[] }[];
  firstRow?: boolean;
  bandRow?: boolean;
  styleId?: string;
  /** Original a:tblPr XML. */
  tblX?: string;
}

export interface GroupElem extends ElemBase {
  kind: 'group';
  children: Elem[];
}

/** Content the editor cannot edit (charts, SmartArt, video…): kept and shown as a box. */
export interface RawElem extends ElemBase {
  kind: 'raw';
  label: string;
  /** Fallback picture the file carries for it, if any. */
  preview?: string;
}

export type Elem = ShapeElem | ImageElem | TableElem | GroupElem | RawElem;

export type Background =
  | { type: 'solid'; color: Color }
  | { type: 'grad'; stops: { pos: number; color: Color }[]; angle: number }
  | { type: 'image'; media: string };

export type AnimEffect = 'appear' | 'fade' | 'fly' | 'wipe' | 'zoom' | 'other';
export type Dir = 'l' | 'r' | 't' | 'b';

export interface Anim {
  id: string;
  /** Element id (ElemBase.id). */
  target: string;
  effect: AnimEffect;
  dir?: Dir;
  trigger: 'click' | 'with' | 'after';
  dur: number;
  delay: number;
  /** For effects read from a file that the editor cannot rebuild: original p:par XML. */
  raw?: string;
  label?: string;
}

export type TransitionType = 'none' | 'fade' | 'push' | 'wipe' | 'cover' | 'split' | 'zoom' | 'other';

export interface Transition {
  type: TransitionType;
  dir?: Dir;
  dur: number;
  /** Advance automatically after this many ms. */
  advAfter?: number;
  advClick?: boolean;
  raw?: string;
  label?: string;
}

export interface Slide {
  id: string;
  layout: string;
  bg?: Background;
  elements: Elem[];
  transition?: Transition;
  anims: Anim[];
  hidden?: boolean;
  /** Speaker notes text (read-only here; the notes part is kept). */
  notes?: string;
  /** Part path in the original package, e.g. "ppt/slides/slide3.xml". */
  part?: string;
  /** Duplicated from this part: the copy takes its charts, notes and other parts along. */
  from?: string;
}

export interface PhDef extends Placeholder {
  x: number;
  y: number;
  w: number;
  h: number;
  levels: LevelStyle[];
  anchor?: TextBody['anchor'];
  inset?: TextBody['inset'];
  fill?: Fill;
  line?: Line;
  /** Prompt text shown in empty placeholders ("Click to add title"). */
  prompt?: string;
}

export interface Layout {
  id: string;
  name: string;
  type?: string;
  placeholders: PhDef[];
  elements: Elem[];
  bg?: Background;
  showMasterSp: boolean;
}

export interface Master {
  placeholders: PhDef[];
  elements: Elem[];
  bg?: Background;
  title: LevelStyle[];
  body: LevelStyle[];
  other: LevelStyle[];
}

export interface Theme {
  name: string;
  colors: Record<string, string>;
  fonts: { major: string; minor: string };
}

export interface Pres {
  w: number;
  h: number;
  theme: Theme;
  /** Slot mapping of the master (bg1 → lt1 …). */
  clrMap: Record<string, string>;
  master: Master;
  layouts: Layout[];
  slides: Slide[];
  defaultText: LevelStyle[];
  /** Things kept from the file that the editor shows only approximately or not at all. */
  unsupported: string[];
}

export interface Media {
  bytes: Uint8Array;
  mime: string;
  url: string;
  /** Part path in the original package. */
  part?: string;
}

let n = 0;
export const uid = (p = 'e') => `${p}${Date.now().toString(36)}${(n++).toString(36)}`;

export const THEME_SLOTS = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];

export const DEFAULT_CLRMAP: Record<string, string> = {
  bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2',
  accent1: 'accent1', accent2: 'accent2', accent3: 'accent3', accent4: 'accent4', accent5: 'accent5', accent6: 'accent6',
  hlink: 'hlink', folHlink: 'folHlink',
};

/* ------------------------------------------------------------------ colours */

function clamp(v: number, lo = 0, hi = 1) {
  return Math.min(hi, Math.max(lo, v));
}

function hexToRgb(h: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
  if (!m) return [0, 0, 0];
  const v = parseInt(m[1], 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function rgbToHex(r: number, g: number, b: number) {
  return '#' + [r, g, b].map((x) => Math.round(clamp(x, 0, 255)).toString(16).padStart(2, '0')).join('').toUpperCase();
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

/** Hex colour of a theme slot or scheme name, through the master's colour map. */
export function slotHex(name: string, theme: Theme, clrMap: Record<string, string> = DEFAULT_CLRMAP): string {
  const slot = clrMap[name] ?? name;
  return theme.colors[slot] ?? (name === 'phClr' ? '#000000' : '#000000');
}

/** CSS colour (hex or rgba) for a model colour. */
export function cssColor(c: Color | undefined, theme: Theme, clrMap?: Record<string, string>): string | undefined {
  if (!c) return undefined;
  const [base, ...mods] = c.split('/');
  let hex = base.startsWith('#') ? base : slotHex(base, theme, clrMap);
  let alpha = 1;
  if (mods.length) {
    let [r, g, b] = hexToRgb(hex);
    for (const m of mods) {
      const [k, vs] = m.split(':');
      const v = Number(vs) / 100000;
      if (k === 'alpha') alpha = v;
      else if (k === 'lumMod' || k === 'lumOff') {
        const [h, s, l] = rgbToHsl(r, g, b);
        const nl = k === 'lumMod' ? l * v : l + v;
        [r, g, b] = hslToRgb(h, s, clamp(nl));
      } else if (k === 'tint') {
        [r, g, b] = [r, g, b].map((x) => x + (255 - x) * (1 - v)) as [number, number, number];
      } else if (k === 'shade') {
        [r, g, b] = [r, g, b].map((x) => x * v) as [number, number, number];
      } else if (k === 'satMod') {
        const [h, s, l] = rgbToHsl(r, g, b);
        [r, g, b] = hslToRgb(h, clamp(s * v), l);
      }
    }
    hex = rgbToHex(r, g, b);
  }
  if (alpha < 1) {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
  }
  return hex;
}

export function fillCss(f: Fill | Background | undefined, theme: Theme, media: (id: string) => string | undefined, clrMap?: Record<string, string>): string | undefined {
  if (!f) return undefined;
  if (f.type === 'none') return 'transparent';
  if (f.type === 'solid') return cssColor(f.color, theme, clrMap);
  if (f.type === 'grad') {
    const stops = f.stops.map((s) => `${cssColor(s.color, theme, clrMap)} ${(s.pos * 100).toFixed(1)}%`).join(', ');
    return `linear-gradient(${(f.angle + 90) % 360}deg, ${stops})`;
  }
  const u = media(f.media);
  return u ? `center / cover no-repeat url("${u}")` : undefined;
}

/* ------------------------------------------------------------------ themes */

export const BUILTIN_THEMES: Theme[] = [
  {
    name: 'Qalam',
    colors: { dk1: '#000000', lt1: '#FFFFFF', dk2: '#1F2A44', lt2: '#E8ECF2', accent1: '#2F6FDE', accent2: '#E0702A', accent3: '#3B9C5A', accent4: '#C9A227', accent5: '#7B4FC4', accent6: '#D0445C', hlink: '#2F6FDE', folHlink: '#7B4FC4' },
    fonts: { major: 'Calibri', minor: 'Calibri' },
  },
  {
    name: 'Indus',
    colors: { dk1: '#1B1B1B', lt1: '#FFFFFF', dk2: '#0E4D4F', lt2: '#E6F2F1', accent1: '#0E8A87', accent2: '#F2A541', accent3: '#4F6D7A', accent4: '#C05746', accent5: '#6A994E', accent6: '#386641', hlink: '#0E8A87', folHlink: '#4F6D7A' },
    fonts: { major: 'Georgia', minor: 'Calibri' },
  },
  {
    name: 'Sandstone',
    colors: { dk1: '#2B2118', lt1: '#FFFDF8', dk2: '#5C4033', lt2: '#F3E9DC', accent1: '#B5651D', accent2: '#8C5E3C', accent3: '#D9A066', accent4: '#6B8E23', accent5: '#A0522D', accent6: '#556B2F', hlink: '#B5651D', folHlink: '#8C5E3C' },
    fonts: { major: 'Cambria', minor: 'Calibri' },
  },
  {
    name: 'Midnight',
    colors: { dk1: '#FFFFFF', lt1: '#121826', dk2: '#E5E9F0', lt2: '#1E2638', accent1: '#5FA8FF', accent2: '#FFB454', accent3: '#7BD88F', accent4: '#FF6E8A', accent5: '#C792EA', accent6: '#4DD0E1', hlink: '#5FA8FF', folHlink: '#C792EA' },
    fonts: { major: 'Trebuchet MS', minor: 'Verdana' },
  },
  {
    name: 'Meadow',
    colors: { dk1: '#14281D', lt1: '#FFFFFF', dk2: '#355834', lt2: '#EEF5E9', accent1: '#4C9A2A', accent2: '#A4DE02', accent3: '#1E5631', accent4: '#F2C14E', accent5: '#2E86AB', accent6: '#F78154', hlink: '#2E86AB', folHlink: '#1E5631' },
    fonts: { major: 'Trebuchet MS', minor: 'Trebuchet MS' },
  },
  {
    name: 'Rose',
    colors: { dk1: '#2D1E2F', lt1: '#FFFFFF', dk2: '#6D2E46', lt2: '#F8EDEF', accent1: '#A26769', accent2: '#D5B9B2', accent3: '#6D2E46', accent4: '#ECE2D0', accent5: '#CEBEBE', accent6: '#582C4D', hlink: '#A26769', folHlink: '#582C4D' },
    fonts: { major: 'Garamond', minor: 'Calibri' },
  },
  {
    name: 'Slate',
    colors: { dk1: '#222222', lt1: '#FFFFFF', dk2: '#37474F', lt2: '#ECEFF1', accent1: '#455A64', accent2: '#FF7043', accent3: '#26A69A', accent4: '#FFCA28', accent5: '#5C6BC0', accent6: '#8D6E63', hlink: '#5C6BC0', folHlink: '#8D6E63' },
    fonts: { major: 'Arial', minor: 'Arial' },
  },
];

export const FONT_PAIRS: { name: string; major: string; minor: string }[] = [
  { name: 'Calibri', major: 'Calibri', minor: 'Calibri' },
  { name: 'Georgia / Calibri', major: 'Georgia', minor: 'Calibri' },
  { name: 'Arial', major: 'Arial', minor: 'Arial' },
  { name: 'Cambria / Calibri', major: 'Cambria', minor: 'Calibri' },
  { name: 'Trebuchet MS', major: 'Trebuchet MS', minor: 'Trebuchet MS' },
  { name: 'Garamond', major: 'Garamond', minor: 'Garamond' },
  { name: 'Times New Roman / Arial', major: 'Times New Roman', minor: 'Arial' },
  { name: 'Verdana', major: 'Verdana', minor: 'Verdana' },
];

/** Fallback stacks so Office fonts look right where they are not installed (Linux). */
const FONT_FALLBACK: Record<string, string> = {
  calibri: '"Calibri", "Carlito", "Liberation Sans", "Noto Sans", sans-serif',
  'calibri light': '"Calibri Light", "Calibri", "Carlito", "Liberation Sans", sans-serif',
  cambria: '"Cambria", "Caladea", "Liberation Serif", serif',
  arial: '"Arial", "Liberation Sans", "Helvetica", sans-serif',
  'times new roman': '"Times New Roman", "Liberation Serif", "Times", serif',
  'courier new': '"Courier New", "Liberation Mono", monospace',
  aptos: '"Aptos", "Calibri", "Carlito", "Liberation Sans", sans-serif',
  'aptos display': '"Aptos Display", "Aptos", "Calibri", "Carlito", sans-serif',
  'segoe ui': '"Segoe UI", "Ubuntu", "Noto Sans", sans-serif',
};

export function fontCss(f: string | undefined, theme: Theme): string | undefined {
  if (!f) return undefined;
  let name = f;
  if (f === '+mj-lt' || f === '+mj-ea' || f === '+mj-cs') name = theme.fonts.major;
  else if (f === '+mn-lt' || f === '+mn-ea' || f === '+mn-cs') name = theme.fonts.minor;
  return FONT_FALLBACK[name.toLowerCase()] ?? `"${name}", "Liberation Sans", sans-serif`;
}

/* ------------------------------------------------------------------ helpers */

export function walk(els: Elem[], fn: (e: Elem) => void) {
  for (const e of els) {
    fn(e);
    if (e.kind === 'group') walk(e.children, fn);
  }
}

export function findElem(els: Elem[], id: string): Elem | undefined {
  for (const e of els) {
    if (e.id === id) return e;
    if (e.kind === 'group') {
      const c = findElem(e.children, id);
      if (c) return c;
    }
  }
  return undefined;
}

export function plainText(t: TextBody | undefined): string {
  return t ? t.paras.map((p) => p.runs.map((r) => (r.br ? '\n' : r.t)).join('')).join('\n') : '';
}

export function textBody(text: string, run: Partial<Run> = {}, para: Partial<Para> = {}): TextBody {
  return { paras: text.split('\n').map((l) => ({ ...para, runs: l ? [{ ...run, t: l }] : [] })) };
}

export function layoutOf(p: Pres, s: Slide): Layout | undefined {
  return p.layouts.find((l) => l.id === s.layout) ?? p.layouts[0];
}

const TITLE_TYPES = new Set(['title', 'ctrTitle']);
const BODY_TYPES = new Set(['body', 'obj', 'subTitle', 'tbl', 'chart', 'pic', 'media', 'clipArt', 'dgm']);

/** The layout / master placeholder a slide placeholder inherits from. */
export function matchPh(list: PhDef[], ph: Placeholder): PhDef | undefined {
  if (ph.idx !== undefined && ph.idx !== 0) {
    const byIdx = list.find((p) => p.idx === ph.idx);
    if (byIdx) return byIdx;
  }
  const exact = list.find((p) => p.type === ph.type && (ph.idx === undefined || ph.idx === 0 || p.idx === undefined || p.idx === ph.idx));
  if (exact) return exact;
  if (TITLE_TYPES.has(ph.type)) return list.find((p) => TITLE_TYPES.has(p.type));
  if (BODY_TYPES.has(ph.type)) return list.find((p) => p.type === 'body') ?? list.find((p) => BODY_TYPES.has(p.type));
  return undefined;
}

export interface Inherited {
  geo?: { x: number; y: number; w: number; h: number };
  levels: LevelStyle[];
  anchor?: TextBody['anchor'];
  inset?: TextBody['inset'];
  fill?: Fill;
  line?: Line;
  prompt?: string;
}

function mergeLevels(...lists: (LevelStyle[] | undefined)[]): LevelStyle[] {
  const out: LevelStyle[] = [];
  for (let i = 0; i < 9; i++) {
    const l: LevelStyle = {};
    for (const list of lists) if (list?.[i]) Object.assign(l, Object.fromEntries(Object.entries(list[i]).filter(([, v]) => v !== undefined)));
    out.push(l);
  }
  return out;
}

/** Inherited geometry and text styles for an element (placeholder chain or default text style). */
export function inherited(p: Pres, layout: Layout | undefined, ph: Placeholder | undefined, from: 'slide' | 'layout' = 'slide'): Inherited {
  if (!ph) return { levels: mergeLevels(p.defaultText) };
  const lp = from === 'slide' && layout ? matchPh(layout.placeholders, ph) : undefined;
  const mp = matchPh(p.master.placeholders, lp ?? ph);
  const base = TITLE_TYPES.has(ph.type) ? p.master.title : BODY_TYPES.has(ph.type) ? p.master.body : p.master.other;
  const src = lp ?? mp;
  return {
    geo: src ? { x: src.x, y: src.y, w: src.w, h: src.h } : undefined,
    levels: mergeLevels(p.defaultText, base, mp?.levels, lp?.levels),
    anchor: lp?.anchor ?? mp?.anchor,
    inset: lp?.inset ?? mp?.inset,
    fill: lp?.fill ?? mp?.fill,
    line: lp?.line ?? mp?.line,
    prompt: lp?.prompt ?? mp?.prompt,
  };
}

export function slideBg(p: Pres, s: Slide): Background {
  const l = layoutOf(p, s);
  return s.bg ?? l?.bg ?? p.master.bg ?? { type: 'solid', color: 'bg1' };
}

export const ANIM_LABEL: Record<AnimEffect, string> = { appear: 'Appear', fade: 'Fade', fly: 'Fly In', wipe: 'Wipe', zoom: 'Zoom', other: 'Other' };
export const TRANSITION_LABEL: Record<TransitionType, string> = { none: 'None', fade: 'Fade', push: 'Push', wipe: 'Wipe', cover: 'Cover', split: 'Split', zoom: 'Zoom', other: 'Other' };

export function elemLabel(e: Elem): string {
  if (e.kind === 'shape') {
    const t = plainText(e.text).trim().split('\n')[0];
    if (t) return t.length > 28 ? t.slice(0, 27) + '…' : t;
    if (e.ph) return e.ph.type === 'title' || e.ph.type === 'ctrTitle' ? 'Title' : 'Placeholder';
    return e.txBox ? 'Text box' : e.geom === 'line' || e.cxn ? 'Line' : e.name || 'Shape';
  }
  if (e.kind === 'image') return e.name || 'Picture';
  if (e.kind === 'table') return 'Table';
  if (e.kind === 'group') return 'Group';
  return e.label;
}
