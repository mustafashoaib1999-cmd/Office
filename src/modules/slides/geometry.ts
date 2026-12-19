/**
 * Preset shape outlines (DrawingML prstGeom) as SVG paths for a w × h box.
 * Shapes outside this list are drawn as rectangles and keep their real preset in the file.
 */

export interface GeomInfo {
  label: string;
  /** Shown in the Insert › Shapes menu. */
  menu?: 'basic' | 'arrows' | 'lines' | 'flow' | 'stars';
  /** Open outline (no fill), e.g. lines. */
  open?: boolean;
  adj?: Record<string, number>;
}

export const GEOMS: Record<string, GeomInfo> = {
  line: { label: 'Line', menu: 'lines', open: true },
  straightConnector1: { label: 'Arrow', open: true },
  rect: { label: 'Rectangle', menu: 'basic' },
  roundRect: { label: 'Rounded rectangle', menu: 'basic', adj: { adj: 16667 } },
  ellipse: { label: 'Oval', menu: 'basic' },
  triangle: { label: 'Triangle', menu: 'basic', adj: { adj: 50000 } },
  rtTriangle: { label: 'Right triangle', menu: 'basic' },
  diamond: { label: 'Diamond', menu: 'basic' },
  parallelogram: { label: 'Parallelogram', menu: 'basic', adj: { adj: 25000 } },
  trapezoid: { label: 'Trapezoid', menu: 'basic', adj: { adj: 25000 } },
  pentagon: { label: 'Pentagon', menu: 'basic' },
  hexagon: { label: 'Hexagon', menu: 'basic', adj: { adj: 25000 } },
  octagon: { label: 'Octagon', menu: 'basic', adj: { adj: 29289 } },
  plus: { label: 'Cross', menu: 'basic', adj: { adj: 25000 } },
  donut: { label: 'Ring', menu: 'basic', adj: { adj: 25000 } },
  heart: { label: 'Heart', menu: 'basic' },
  cloud: { label: 'Cloud', menu: 'basic' },
  wedgeRectCallout: { label: 'Speech bubble', menu: 'basic' },
  rightArrow: { label: 'Right arrow', menu: 'arrows', adj: { adj1: 50000, adj2: 50000 } },
  leftArrow: { label: 'Left arrow', menu: 'arrows', adj: { adj1: 50000, adj2: 50000 } },
  upArrow: { label: 'Up arrow', menu: 'arrows', adj: { adj1: 50000, adj2: 50000 } },
  downArrow: { label: 'Down arrow', menu: 'arrows', adj: { adj1: 50000, adj2: 50000 } },
  leftRightArrow: { label: 'Left-right arrow', menu: 'arrows', adj: { adj1: 50000, adj2: 50000 } },
  chevron: { label: 'Chevron', menu: 'arrows', adj: { adj: 50000 } },
  homePlate: { label: 'Pentagon arrow', menu: 'arrows', adj: { adj: 50000 } },
  star4: { label: '4-point star', menu: 'stars' },
  star5: { label: '5-point star', menu: 'stars' },
  star6: { label: '6-point star', menu: 'stars' },
  flowChartProcess: { label: 'Process', menu: 'flow' },
  flowChartDecision: { label: 'Decision', menu: 'flow' },
  flowChartTerminator: { label: 'Terminator', menu: 'flow' },
  flowChartDocument: { label: 'Document', menu: 'flow' },
  bentConnector3: { label: 'Elbow connector', open: true },
  curvedConnector3: { label: 'Curved connector', open: true },
};

export const isLineGeom = (g: string) => !!GEOMS[g]?.open;

const f = (n: number) => +n.toFixed(2);
const poly = (pts: [number, number][]) => 'M' + pts.map(([x, y]) => `${f(x)} ${f(y)}`).join(' L') + ' Z';

function star(w: number, h: number, points: number, inner: number) {
  const pts: [number, number][] = [];
  for (let i = 0; i < points * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    const r = i % 2 ? inner : 1;
    pts.push([w / 2 + (Math.cos(a) * r * w) / 2, h / 2 + (Math.sin(a) * r * h) / 2]);
  }
  return poly(pts);
}

/** SVG path data for a preset in a w × h box. Unknown presets: a rectangle. */
export function geomPath(g: string, w: number, h: number, adj: Record<string, number> = {}): string {
  const ss = Math.min(w, h);
  const a = (k: string, d: number) => (adj[k] ?? GEOMS[g]?.adj?.[k] ?? d) / 100000;
  switch (g) {
    case 'line':
    case 'straightConnector1':
      return `M0 0 L${f(w)} ${f(h)}`;
    case 'bentConnector3':
      return `M0 0 L${f(w / 2)} 0 L${f(w / 2)} ${f(h)} L${f(w)} ${f(h)}`;
    case 'curvedConnector3':
      return `M0 0 C${f(w / 2)} 0 ${f(w / 2)} ${f(h)} ${f(w)} ${f(h)}`;
    case 'roundRect':
    case 'flowChartTerminator': {
      const r = g === 'flowChartTerminator' ? ss / 2 : ss * a('adj', 16667);
      return `M${f(r)} 0 H${f(w - r)} A${f(r)} ${f(r)} 0 0 1 ${f(w)} ${f(r)} V${f(h - r)} A${f(r)} ${f(r)} 0 0 1 ${f(w - r)} ${f(h)} H${f(r)} A${f(r)} ${f(r)} 0 0 1 0 ${f(h - r)} V${f(r)} A${f(r)} ${f(r)} 0 0 1 ${f(r)} 0 Z`;
    }
    case 'ellipse':
      return `M0 ${f(h / 2)} A${f(w / 2)} ${f(h / 2)} 0 1 1 ${f(w)} ${f(h / 2)} A${f(w / 2)} ${f(h / 2)} 0 1 1 0 ${f(h / 2)} Z`;
    case 'triangle':
      return poly([[w * a('adj', 50000), 0], [w, h], [0, h]]);
    case 'rtTriangle':
      return poly([[0, 0], [w, h], [0, h]]);
    case 'diamond':
    case 'flowChartDecision':
      return poly([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]);
    case 'parallelogram': {
      const o = ss * a('adj', 25000);
      return poly([[o, 0], [w, 0], [w - o, h], [0, h]]);
    }
    case 'trapezoid': {
      const o = ss * a('adj', 25000);
      return poly([[o, 0], [w - o, 0], [w, h], [0, h]]);
    }
    case 'pentagon':
      return poly([[w / 2, 0], [w, h * 0.38], [w * 0.81, h], [w * 0.19, h], [0, h * 0.38]]);
    case 'hexagon': {
      const o = ss * a('adj', 25000);
      return poly([[o, 0], [w - o, 0], [w, h / 2], [w - o, h], [o, h], [0, h / 2]]);
    }
    case 'octagon': {
      const o = ss * a('adj', 29289);
      return poly([[o, 0], [w - o, 0], [w, o], [w, h - o], [w - o, h], [o, h], [0, h - o], [0, o]]);
    }
    case 'plus': {
      const o = ss * a('adj', 25000);
      return poly([[o, 0], [w - o, 0], [w - o, o], [w, o], [w, h - o], [w - o, h - o], [w - o, h], [o, h], [o, h - o], [0, h - o], [0, o], [o, o]]);
    }
    case 'donut': {
      const t = ss * a('adj', 25000);
      const rx = w / 2, ry = h / 2, ix = Math.max(0, rx - t), iy = Math.max(0, ry - t);
      return `M0 ${f(ry)} A${f(rx)} ${f(ry)} 0 1 1 ${f(w)} ${f(ry)} A${f(rx)} ${f(ry)} 0 1 1 0 ${f(ry)} Z M${f(t)} ${f(ry)} A${f(ix)} ${f(iy)} 0 1 0 ${f(w - t)} ${f(ry)} A${f(ix)} ${f(iy)} 0 1 0 ${f(t)} ${f(ry)} Z`;
    }
    case 'heart':
      return `M${f(w / 2)} ${f(h * 0.25)} C${f(w / 2)} ${f(-h * 0.1)} ${f(-w * 0.15)} ${f(h * 0.05)} ${f(w * 0.05)} ${f(h * 0.45)} L${f(w / 2)} ${f(h)} L${f(w * 0.95)} ${f(h * 0.45)} C${f(w * 1.15)} ${f(h * 0.05)} ${f(w / 2)} ${f(-h * 0.1)} ${f(w / 2)} ${f(h * 0.25)} Z`;
    case 'cloud': {
      const bumps: [number, number, number][] = [[0.25, 0.4, 0.22], [0.45, 0.25, 0.25], [0.7, 0.3, 0.22], [0.82, 0.55, 0.18], [0.6, 0.72, 0.22], [0.3, 0.7, 0.22], [0.15, 0.55, 0.16]];
      return bumps.map(([cx, cy, r]) => `M${f(w * (cx - r))} ${f(h * cy)} A${f(w * r)} ${f(h * r)} 0 1 1 ${f(w * (cx + r))} ${f(h * cy)} A${f(w * r)} ${f(h * r)} 0 1 1 ${f(w * (cx - r))} ${f(h * cy)} Z`).join(' ');
    }
    case 'wedgeRectCallout':
      return poly([[0, 0], [w, 0], [w, h * 0.8], [w * 0.4, h * 0.8], [w * 0.2, h * 1.12], [w * 0.25, h * 0.8], [0, h * 0.8]]);
    case 'rightArrow':
    case 'leftArrow': {
      const t = (h * a('adj1', 50000)) / 2, hd = Math.min(w, ss * a('adj2', 50000));
      const pts: [number, number][] = [[0, h / 2 - t], [w - hd, h / 2 - t], [w - hd, 0], [w, h / 2], [w - hd, h], [w - hd, h / 2 + t], [0, h / 2 + t]];
      return poly(g === 'leftArrow' ? pts.map(([x, y]) => [w - x, y]) : pts);
    }
    case 'upArrow':
    case 'downArrow': {
      const t = (w * a('adj1', 50000)) / 2, hd = Math.min(h, ss * a('adj2', 50000));
      const pts: [number, number][] = [[w / 2 - t, h], [w / 2 - t, hd], [0, hd], [w / 2, 0], [w, hd], [w / 2 + t, hd], [w / 2 + t, h]];
      return poly(g === 'downArrow' ? pts.map(([x, y]) => [x, h - y]) : pts);
    }
    case 'leftRightArrow': {
      const t = (h * a('adj1', 50000)) / 2, hd = Math.min(w / 2, ss * a('adj2', 50000));
      return poly([[0, h / 2], [hd, 0], [hd, h / 2 - t], [w - hd, h / 2 - t], [w - hd, 0], [w, h / 2], [w - hd, h], [w - hd, h / 2 + t], [hd, h / 2 + t], [hd, h]]);
    }
    case 'chevron': {
      const o = Math.min(w, ss * a('adj', 50000));
      return poly([[0, 0], [w - o, 0], [w, h / 2], [w - o, h], [0, h], [o, h / 2]]);
    }
    case 'homePlate': {
      const o = Math.min(w, ss * a('adj', 50000));
      return poly([[0, 0], [w - o, 0], [w, h / 2], [w - o, h], [0, h]]);
    }
    case 'star4':
      return star(w, h, 4, 0.38);
    case 'star5':
      return star(w, h, 5, 0.38);
    case 'star6':
      return star(w, h, 6, 0.55);
    case 'flowChartDocument':
      return `M0 0 H${f(w)} V${f(h * 0.83)} C${f(w * 0.75)} ${f(h * 0.7)} ${f(w * 0.25)} ${f(h * 1.08)} 0 ${f(h * 0.9)} Z`;
    default:
      return `M0 0 H${f(w)} V${f(h)} H0 Z`;
  }
}

/** DrawingML custGeom path (a:path) to SVG, scaled from the path's own coordinate space. */
export function custPathToSvg(path: Element, sx: number, sy: number): string {
  const out: string[] = [];
  const pt = (el: Element | null) => {
    const x = Number(el?.getAttribute('x') ?? 0) * sx;
    const y = Number(el?.getAttribute('y') ?? 0) * sy;
    return `${f(x)} ${f(y)}`;
  };
  let cur: [number, number] = [0, 0];
  for (const c of Array.from(path.children)) {
    const pts = Array.from(c.children).filter((x) => x.localName === 'pt');
    switch (c.localName) {
      case 'moveTo':
        out.push('M' + pt(pts[0]));
        cur = [Number(pts[0]?.getAttribute('x') ?? 0) * sx, Number(pts[0]?.getAttribute('y') ?? 0) * sy];
        break;
      case 'lnTo':
        out.push('L' + pt(pts[0]));
        cur = [Number(pts[0]?.getAttribute('x') ?? 0) * sx, Number(pts[0]?.getAttribute('y') ?? 0) * sy];
        break;
      case 'cubicBezTo':
        out.push('C' + pts.map(pt).join(' '));
        if (pts[2]) cur = [Number(pts[2].getAttribute('x')) * sx, Number(pts[2].getAttribute('y')) * sy];
        break;
      case 'quadBezTo':
        out.push('Q' + pts.map(pt).join(' '));
        if (pts[1]) cur = [Number(pts[1].getAttribute('x')) * sx, Number(pts[1].getAttribute('y')) * sy];
        break;
      case 'arcTo': {
        // wR hR stAng swAng (60000ths of a degree), from the current point.
        const wR = Number(c.getAttribute('wR')) * sx, hR = Number(c.getAttribute('hR')) * sy;
        const st = (Number(c.getAttribute('stAng')) / 60000) * (Math.PI / 180);
        const sw = (Number(c.getAttribute('swAng')) / 60000) * (Math.PI / 180);
        const cx = cur[0] - wR * Math.cos(st), cy = cur[1] - hR * Math.sin(st);
        const ex = cx + wR * Math.cos(st + sw), ey = cy + hR * Math.sin(st + sw);
        out.push(`A${f(wR)} ${f(hR)} 0 ${Math.abs(sw) > Math.PI ? 1 : 0} ${sw > 0 ? 1 : 0} ${f(ex)} ${f(ey)}`);
        cur = [ex, ey];
        break;
      }
      case 'close':
        out.push('Z');
        break;
    }
  }
  return out.join(' ');
}
