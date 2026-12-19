/**
 * .pptx writer. Starts from the package that was opened (or the blank template) and changes
 * only what the user changed: untouched slides keep their exact XML, untouched elements keep
 * theirs, and parts the editor does not know (charts, notes, comments, media) are carried over.
 */
import JSZip from 'jszip';
import type { Anim, Elem, Media, Pres, Slide, Theme } from '../model';
import { EMU, walk } from '../model';
import type { Package } from './read';
import { bgXml, elemXml, frag, noInv, timingXml, transitionXml, type GenCtx } from './gen';
import { CT, MIME, NS, REL, attr, esc, extOf, find, findAll, kid, kids, parseRels, parseXml, relativeTarget, relsPath, relsXml, serialize, type Rel } from './xml';

const SLIDE_SKELETON = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;

/** Parts a slide owns: copied (not shared) when the slide is duplicated. */
const OWNED = /\/(chart|chartUserShapes|diagramData|diagramLayout|diagramQuickStyle|diagramColors|diagramDrawing|package|oleObject|notesSlide|comments|tags|customXml|themeOverride|chartStyle|chartColorStyle)$/;

class ContentTypes {
  doc: Document;
  constructor(xml: string) {
    this.doc = parseXml(xml);
  }
  get root() {
    return this.doc.documentElement;
  }
  override(part: string): string | null {
    const o = kids(this.root, 'Override').find((e) => e.getAttribute('PartName') === '/' + part);
    return o?.getAttribute('ContentType') ?? null;
  }
  setOverride(part: string, ct: string) {
    this.remove(part);
    const e = this.doc.createElementNS(NS.ct, 'Override');
    e.setAttribute('PartName', '/' + part);
    e.setAttribute('ContentType', ct);
    this.root.appendChild(e);
  }
  remove(part: string) {
    for (const o of kids(this.root, 'Override')) if (o.getAttribute('PartName') === '/' + part) this.root.removeChild(o);
  }
  ensureDefault(ext: string, ct: string) {
    if (kids(this.root, 'Default').some((d) => d.getAttribute('Extension')?.toLowerCase() === ext)) return;
    const e = this.doc.createElementNS(NS.ct, 'Default');
    e.setAttribute('Extension', ext);
    e.setAttribute('ContentType', ct);
    this.root.insertBefore(e, kids(this.root, 'Override')[0] ?? null);
  }
  toString() {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + serialize(this.doc.documentElement);
  }
}

function nextName(zip: JSZip, dir: string, base: string, ext: string, taken: Set<string>): string {
  for (let i = 1; ; i++) {
    const p = `${dir}/${base}${i}.${ext}`;
    if (!zip.file(p) && !taken.has(p)) {
      taken.add(p);
      return p;
    }
  }
}

function nextRid(rels: { id: string }[]): string {
  let n = 1;
  const used = new Set(rels.map((r) => r.id));
  while (used.has(`rId${n}`)) n++;
  return `rId${n}`;
}

const sameTheme = (a: Theme, b: Theme) => JSON.stringify(a) === JSON.stringify(b);

function patchTheme(xml: string, t: Theme): string {
  const d = parseXml(xml);
  const cs = find(d, 'clrScheme');
  if (cs) {
    cs.setAttribute('name', t.name);
    for (const c of kids(cs)) {
      const hex = t.colors[c.localName];
      if (!hex) continue;
      while (c.firstChild) c.removeChild(c.firstChild);
      c.appendChild(d.importNode(frag(`<a:srgbClr val="${hex.slice(1).toUpperCase()}"/>`), true));
    }
  }
  const fs = find(d, 'fontScheme');
  if (fs) {
    fs.setAttribute('name', t.name);
    kid(kid(fs, 'majorFont'), 'latin')?.setAttribute('typeface', t.fonts.major);
    kid(kid(fs, 'minorFont'), 'latin')?.setAttribute('typeface', t.fonts.minor);
  }
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + serialize(d.documentElement);
}

/** Scale every top-level frame of a master/layout (after a slide size change). */
function scaleFrames(xml: string, sx: number, sy: number): string {
  const d = parseXml(xml);
  const tree = find(d, 'spTree');
  for (const x of findAll(tree, 'xfrm')) {
    const off = kid(x, 'off'), ext = kid(x, 'ext');
    // Child spaces of groups (chOff/chExt) stay as they are: only the outer frame moves.
    const inGroup = x.parentElement?.parentElement?.parentElement?.localName === 'grpSp' && x.parentElement?.parentElement?.parentElement !== tree;
    if (inGroup) continue;
    off?.setAttribute('x', String(Math.round(Number(off.getAttribute('x')) * sx)));
    off?.setAttribute('y', String(Math.round(Number(off.getAttribute('y')) * sy)));
    ext?.setAttribute('cx', String(Math.round(Number(ext.getAttribute('cx')) * sx)));
    ext?.setAttribute('cy', String(Math.round(Number(ext.getAttribute('cy')) * sy)));
  }
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + serialize(d.documentElement);
}

export async function writePptx(pres: Pres, media: Map<string, Media>, pkg: Package): Promise<Uint8Array> {
  // Work on a copy so the opened package stays the reference for "unchanged".
  const zip = new JSZip();
  for (const [name, f] of Object.entries(pkg.zip.files)) {
    if (f.dir) continue;
    zip.file(name, await f.async('uint8array'));
  }
  const read = async (p: string) => (zip.file(p) ? zip.file(p)!.async('string') : null);
  const ct = new ContentTypes((await read('[Content_Types].xml')) ?? `<Types xmlns="${NS.ct}"/>`);
  const taken = new Set<string>();

  // Theme (Design tab)
  if (pkg.themePart && !sameTheme(pres.theme, pkg.origTheme)) {
    const tx = await read(pkg.themePart);
    if (tx) zip.file(pkg.themePart, patchTheme(tx, pres.theme));
  }

  // Slide size
  const presDoc = parseXml((await read(pkg.presPart))!);
  const resized = Math.abs(pres.w - pkg.origSize.w) > 0.01 || Math.abs(pres.h - pkg.origSize.h) > 0.01;
  if (resized) {
    const sz = find(presDoc, 'sldSz');
    if (sz) {
      sz.setAttribute('cx', String(Math.round(pres.w * EMU)));
      sz.setAttribute('cy', String(Math.round(pres.h * EMU)));
      sz.removeAttribute('type');
    }
    const sx = pres.w / pkg.origSize.w, sy = pres.h / pkg.origSize.h;
    const masterRels = parseRels(await read(relsPath(pkg.masterPart)), pkg.masterPart);
    for (const p of [pkg.masterPart, ...masterRels.filter((r) => r.type === REL.layout).map((r) => r.path)]) {
      const x = await read(p);
      if (x) zip.file(p, scaleFrames(x, sx, sy));
    }
  }

  // New pictures go into ppt/media once, whichever slides use them.
  const mediaPath = new Map<string, string>(pkg.mediaPart);
  const mediaFor = (key: string): string | null => {
    const known = mediaPath.get(key);
    if (known) return known;
    const m = media.get(key);
    if (!m) return null;
    const ext = Object.entries(MIME).find(([, v]) => v === m.mime)?.[0] ?? 'png';
    const p = nextName(zip, 'ppt/media', 'image', ext, taken);
    zip.file(p, m.bytes);
    ct.ensureDefault(ext, m.mime);
    mediaPath.set(key, p);
    return p;
  };

  const presRelsPath = relsPath(pkg.presPart);
  const presRels = parseRels(await read(presRelsPath), pkg.presPart);
  const usedParts = new Set<string>();
  const finalSlides: { slide: Slide; part: string; rid: string; sldId: number | null }[] = [];
  const origSldIds = new Map<string, number>();
  for (const s of kids(find(presDoc, 'sldIdLst'), 'sldId')) {
    const rid = s.getAttributeNS(NS.r, 'id') || s.getAttribute('r:id') || '';
    const rel = presRels.find((r) => r.id === rid);
    if (rel) origSldIds.set(rel.path, Number(s.getAttribute('id')));
  }

  for (const slide of pres.slides) {
    let part = slide.part && !usedParts.has(slide.part) && zip.file(slide.part) ? slide.part : null;
    const isNew = !part;
    if (!part) part = nextName(zip, 'ppt/slides', 'slide', 'xml', taken);
    usedParts.add(part);
    const keepSlide = !isNew && pkg.pristine.has(slide);
    if (!keepSlide) await writeSlide(zip, ct, pres, slide, part, isNew, pkg, mediaFor, taken);
    let rid = isNew ? '' : (pkg.slideRid.get(slide.id) ?? presRels.find((r) => r.path === part)?.id ?? '');
    if (!rid) {
      rid = nextRid(presRels);
      presRels.push({ id: rid, type: REL.slide, target: relativeTarget(pkg.presPart, part), path: part, external: false });
    }
    finalSlides.push({ slide, part, rid, sldId: isNew ? null : (origSldIds.get(part) ?? null) });
  }

  // Slides that were deleted: drop their parts (and their notes / comments).
  const removedIds = new Set<number>();
  for (const r of presRels.filter((r) => r.type === REL.slide)) {
    if (usedParts.has(r.path)) continue;
    const id = origSldIds.get(r.path);
    if (id !== undefined) removedIds.add(id);
    const rels = parseRels(await read(relsPath(r.path)), r.path);
    for (const o of rels) {
      if (o.external || !/\/(notesSlide|comments)$/.test(o.type)) continue;
      zip.remove(o.path);
      zip.remove(relsPath(o.path));
      ct.remove(o.path);
    }
    zip.remove(r.path);
    zip.remove(relsPath(r.path));
    ct.remove(r.path);
  }
  const keptRels = presRels.filter((r) => r.type !== REL.slide || usedParts.has(r.path));

  // sldIdLst in the new order.
  let maxId = Math.max(255, ...origSldIds.values());
  for (const f of finalSlides) if (f.sldId === null) f.sldId = ++maxId;
  const lst = find(presDoc, 'sldIdLst') ?? (() => {
    const e = presDoc.createElementNS(NS.p, 'p:sldIdLst');
    const after = find(presDoc, 'sldMasterIdLst');
    after?.parentNode?.insertBefore(e, after.nextSibling);
    return e;
  })();
  while (lst.firstChild) lst.removeChild(lst.firstChild);
  for (const f of finalSlides) {
    const e = presDoc.createElementNS(NS.p, 'p:sldId');
    e.setAttribute('id', String(f.sldId));
    e.setAttributeNS(NS.r, 'r:id', f.rid);
    lst.appendChild(e);
  }
  if (!finalSlides.length) lst.parentNode?.removeChild(lst);
  updateSections(presDoc, finalSlides.map((f) => ({ id: f.sldId!, orig: !!f.slide.part && origSldIds.get(f.part) === f.sldId })), removedIds);
  for (const cs of findAll(presDoc, 'custShow')) for (const s of findAll(cs, 'sld')) {
    const rid = s.getAttributeNS(NS.r, 'id') || s.getAttribute('r:id');
    if (!keptRels.some((r) => r.id === rid)) s.parentNode?.removeChild(s);
  }
  zip.file(pkg.presPart, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + serialize(presDoc.documentElement));
  zip.file(presRelsPath, relsXml(keptRels));

  // docProps/app.xml slide count
  const app = await read('docProps/app.xml');
  if (app) {
    const d = parseXml(app);
    const s = find(d, 'Slides');
    if (s) s.textContent = String(finalSlides.length);
    const hs = find(d, 'HiddenSlides');
    if (hs) hs.textContent = String(finalSlides.filter((f) => f.slide.hidden).length);
    zip.file('docProps/app.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + serialize(d.documentElement));
  }

  zip.file('[Content_Types].xml', ct.toString());
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 }, mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
}

/** Keep PowerPoint sections consistent: no deleted ids, new slides join the section before them. */
function updateSections(doc: Document, order: { id: number; orig: boolean }[], removed: Set<number>) {
  const list = findAll(doc, 'sectionLst')[0];
  if (!list) return;
  const sections = kids(list, 'section');
  const owner = new Map<number, Element>();
  for (const s of sections) for (const id of findAll(s, 'sldId')) owner.set(Number(id.getAttribute('id')), s);
  let cur: Element | undefined = sections[0];
  const members = new Map<Element, number[]>(sections.map((s) => [s, []]));
  for (const o of order) {
    const sec = owner.get(o.id);
    if (sec && members.get(sec)!.length >= 0 && (sec === cur || sections.indexOf(sec) > sections.indexOf(cur!))) cur = sec;
    if (cur) members.get(cur)!.push(o.id);
  }
  for (const s of sections) {
    let l = kid(s, 'sldIdLst');
    if (!l) {
      l = doc.createElementNS(NS.p14, 'p14:sldIdLst');
      s.appendChild(l);
    }
    while (l.firstChild) l.removeChild(l.firstChild);
    for (const id of members.get(s)!) {
      if (removed.has(id)) continue;
      const e = doc.createElementNS(NS.p14, 'p14:sldId');
      e.setAttribute('id', String(id));
      l.appendChild(e);
    }
  }
}

async function cloneOwned(zip: JSZip, ct: ContentTypes, rels: Rel[], newSlidePart: string, taken: Set<string>): Promise<Rel[]> {
  const out: Rel[] = [];
  for (const r of rels) {
    if (r.external || !OWNED.test(r.type) || !zip.file(r.path)) {
      out.push({ ...r, target: r.external ? r.target : relativeTarget(newSlidePart, r.path) });
      continue;
    }
    const dir = r.path.slice(0, r.path.lastIndexOf('/'));
    const file = r.path.slice(r.path.lastIndexOf('/') + 1);
    const m = /^(.*?)(\d*)\.(\w+)$/.exec(file)!;
    const np = nextName(zip, dir, m[1], m[3], taken);
    let data: string | Uint8Array = await zip.file(r.path)!.async('uint8array');
    const subRels = parseRels(zip.file(relsPath(r.path)) ? await zip.file(relsPath(r.path))!.async('string') : null, r.path);
    if (subRels.length) {
      // Notes point back at their slide; charts own embedded workbooks.
      const fixed: Rel[] = [];
      for (const s of subRels) {
        if (s.type === REL.slide) fixed.push({ ...s, target: relativeTarget(np, newSlidePart) });
        else if (!s.external && /\/package$|\/oleObject$|\/chartUserShapes$|\/chartStyle$|\/chartColorStyle$/.test(s.type) && zip.file(s.path)) {
          const sd = s.path.slice(0, s.path.lastIndexOf('/'));
          const sf = s.path.slice(s.path.lastIndexOf('/') + 1);
          const sm = /^(.*?)(\d*)\.(\w+)$/.exec(sf)!;
          const snp = nextName(zip, sd, sm[1], sm[3], taken);
          zip.file(snp, await zip.file(s.path)!.async('uint8array'));
          const sct = ct.override(s.path);
          if (sct) ct.setOverride(snp, sct);
          fixed.push({ ...s, target: relativeTarget(np, snp) });
        } else fixed.push({ ...s, target: s.external ? s.target : relativeTarget(np, s.path) });
      }
      zip.file(relsPath(np), relsXml(fixed));
    }
    zip.file(np, data);
    data = '';
    const c = ct.override(r.path);
    if (c) ct.setOverride(np, c);
    out.push({ ...r, path: np, target: relativeTarget(newSlidePart, np) });
  }
  return out;
}

async function writeSlide(
  zip: JSZip, ct: ContentTypes, pres: Pres, slide: Slide, part: string, isNew: boolean, pkg: Package,
  mediaFor: (key: string) => string | null, taken: Set<string>,
) {
  const srcPart = isNew ? slide.from : part;
  const srcXml = srcPart && zip.file(srcPart) ? await zip.file(srcPart)!.async('string') : null;
  const doc = parseXml(srcXml ?? SLIDE_SKELETON);
  let rels = parseRels(srcPart && zip.file(relsPath(srcPart)) ? await zip.file(relsPath(srcPart))!.async('string') : null, srcPart ?? part);
  if (isNew && srcPart) rels = await cloneOwned(zip, ct, rels, part, taken);
  else if (isNew) rels = [];

  // Layout
  const layoutRel = rels.find((r) => r.type === REL.layout);
  const layoutPart = slide.layout || pres.layouts[0]?.id;
  if (layoutPart) {
    if (layoutRel) {
      layoutRel.path = layoutPart;
      layoutRel.target = relativeTarget(part, layoutPart);
    } else rels.push({ id: nextRid(rels), type: REL.layout, target: relativeTarget(part, layoutPart), path: layoutPart, external: false });
  }

  // Which elements may be written verbatim: untouched and read from the slide whose
  // relationships this part now carries.
  const origin = srcPart;
  const keep = (e: Elem) => pkg.pristine.has(e) && !!origin && pkg.origin.get(e) === origin;

  const relCache = new Map<string, string>();
  const used = new Set<number>([1]);
  const assigned = new Map<Elem, number>();
  walk(slide.elements, (e) => {
    if (keep(e) && e.nid !== undefined && !used.has(e.nid)) {
      used.add(e.nid);
      assigned.set(e, e.nid);
    }
  });
  let maxNid = Math.max(1, ...used);
  const g: GenCtx = {
    rel(key) {
      const c = relCache.get(key);
      if (c) return c;
      const p = mediaFor(key);
      if (!p) return '';
      const ex = rels.find((r) => r.type === REL.image && r.path === p);
      const id = ex?.id ?? nextRid(rels);
      if (!ex) rels.push({ id, type: REL.image, target: relativeTarget(part, p), path: p, external: false });
      relCache.set(key, id);
      return id;
    },
    nid(e) {
      const a = assigned.get(e);
      if (a !== undefined) return a;
      const id = e.nid !== undefined && !used.has(e.nid) ? e.nid : ++maxNid;
      maxNid = Math.max(maxNid, id);
      used.add(id);
      assigned.set(e, id);
      return id;
    },
  };

  const sld = doc.documentElement;
  if (slide.hidden) sld.setAttribute('show', '0');
  else sld.removeAttribute('show');
  const cSld = kid(sld, 'cSld')!;
  // Background
  const oldBg = kid(cSld, 'bg');
  if (!(slide.bg && pkg.pristine.has(slide.bg) && oldBg)) {
    if (oldBg) cSld.removeChild(oldBg);
    if (slide.bg) cSld.insertBefore(doc.importNode(frag(bgXml(slide.bg, g)), true), cSld.firstElementChild);
  }
  // Shape tree
  const tree = kid(cSld, 'spTree')!;
  for (const c of kids(tree)) if (c.localName !== 'nvGrpSpPr' && c.localName !== 'grpSpPr') tree.removeChild(c);
  for (const e of slide.elements) {
    const x = elemXml(e, g, noInv, keep);
    if (x) tree.appendChild(doc.importNode(frag(x), true));
  }
  // Transition
  const origTransition = slide.transition && pkg.pristine.has(slide.transition);
  if (!origTransition) {
    for (const c of kids(sld)) if (c.localName === 'transition' || (c.localName === 'AlternateContent' && find(c, 'transition'))) sld.removeChild(c);
    const tx = transitionXml(slide.transition);
    if (tx) insertAfter(sld, doc.importNode(frag(tx), true) as Element, ['cSld', 'clrMapOvr']);
  }
  // Animations: untouched → the original p:timing stays (also in a copy of an untouched slide).
  const baseAnims = isNew ? (slide.from ? pkg.partAnims.get(slide.from) : undefined) : pkg.origAnims.get(slide.id);
  if (!(baseAnims !== undefined && slide.anims === baseAnims)) {
    const ids = new Map<string, number>();
    const texts = new Set<string>();
    walk(slide.elements, (e) => {
      const n = assigned.get(e);
      if (n !== undefined) ids.set(e.id, n);
      if (e.kind === 'shape' && e.text) texts.add(e.id);
    });
    const old = kid(sld, 'timing');
    if (old) sld.removeChild(old);
    const tm = timingXml(slide.anims, (id) => ids.get(id), texts, (a: Anim) => pkg.pristine.has(a));
    if (tm) insertAfter(sld, doc.importNode(frag(tm), true) as Element, ['cSld', 'clrMapOvr', 'transition', 'AlternateContent']);
  }

  zip.file(part, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + serialize(sld));
  zip.file(relsPath(part), relsXml(rels));
  ct.setOverride(part, CT.slide);
}

function insertAfter(parent: Element, node: Element, after: string[]) {
  let ref: Element | null = null;
  for (const c of kids(parent)) if (after.includes(c.localName)) ref = c;
  parent.insertBefore(node, ref ? ref.nextSibling : parent.firstChild);
}

export { attr, esc, extOf };
