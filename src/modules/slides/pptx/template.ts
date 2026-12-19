/**
 * A complete, minimal .pptx package for new presentations: one master, seven layouts and a
 * theme, in our own design. New decks are read from it like any other file.
 */
import JSZip from 'jszip';
import { BUILTIN_THEMES, type Theme } from '../model';
import { NS, esc } from './xml';

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const DECL = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const E = 12700;

interface Ph {
  type?: string;
  idx?: number;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  anchor?: 't' | 'ctr' | 'b';
  /** lstStyle level-1 overrides. */
  lvl1?: string;
  text?: string;
}

function phXml(p: Ph, id: number, sx: number, sy: number, withXfrm = true): string {
  const ph = `<p:ph${p.type ? ` type="${p.type}"` : ''}${p.idx !== undefined ? ` idx="${p.idx}"` : ''}${p.type === 'dt' || p.type === 'ftr' || p.type === 'sldNum' ? ' sz="quarter"' : ''}/>`;
  const xfrm = withXfrm ? `<a:xfrm><a:off x="${Math.round(p.x * sx * E)}" y="${Math.round(p.y * sy * E)}"/><a:ext cx="${Math.round(p.w * sx * E)}" cy="${Math.round(p.h * sy * E)}"/></a:xfrm>` : '';
  const body = `<a:bodyPr${p.anchor ? ` anchor="${p.anchor}"` : ''}/>`;
  const lst = p.lvl1 ? `<a:lstStyle><a:lvl1pPr ${p.lvl1}</a:lstStyle>` : '<a:lstStyle/>';
  const txt = p.text ? `<a:p><a:r><a:rPr lang="en-US"/><a:t>${esc(p.text)}</a:t></a:r></a:p>` : '<a:p><a:endParaRPr lang="en-US"/></a:p>';
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${esc(p.name)}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr>${xfrm}</p:spPr><p:txBody>${body}${lst}${txt}</p:txBody></p:sp>`;
}

const tree = (inner: string) =>
  `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${inner}</p:spTree>`;

// Geometry on a 960 × 540 pt slide; scaled for other sizes.
const TITLE: Ph = { type: 'title', name: 'Title', x: 66, y: 28.75, w: 828, h: 104.4, anchor: 'ctr' };
const BODY: Ph = { type: 'body', idx: 1, name: 'Text', x: 66, y: 143.75, w: 828, h: 342.6 };
const FOOT: Ph[] = [
  { type: 'dt', idx: 10, name: 'Date', x: 66, y: 500.5, w: 216, h: 28.75, anchor: 'ctr', lvl1: 'algn="l"><a:defRPr sz="1200"><a:solidFill><a:schemeClr val="tx1"><a:tint val="75000"/></a:schemeClr></a:solidFill></a:defRPr></a:lvl1pPr>' },
  { type: 'ftr', idx: 11, name: 'Footer', x: 318, y: 500.5, w: 324, h: 28.75, anchor: 'ctr', lvl1: 'algn="ctr"><a:defRPr sz="1200"><a:solidFill><a:schemeClr val="tx1"><a:tint val="75000"/></a:schemeClr></a:solidFill></a:defRPr></a:lvl1pPr>' },
  { type: 'sldNum', idx: 12, name: 'Slide Number', x: 678, y: 500.5, w: 216, h: 28.75, anchor: 'ctr', lvl1: 'algn="r"><a:defRPr sz="1200"><a:solidFill><a:schemeClr val="tx1"><a:tint val="75000"/></a:schemeClr></a:solidFill></a:defRPr></a:lvl1pPr>' },
];

interface LayoutDef {
  name: string;
  type: string;
  phs: Ph[];
}

export const TEMPLATE_LAYOUTS: LayoutDef[] = [
  {
    name: 'Title Slide',
    type: 'title',
    phs: [
      { type: 'ctrTitle', name: 'Title', x: 120, y: 88.4, w: 720, h: 188, anchor: 'b', lvl1: 'algn="ctr"><a:defRPr sz="6000"/></a:lvl1pPr>' },
      { type: 'subTitle', idx: 1, name: 'Subtitle', x: 120, y: 283.6, w: 720, h: 130.4, lvl1: 'marL="0" indent="0" algn="ctr"><a:buNone/><a:defRPr sz="2400"/></a:lvl1pPr>' },
    ],
  },
  { name: 'Title and Content', type: 'obj', phs: [TITLE, BODY] },
  {
    name: 'Section Header',
    type: 'secHead',
    phs: [
      { type: 'title', name: 'Title', x: 65.5, y: 134.6, w: 828, h: 224.6, anchor: 'b', lvl1: '><a:defRPr sz="6000"/></a:lvl1pPr>' },
      { type: 'body', idx: 1, name: 'Text', x: 65.5, y: 361.4, w: 828, h: 118.1, lvl1: 'marL="0" indent="0"><a:buNone/><a:defRPr sz="2400"><a:solidFill><a:schemeClr val="tx1"><a:tint val="75000"/></a:schemeClr></a:solidFill></a:defRPr></a:lvl1pPr>' },
    ],
  },
  {
    name: 'Two Content',
    type: 'twoObj',
    phs: [TITLE, { ...BODY, name: 'Left content', w: 408 }, { ...BODY, idx: 2, name: 'Right content', x: 486, w: 408 }],
  },
  {
    name: 'Comparison',
    type: 'twoTxTwoObj',
    phs: [
      TITLE,
      { type: 'body', idx: 1, name: 'Left heading', x: 66, y: 132.4, w: 408, h: 52.6, anchor: 'b', lvl1: 'marL="0" indent="0"><a:buNone/><a:defRPr sz="2400" b="1"/></a:lvl1pPr>' },
      { type: 'body', idx: 2, name: 'Left content', x: 66, y: 185, w: 408, h: 300 },
      { type: 'body', idx: 3, name: 'Right heading', x: 486, y: 132.4, w: 408, h: 52.6, anchor: 'b', lvl1: 'marL="0" indent="0"><a:buNone/><a:defRPr sz="2400" b="1"/></a:lvl1pPr>' },
      { type: 'body', idx: 4, name: 'Right content', x: 486, y: 185, w: 408, h: 300 },
    ],
  },
  { name: 'Title Only', type: 'titleOnly', phs: [TITLE] },
  { name: 'Blank', type: 'blank', phs: [] },
];

function themeXml(t: Theme): string {
  const c = (k: string) => `<a:${k}><a:srgbClr val="${t.colors[k].slice(1)}"/></a:${k}>`;
  const slots = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
  return (
    HEAD +
    `<a:theme xmlns:a="${NS.a}" name="${esc(t.name)}"><a:themeElements><a:clrScheme name="${esc(t.name)}">${slots.map(c).join('')}</a:clrScheme>` +
    `<a:fontScheme name="${esc(t.name)}"><a:majorFont><a:latin typeface="${esc(t.fonts.major)}"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="${esc(t.fonts.minor)}"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>` +
    `<a:fmtScheme name="${esc(t.name)}"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill>` +
    `<a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:schemeClr val="phClr"><a:lumMod val="110000"/><a:satMod val="105000"/><a:tint val="67000"/></a:schemeClr></a:gs><a:gs pos="100000"><a:schemeClr val="phClr"><a:lumMod val="105000"/><a:satMod val="109000"/><a:tint val="81000"/></a:schemeClr></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill>` +
    `<a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:schemeClr val="phClr"><a:satMod val="103000"/><a:lumMod val="102000"/><a:tint val="94000"/></a:schemeClr></a:gs><a:gs pos="100000"><a:schemeClr val="phClr"><a:lumMod val="99000"/><a:satMod val="120000"/><a:shade val="78000"/></a:schemeClr></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill></a:fillStyleLst>` +
    `<a:lnStyleLst><a:ln w="6350" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln><a:ln w="12700" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln><a:ln w="19050" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln></a:lnStyleLst>` +
    `<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst><a:outerShdw blurRad="57150" dist="19050" dir="5400000" algn="ctr" rotWithShape="0"><a:srgbClr val="000000"><a:alpha val="63000"/></a:srgbClr></a:outerShdw></a:effectLst></a:effectStyle></a:effectStyleLst>` +
    `<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:tint val="95000"/><a:satMod val="170000"/></a:schemeClr></a:solidFill><a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:schemeClr val="phClr"><a:tint val="93000"/><a:satMod val="150000"/><a:shade val="98000"/><a:lumMod val="102000"/></a:schemeClr></a:gs><a:gs pos="100000"><a:schemeClr val="phClr"><a:tint val="98000"/><a:satMod val="130000"/><a:shade val="90000"/><a:lumMod val="103000"/></a:schemeClr></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill></a:bgFillStyleLst></a:fmtScheme>` +
    `</a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`
  );
}

function lvl(i: number, sz: number, extra = ''): string {
  const marL = 228600 + i * 457200;
  return `<a:lvl${i + 1}pPr marL="${marL}" indent="-228600" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:spcBef><a:spcPts val="${i === 0 ? 1000 : 500}"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="${i % 2 ? '–' : '•'}"/><a:defRPr sz="${sz}" kern="1200"${extra}><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${i + 1}pPr>`;
}

const plain = (i: number) =>
  `<a:lvl${i + 1}pPr marL="${i * 457200}" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="1800" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${i + 1}pPr>`;

function masterXml(sx: number, sy: number): string {
  const phs = [TITLE, BODY, ...FOOT].map((p, i) => phXml({ ...p, lvl1: p.type === 'title' || p.type === 'body' ? undefined : p.lvl1, text: p.type === 'title' ? 'Click to edit title style' : p.type === 'body' ? 'Click to edit text styles' : undefined }, i + 2, sx, sy)).join('');
  const sizes = [2800, 2400, 2000, 1800, 1800, 1800, 1800, 1800, 1800];
  return (
    HEAD +
    `<p:sldMaster ${DECL}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>${tree(phs)}</p:cSld>` +
    `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
    `<p:sldLayoutIdLst>${TEMPLATE_LAYOUTS.map((_, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="rId${i + 1}"/>`).join('')}</p:sldLayoutIdLst>` +
    `<p:txStyles><p:titleStyle><a:lvl1pPr algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:spcBef><a:spcPct val="0"/></a:spcBef><a:buNone/><a:defRPr sz="4400" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/><a:cs typeface="+mj-cs"/></a:defRPr></a:lvl1pPr></p:titleStyle>` +
    `<p:bodyStyle>${sizes.map((s, i) => lvl(i, s)).join('')}</p:bodyStyle>` +
    `<p:otherStyle><a:defPPr><a:defRPr lang="en-US"/></a:defPPr>${sizes.map((_, i) => plain(i)).join('')}</p:otherStyle></p:txStyles></p:sldMaster>`
  );
}

function layoutXml(l: LayoutDef, sx: number, sy: number): string {
  const showFooters = l.type !== 'blank' || true;
  const phs = [...l.phs, ...(showFooters ? FOOT : [])].map((p, i) => phXml({ ...p, lvl1: p.type === 'dt' || p.type === 'ftr' || p.type === 'sldNum' ? undefined : p.lvl1 }, i + 2, sx, sy)).join('');
  return HEAD + `<p:sldLayout ${DECL} type="${l.type}" preserve="1"><p:cSld name="${esc(l.name)}">${tree(phs)}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
}

const rels = (items: [string, string, string][]) =>
  HEAD + `<Relationships xmlns="${NS.rel}">${items.map(([id, type, target]) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`).join('')}</Relationships>`;

/** Bytes of a new presentation: no slides yet (the caller adds the first one). */
export async function blankPptx(opts: { theme?: Theme; w?: number; h?: number } = {}): Promise<Uint8Array> {
  const theme = opts.theme ?? BUILTIN_THEMES[0];
  const w = opts.w ?? 960, h = opts.h ?? 540;
  const sx = w / 960, sy = h / 540;
  const z = new JSZip();
  const L = TEMPLATE_LAYOUTS.length;
  z.file(
    '[Content_Types].xml',
    HEAD +
      `<Types xmlns="${NS.ct}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>` +
      `<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>` +
      `<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>` +
      TEMPLATE_LAYOUTS.map((_, i) => `<Override PartName="/ppt/slideLayouts/slideLayout${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>`).join('') +
      `<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>` +
      `<Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>` +
      `<Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>` +
      `<Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>` +
      `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
      `<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`,
  );
  z.file('_rels/.rels', rels([['rId1', 'officeDocument', 'ppt/presentation.xml'], ['rId2', 'extended-properties', 'docProps/app.xml']]).replace('</Relationships>', `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`));
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  z.file(
    'docProps/core.xml',
    HEAD +
      `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Presentation</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`,
  );
  z.file('docProps/app.xml', HEAD + `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Qalam Slides</Application><PresentationFormat>On-screen Show</PresentationFormat><Slides>0</Slides><HiddenSlides>0</HiddenSlides></Properties>`);
  z.file(
    'ppt/presentation.xml',
    HEAD +
      `<p:presentation ${DECL} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst/>` +
      `<p:sldSz cx="${Math.round(w * E)}" cy="${Math.round(h * E)}"/><p:notesSz cx="6858000" cy="9144000"/>` +
      `<p:defaultTextStyle><a:defPPr><a:defRPr lang="en-US"/></a:defPPr>${Array.from({ length: 9 }, (_, i) => plain(i)).join('')}</p:defaultTextStyle></p:presentation>`,
  );
  z.file('ppt/_rels/presentation.xml.rels', rels([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ['rId2', 'theme', 'theme/theme1.xml'], ['rId3', 'presProps', 'presProps.xml'], ['rId4', 'viewProps', 'viewProps.xml'], ['rId5', 'tableStyles', 'tableStyles.xml']]));
  z.file('ppt/presProps.xml', HEAD + `<p:presentationPr ${DECL}/>`);
  z.file('ppt/viewProps.xml', HEAD + `<p:viewPr ${DECL}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>`);
  z.file('ppt/tableStyles.xml', HEAD + `<a:tblStyleLst xmlns:a="${NS.a}" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`);
  z.file('ppt/theme/theme1.xml', themeXml(theme));
  z.file('ppt/slideMasters/slideMaster1.xml', masterXml(sx, sy));
  z.file('ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([...TEMPLATE_LAYOUTS.map((_, i): [string, string, string] => [`rId${i + 1}`, 'slideLayout', `../slideLayouts/slideLayout${i + 1}.xml`]), [`rId${L + 1}`, 'theme', '../theme/theme1.xml']]));
  TEMPLATE_LAYOUTS.forEach((l, i) => {
    z.file(`ppt/slideLayouts/slideLayout${i + 1}.xml`, layoutXml(l, sx, sy));
    z.file(`ppt/slideLayouts/_rels/slideLayout${i + 1}.xml.rels`, rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]));
  });
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
