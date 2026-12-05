import { getAllNets } from './router.js';

import { NET_PAL, compColor } from './colors.js';
import { partRings } from './resistor-code.js';

export const SP = 28; // Standard pitch - 28px

const hashString = (n) => {
  const str = String(n || '');
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
};

const getGoldenHue = (hash) => {
  const phi = 0.618033988749895;
  const h = (hash * phi + 0.25) % 1;
  return Math.floor(h * 360);
};

// Preview knob for choosing a wire palette: /?pal=1..3 (0 = today's colours).
const PAL = (() => { try { return +new URLSearchParams(location.search).get('pal') || 0 } catch { return 0 } })();
const POWER = /^(VCC|VDD|VIN|VBUS|VBAT|V\+|\+?\d+V\d*|\+?3V3|5V|12V|VCC_BAR)$/;
const GROUND = /^(GND|0V|VSS|AGND|DGND|GND\d*)$/;
// Each net keeps the slot it got first; a new net takes its hashed slot or the next free one.
const slotOf = new Map();
function slotFor(n, size) {
  if (slotOf.has(n)) return slotOf.get(n);
  const used = new Set(slotOf.values());
  let s = hashString(n) % size;
  for (let i = 0; i < size && used.has(s); i++) s = (s + 1) % size;
  slotOf.set(n, s);
  return s;
}
const PALETTES = {
  // 1: calmer, same hashed hues
  1: { power: '#e57373', ground: '#64b5f6', other: n => `hsl(${getGoldenHue(hashString(n))}, 55%, 64%)` },
  // 2: classic hook-up wire colours (ground grey, it would vanish as black)
  2: { power: '#e53935', ground: '#9e9e9e', list: ['#fdd835', '#43a047', '#1e88e5', '#fb8c00', '#8e24aa', '#eeeeee', '#8d6e63', '#ec407a', '#00acc1', '#c0ca33'] },
  // 3: twelve hand-picked colours that stay apart on the dark board
  3: { power: '#ff5a5f', ground: '#4ea8ff', list: ['#ffc53d', '#3ddc84', '#c38bff', '#ff8a3d', '#2fd8d8', '#ff6fb5', '#b8e04a', '#f2f2f2', '#9aa7ff', '#e0a96d', '#ff4fe0', '#ffe08a'] },
};

export function netColor(n) {
  if (!n) return '#666';
  const uname = n.toUpperCase();
  const P = PALETTES[PAL];
  if (P) {
    if (POWER.test(uname)) return P.power;
    if (GROUND.test(uname)) return P.ground;
    return P.list ? P.list[slotFor(uname, P.list.length)] : P.other(n);
  }
  if (NET_PAL[uname]) return NET_PAL[uname];

  const h = getGoldenHue(hashString(n));
  return `hsl(${h}, 95%, 60%)`; // Vibrant for wires
}

export { compColor };

// Text from the user's circuit JSON ends up in SVG markup rendered via innerHTML: escape it.
const escXml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Only plain colour literals may reach a style attribute.
const SAFE_COLOR = /^(#[0-9a-f]{3,8}|hsl\(\s*[\d.]+\s*,\s*[\d.]+%\s*,\s*[\d.]+%\s*\)|rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\))$/i;
export const SAFE_IMG = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/;

// Manually coloured parts get lifted so they pop; auto colours (hsl) are already tuned.
export function boostColor(hexOrHsl) {
  if (typeof hexOrHsl !== 'string' || !SAFE_COLOR.test(hexOrHsl)) return '#555';
  if (hexOrHsl.startsWith('hsl')) return hexOrHsl; // Already processed

  const hex = hexOrHsl;
  if (hex.length < 6) return hex;

  let r = parseInt(hex.slice(1, 3), 16);
  let g = parseInt(hex.slice(3, 5), 16);
  let b = parseInt(hex.slice(5, 7), 16);

  const lift = (v) => Math.min(255, Math.max(v * 1.8, v + 40));
  r = lift(r); g = lift(g); b = lift(b);

  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
}

// pixel centre of hole index v (col or row)
// How heavy wires and outside part tags are drawn on the board. Wires get a dark casing so they
// stand off the copper; all casings are drawn before all wires, so a branch's casing never cuts
// through the wire it joins.
const WT = { wire: 4.4, wireAct: 5.4, casing: 1.6, tag: 13, tagW: 800, rim: 1.7, rimOp: 1, lead: 2.8, leadCase: 6, dot: 3.8, subOp: 0.85 };
const cellPx = (v) => v * SP + SP / 2;
const isJumper = (w) => w.jumper && !w.failed && w.path?.length === 2;

// Jumper wire: an insulated bridge on the component side, drawn as an arc between its legs.
// `hidden` (solder-side view) draws only a faint dashed line between the legs.
function jumperSVG(x1, y1, x2, y2, color, { width = 2.4, hidden = false } = {}) {
  const legs = `<circle cx="${x1}" cy="${y1}" r="${width + 1}" fill="${color}"/><circle cx="${x2}" cy="${y2}" r="${width + 1}" fill="${color}"/>`;
  if (hidden) {
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="1.2" stroke-dasharray="3 4" opacity="0.6"/>${legs}`;
  }
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const bulge = Math.min(len * 0.35, SP * 0.9);
  const cx = (x1 + x2) / 2 - ((y2 - y1) / len) * bulge;
  const cy = (y1 + y2) / 2 + ((x2 - x1) / len) * bulge;
  const d = `M${x1},${y1} Q${cx.toFixed(1)},${cy.toFixed(1)} ${x2},${y2}`;
  return `<path d="${d}" fill="none" stroke="#e9e4d8" stroke-width="${width + 3}" stroke-linecap="round"/>`
    + `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>${legs}`;
}

// opts.solderSide: jumpers lie on the other side, so they show only as faint dashed lines.
const DIM_OPACITY = 0.5;
export function generateWiresSVG(wires, activeNets = [], opts = {}) {
  let out = '';
  let casings = '';
  let jumpers = '';
  let glows = '', inside = '', insideCase = '';
  // opts.noGlow: ids of parts inside whose body a glowing wire shows no glow
  const noGlow = opts.noGlow?.length && opts.components ? opts.components.filter(c => opts.noGlow.includes(c.id)).map(bodyRect) : null;
  wires.forEach(w => {
    const isActive = activeNets.includes(w.net);
    // opts.layer: 'active' = only the glowing nets (drawn above the part bodies), 'rest' = the others
    if ((opts.layer === 'active' && !isActive) || (opts.layer === 'rest' && isActive)) return;
    // a net is in focus (selected / hovered / of the selected part): all others recede
    const dim = activeNets.length > 0 && !isActive && !opts.keepNets?.includes(w.net);
    const op = dim ? ` opacity="${DIM_OPACITY}"` : '';
    if (isJumper(w)) {
      const [a, b] = w.path;
      jumpers += `<g${op}>` + jumperSVG(cellPx(a.col), cellPx(a.row), cellPx(b.col), cellPx(b.row), netColor(w.net), { width: isActive ? 3.4 : 2.4, hidden: !!opts.solderSide }) + '</g>';
      return;
    }
    if (w.failed) {
      const a = w.path[0], b = w.path[w.path.length - 1];
      out += `<line x1="${cellPx(a.col)}" y1="${cellPx(a.row)}" x2="${cellPx(b.col)}" y2="${cellPx(b.row)}" stroke="#ff2222" stroke-width="1" stroke-dasharray="2 5"/>`;
      return;
    }
    if (!w.path) return;
    const pts = w.path.map(pt => `${cellPx(pt.col)},${cellPx(pt.row)}`).join(' ');
    const color = netColor(w.net);
    // a glowing (selected) wire has no casing: the glow replaces the shadow
    if (!isActive) casings += `<polyline points="${pts}"${op} fill="none" stroke="#0b0c0e" stroke-opacity="0.8" stroke-width="${WT.wire + WT.casing}" stroke-linecap="round" stroke-linejoin="round"/>`;
    const line = (cls, style, width = isActive ? WT.wireAct : WT.wire) => `<polyline points="${pts}"${op} fill="none"${cls} stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${style}/>`;
    if (isActive && noGlow) {
      // outside the selected part: glowing; inside its body: exactly as when nothing is selected
      glows += line(' class="wire-active"', ` style="--wire-color: ${color}"`);
      insideCase += `<polyline points="${pts}" fill="none" stroke="#0b0c0e" stroke-opacity="0.8" stroke-width="${WT.wire + WT.casing}" stroke-linecap="round" stroke-linejoin="round"/>`;
      inside += line('', '', WT.wire);
    } else out += line(isActive ? ' class="wire-active"' : '', isActive ? ` style="--wire-color: ${color}"` : '');
  });
  if (glows) {
    const box = 'maskUnits="userSpaceOnUse" x="-1e6" y="-1e6" width="2e6" height="2e6"';
    const all = (fill) => `<rect x="-1e6" y="-1e6" width="2e6" height="2e6" fill="${fill}"/>`;
    const bodies = (fill) => noGlow.map(r => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="4" fill="${fill}"/>`).join('');
    glows = `<mask id="wire-glow-out" ${box}>${all('#fff')}${bodies('#000')}</mask><mask id="wire-glow-in" ${box}>${all('#000')}${bodies('#fff')}</mask>`
      + `<g mask="url(#wire-glow-in)">${insideCase}${inside}</g><g mask="url(#wire-glow-out)">${glows}</g>`;
  }
  // Jumpers sit on the component side, above the copper
  return casings + glows + out + jumpers;
}


export function generateRatsnestSVG(components, wires = []) {
  const nets = getAllNets(components);
  let out = '';
  for (const netObj of nets) {
    const { net, pins } = netObj;
    if (pins.length < 2) continue;

    // pins are joined only through wires: union every wire's holes, and each hole with the pins on it
    const parent = Array.from({ length: pins.length }, (_, i) => i);
    const find = (i) => {
      while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
      return i;
    };
    const union = (i, j) => { i = find(i); j = find(j); if (i !== j) parent[i] = j; };
    const pinsAt = new Map();
    pins.forEach((p, i) => {
      const key = `${p.col},${p.row}`;
      if (!pinsAt.has(key)) pinsAt.set(key, []);
      pinsAt.get(key).push(i);
    });
    const holes = new Map(); // "col,row" -> node id after the pins
    const hole = (key) => {
      let id = holes.get(key);
      if (id === undefined) {
        id = parent.length;
        parent.push(id);
        holes.set(key, id);
        pinsAt.get(key)?.forEach(pi => union(pi, id));
      }
      return id;
    };
    for (const w of wires) {
      if (w.net !== net || w.failed || !w.path?.length) continue;
      const first = hole(`${w.path[0].col},${w.path[0].row}`);
      for (const pt of w.path) union(first, hole(`${pt.col},${pt.row}`));
    }

    const finalGroupsMap = new Map();
    pins.forEach((p, i) => {
      const root = find(i);
      if (!finalGroupsMap.has(root)) finalGroupsMap.set(root, []);
      finalGroupsMap.get(root).push(i);
    });
    const finalGroups = Array.from(finalGroupsMap.values());

    if (finalGroups.length <= 1) continue;

    // MST between groups
    const connectedGroups = new Set([0]);
    while (connectedGroups.size < finalGroups.length) {
      let bD = Infinity, bJ = -1, pI = -1, pJ = -1;
      connectedGroups.forEach(gi => {
        finalGroups.forEach((groupJ, gj) => {
          if (connectedGroups.has(gj)) return;
          finalGroups[gi].forEach(pi => {
            groupJ.forEach(pj => {
              const d = Math.abs(pins[pi].col - pins[pj].col) + Math.abs(pins[pi].row - pins[pj].row);
              if (d < bD) { bD = d; bJ = gj; pI = pi; pJ = pj; }
            });
          });
        });
      });

      if (bJ === -1) break;
      out += `<line x1="${cellPx(pins[pI].col)}" y1="${cellPx(pins[pI].row)}" x2="${cellPx(pins[pJ].col)}" y2="${cellPx(pins[pJ].row)}" stroke="${netColor(net)}" opacity="0.35" stroke-width="1.5" stroke-dasharray="4 4"/>`;
      connectedGroups.add(bJ);
    }
  }
  return out;
}

// Which of the four 90° turns (as done by rotateComp90InPlace) takes a picture's footprint
// (offs: pin offsets in pin order, fw x fh) to the part's current pins; -1 when the footprint was
// changed since the picture was taken.
export function photoTurn(c, photo) {
  if (!photo?.offs || photo.offs.length !== c.pins.length) return -1;
  const hasSwap = c.swap === true || (Array.isArray(c.swap) && c.swap.length > 0);
  const pinKeys = hasSwap ? new Set(c.pins.map(p => `${p.dCol},${p.dRow}`)) : null;
  let w = photo.fw, h = photo.fh, offs = photo.offs.map(o => [o[0], o[1]]);
  for (let k = 0; k < 4; k++) {
    if (w === c.w && h === c.h) {
      const match = hasSwap
        ? offs.every(o => pinKeys.has(`${o[0]},${o[1]}`))
        : offs.every((o, i) => o[0] === c.pins[i].dCol && o[1] === c.pins[i].dRow);
      if (match) return k;
    }
    offs = offs.map(([dc, dr]) => [h - 1 - dr, dc]);
    [w, h] = [h, w];
  }
  return -1;
}

// <image> of a part's photo in its current orientation (empty string if it doesn't fit any more)
export function photoSVG(c, photo) {
  const k = photoTurn(c, photo);
  if (k < 0 || !SAFE_IMG.test(photo.src || '')) return '';
  return `<g transform="translate(${c.ox * SP},${c.oy * SP}) matrix(${turnMatrix(k, photo.fw * SP, photo.fh * SP)})" style="pointer-events:none">` +
    `<image href="${photo.src}" x="${photo.x * SP}" y="${photo.y * SP}" width="${photo.w * SP}" height="${photo.h * SP}" preserveAspectRatio="none"/></g>`;
}

// SVG matrix turning a W0 x H0 frame k times by 90°: (x, y) -> (H0 - y, x) per turn, the same
// as rotateComp90InPlace does to pin offsets
export function turnMatrix(k, W0, H0) {
  return ['1,0,0,1,0,0', `0,1,-1,0,${H0},0`, `-1,0,0,-1,${W0},${H0}`, `0,-1,1,0,0,${W0}`][((k % 4) + 4) % 4];
}

// one turn of a rectangle { x, y, w, h } inside a W x H frame (the frame becomes H x W)
export function turnRect(r, W, H) {
  return { x: H - r.y - r.h, y: r.x, w: r.h, h: r.w };
}

// ---------------------------------------------------------------------------
// Part labels
//
// The board shows what a part is ("ESP8266", "IRLB8721", "100 Ω"), not only its id. Inside the
// body when the text fits clear of the pins (largest size first, title + id, then title alone);
// otherwise as a small tag outside, on a leader line, at the spot around the part that covers
// the fewest other parts and tags. Text widths are estimated (render-utils stays DOM-free).
const charW = (ch) => {
  if (ch === ' ') return 0.28;
  if (/[ijl.,:;'|!·]/.test(ch)) return 0.3;
  if (/[MWOCGDQmw]/i.test(ch) || ch.charCodeAt(0) > 127) return 0.75;
  if (/[A-Z0-9]/.test(ch)) return 0.62;
  return 0.53;
};
export const textWidth = (s, fs) => [...String(s)].reduce((a, ch) => a + charW(ch), 0) * fs;

export function partTitle(c) {
  const rawV = String(c.value || '').trim();
  const v = rawV === '?' ? '' : rawV;
  const n = String(c.name || '').trim();
  const name = n === '?' ? '' : n;
  if (v && /resist/i.test(n) && /^\d+(\.\d+)?[kKM]?$/.test(v)) return `${v} Ω`;
  // a package ("DIP-8", "TO-220", "3-pin") says less than the name ("NE555")
  if (name && /^(DIP|SOIC|SIP|TO|SOT|HC49|DO|PDIP)-?\d|^\d+-pin$/i.test(v)) return name;
  if (/^LED$/i.test(name) && v && !/LED/i.test(v)) return `LED ${v}`;
  return v || name;
}

const bodyRect = (c) => ({ x: c.ox * SP + SP * .08, y: c.oy * SP + SP * .08, w: c.w * SP - SP * .16, h: c.h * SP - SP * .16 });
const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

export function segmentIntersectsRect(x1, y1, x2, y2, rx, ry, rw, rh) {
  const pad = 0.5;
  const xmin = rx + pad, xmax = rx + rw - pad;
  const ymin = ry + pad, ymax = ry + rh - pad;
  if (xmax <= xmin || ymax <= ymin) return false;

  if (x1 >= xmin && x1 <= xmax && y1 >= ymin && y1 <= ymax) return true;
  if (x2 >= xmin && x2 <= xmax && y2 >= ymin && y2 <= ymax) return true;

  const dx = x2 - x1;
  const dy = y2 - y1;

  let t0 = 0;
  let t1 = 1;

  const p = [-dx, dx, -dy, dy];
  const q = [x1 - xmin, xmax - x1, y1 - ymin, ymax - y1];

  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return t0 <= t1;
}

// Text sizes (px at SP = 28). The board can be zoomed, the export is looked at whole (and printed
// with one hole = 2.54 mm), so it gets a floor well above the board's smallest sizes.
export const BOARD_TEXT = { inMin: 8, sub: 6.5, tag: WT.tag, pin: 6, pinLong: 6, pinCoord: 6.5 };
export const EXPORT_TEXT = { inMin: 9, sub: 7.5, tag: WT.tag, pin: 7.5, pinLong: 6.5, pinCoord: 8 };

// title: partTitle(c); sub: the id when it says something the title doesn't, else null
function insideLabel(c, title, sub, T) {
  const b = bodyRect(c), pr = SP * .22 + 3;
  const pins = c.pins.map(p => [cellPx(p.col), cellPx(p.row)]);
  const band = ringBand(c);
  if (band) {
    // A resistor with colour rings: text on the rings hides both (the export's big "330 Ω"
    // across the bands). The value goes small just above a lying body; a standing one gets a tag.
    if (!band.flat || !title) return null;
    const fs = T.inMin, w = textWidth(title, fs) + 2.5, h = fs + 2.5, cx = band.cx, y0 = band.top - h - .5;
    const clearOfPins = pins.every(([px, py]) => {
      const dx = Math.max(cx - w / 2 - px, 0, px - cx - w / 2), dy = Math.max(y0 - py, 0, py - y0 - h);
      return dx * dx + dy * dy > pr * pr;
    });
    return clearOfPins && w <= band.len + 8 ? { mode: 'in', cx, y0, fs, sfs: T.sub, main: title, sub: null, w, h } : null;
  }
  const clear = (x0, y0, x1, y1) => x0 >= b.x + 3 && x1 <= b.x + b.w - 3 && y0 >= b.y + 2 && y1 <= b.y + b.h - 2
    && pins.every(([px, py]) => { const dx = Math.max(x0 - px, 0, px - x1), dy = Math.max(y0 - py, 0, py - y1); return dx * dx + dy * dy > pr * pr; });
  const cx = b.x + b.w / 2;
  const ys = [0, -.5, .5, -1, 1, -1.5, 1.5, -2, 2].map(k => b.y + b.h / 2 + k * SP);
  const tries = title ? (sub ? [[title, sub], [title, null]] : [[title, null]]) : [[c.id, null]];
  for (const [main, sub] of tries) {
    for (let fs = 14; fs >= T.inMin; fs--) {
      const sfs = Math.max(T.sub, fs * .72);
      const w = Math.max(textWidth(main, fs), sub ? textWidth(sub, sfs) : 0) + 2.5;
      const h = fs + (sub ? sfs * 1.15 : 0) + 2.5;
      for (const cy of ys) {
        if (clear(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)) return { mode: 'in', cx, y0: cy - h / 2, fs, sfs, main, sub, w, h };
      }
    }
  }
  return null;
}

// { [id]: label } for every part; pass the components as the board draws them (solder side: the
// mirrored ones). opts.bounds = { x, y, w, h } keeps tags inside an export's frame; opts.avoid =
// [{ x, y, w, h }] areas tags stay off (the hole-coordinate strips drawn on top of them);
// opts.text = BOARD_TEXT | EXPORT_TEXT.
// Do segments a-b and c-d cross (touching ends don't count)?
function segmentsCross(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

// Part labels: inside the part when the title fits between its pins, else a tag OUTSIDE the
// whole board (parts and wires), on a leader line to its part, so no tag ever lies on a part, a
// pin or a wire. Tags only change the drawing: placement and routing never see them.
// opts: text (font sizes), wires (their holes widen the board), avoid (rects to keep clear, e.g.
// the hole-coordinate strips), bounds (tags must stay inside), prevIndices (remembered spots).
export function layoutPartLabels(components, opts = {}) {
  const res = {};
  const rects = components.map(c => bodyRect(c));
  const tags = [], leaders = [];
  const prevIndices = opts.prevIndices;
  const T = opts.text || BOARD_TEXT;
  const HYSTERESIS_MARGIN = 2.0;
  const avoid = opts.avoid || [], B = opts.bounds;

  const fits = components.map(c => {
    const title = partTitle(c);
    const sub = title && title.toLowerCase() !== String(c.id).toLowerCase() ? c.id : null;
    return insideLabel(c, title, sub, T);
  });

  // the board: every part body and every wire hole
  let fx0 = Infinity, fy0 = Infinity, fx1 = -Infinity, fy1 = -Infinity;
  for (const r of rects) { fx0 = Math.min(fx0, r.x); fy0 = Math.min(fy0, r.y); fx1 = Math.max(fx1, r.x + r.w); fy1 = Math.max(fy1, r.y + r.h); }
  for (const w of opts.wires || []) for (const pt of w.path || []) {
    fx0 = Math.min(fx0, pt.col * SP); fy0 = Math.min(fy0, pt.row * SP);
    fx1 = Math.max(fx1, (pt.col + 1) * SP); fy1 = Math.max(fy1, (pt.row + 1) * SP);
  }

  // parts nearest the board edge pick first: they get the spots right next to them
  const order = components.map((c, i) => i).filter(i => !fits[i]);
  const edgeDist = i => { const b = rects[i]; return Math.min(b.x - fx0, b.y - fy0, fx1 - b.x - b.w, fy1 - b.y - b.h); };
  order.sort((a, b) => edgeDist(a) - edgeDist(b));
  for (let i = 0; i < components.length; i++) if (fits[i]) res[components[i].id] = fits[i];

  const gap = SP * 0.3;
  for (const cIdx of order) {
    const c = components[cIdx];
    const title = partTitle(c);
    const sub = title && title.toLowerCase() !== String(c.id).toLowerCase() ? c.id : null;
    const fs = T.tag, text = title || c.id;
    const w = (sub ? textWidth(`${c.id} `, fs) : 0) + textWidth(text, fs) + 8, h = fs + 7;
    const b = rects[cIdx], cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    // spots just outside each side of the board, opposite the part, sliding along the side and
    // stacking outward when taken
    const cands = [];
    const rowStep = h + 4;
    for (let k = 0; k < 3; k++) {
      for (const j of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
        const sx = j * (w / 2 + 4), sy = j * rowStep;
        cands.push([cx - w / 2 + sx, fy0 - gap - h - k * rowStep, k]);
        cands.push([cx - w / 2 + sx, fy1 + gap + k * rowStep, k]);
        cands.push([fx0 - gap - w - k * (w + 6), cy - h / 2 + sy, k]);
        cands.push([fx1 + gap + k * (w + 6), cy - h / 2 + sy, k]);
      }
    }

    let best = null, prevCandBest = null;
    const rememberedIdx = prevIndices ? (prevIndices instanceof Map ? prevIndices.get(c.id) : prevIndices[c.id]) : undefined;

    cands.forEach(([x, y, k], i) => {
      const r = { x, y, w, h };
      const tx = r.x + r.w / 2, ty = r.y + r.h / 2;
      // leader: from a point ON the part's frame, on the side facing the tag (straight out when
      // the tag is in line), kept off the round corners
      const above = ty < b.y, below = ty > b.y + b.h;
      const ax = above || below ? Math.min(Math.max(tx, b.x + 5), b.x + b.w - 5) : (tx < cx ? b.x : b.x + b.w);
      const ay = above ? b.y : below ? b.y + b.h : Math.min(Math.max(ty, b.y + 5), b.y + b.h - 5);
      const lx = Math.min(Math.max(ax, r.x), r.x + r.w), ly = Math.min(Math.max(ay, r.y), r.y + r.h);

      let score = Math.hypot(lx - ax, ly - ay) + k * 20 + i * 0.001;
      for (let oi = 0; oi < rects.length; oi++) {
        score += 50 * overlap(r, rects[oi]);
        // a leader across another part: allowed (inner parts have no other way), but costs a detour
        if (oi !== cIdx && segmentIntersectsRect(ax, ay, lx, ly, rects[oi].x, rects[oi].y, rects[oi].w, rects[oi].h)) score += 120;
      }
      for (const t of tags) score += 50 * overlap(r, t);
      for (const L of leaders) {
        if (segmentsCross({ x: ax, y: ay }, { x: lx, y: ly }, L.a, L.b)) score += 120;
        if (segmentIntersectsRect(L.a.x, L.a.y, L.b.x, L.b.y, r.x, r.y, r.w, r.h)) score += 120;
      }
      for (const t of tags) if (segmentIntersectsRect(ax, ay, lx, ly, t.x, t.y, t.w, t.h)) score += 120;
      for (const a of avoid) score += 20 * overlap(r, a);
      if (B && (x < B.x || y < B.y || x + w > B.x + B.w || y + h > B.y + B.h)) score += 1e6;

      const candData = { r, score, ax, ay, lx, ly, idx: i };
      if (!best || score < best.score) best = candData;
      if (rememberedIdx === i) prevCandBest = candData;
    });

    const chosen = (prevCandBest && prevCandBest.score <= best.score + HYSTERESIS_MARGIN) ? prevCandBest : best;
    if (prevIndices) {
      if (prevIndices instanceof Map) prevIndices.set(c.id, chosen.idx);
      else prevIndices[c.id] = chosen.idx;
    }
    tags.push(chosen.r);
    leaders.push({ a: { x: chosen.ax, y: chosen.ay }, b: { x: chosen.lx, y: chosen.ly } });
    res[c.id] = { mode: 'out', ...chosen.r, fs, ax: chosen.ax, ay: chosen.ay, lx: chosen.lx, ly: chosen.ly, main: text, sub, candIdx: chosen.idx };
  }
  return res;
}

const LABEL_TEXT = `font-family="'Outfit', sans-serif" text-anchor="middle" paint-order="stroke" stroke="#0b0c0e" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none;user-select:none"`;

export function partLabelSVG(L, color) {
  if (!L) return '';
  if (L.mode === 'in') {
    let s = `<text x="${L.cx}" y="${L.y0 + L.fs * .82}" fill="#fff" font-size="${L.fs}" font-weight="800" stroke-width="2.5" ${LABEL_TEXT}>${escXml(L.main)}</text>`;
    if (L.sub) s += `<text x="${L.cx}" y="${L.y0 + L.fs + L.sfs * .95}" fill="rgba(255,255,255,${WT.subOp})" font-size="${L.sfs}" font-weight="700" stroke-width="2.2" ${LABEL_TEXT}>${escXml(L.sub)}</text>`;
    return s;
  }
  const sub = L.sub ? `<tspan fill="${color}">${escXml(L.sub)}</tspan> ` : '';
  return `<g style="pointer-events:none">`
    // a dark casing under the leader keeps it visible over a wire of the same colour
    + `<line x1="${L.ax}" y1="${L.ay}" x2="${L.lx}" y2="${L.ly}" stroke="#0b0c0e" stroke-width="${WT.leadCase}" stroke-linecap="round" stroke-opacity="0.85"/>`
    + `<line x1="${L.ax}" y1="${L.ay}" x2="${L.lx}" y2="${L.ly}" stroke="${color}" stroke-width="${WT.lead}" stroke-linecap="round"/>`
    + `<circle cx="${L.ax}" cy="${L.ay}" r="${WT.dot}" fill="${color}" stroke="#0b0c0e" stroke-width="1.2"/>`
    + `<rect x="${L.x}" y="${L.y}" width="${L.w}" height="${L.h}" rx="3" fill="#0b0c0e" fill-opacity="0.85" stroke="${color}" stroke-opacity="${WT.rimOp}" stroke-width="${WT.rim}"/>`
    + `<text x="${L.x + L.w / 2}" y="${L.y + L.h / 2}" dy=".35em" fill="#fff" font-size="${L.fs}" font-weight="${WT.tagW}" stroke-width="0" ${LABEL_TEXT}>${sub}${escXml(L.main)}</text>`
    + `</g>`;
}

// The outside tags of all parts, for a layer drawn above every part (renderCompSVG with tagsApart)
export function partTagsSVG(components, labels, opts = {}) {
  return components.map(c => {
    const L = labels[c.id];
    return L?.mode === 'out' ? partLabelSVG(L, opts.mono ? '#8a8a8a' : boostColor(compColor(c))) : '';
  }).join('');
}

// Path of the 'faces out' arrow for side e (0 top, 1 right, 2 bottom, 3 left) of the box
// x, y, w, h: a short shaft with a head, just outside the middle of that side, pointing away.
export function edgeArrowPath(x, y, w, h, e, size = SP) {
  const [nx, ny] = [[0, -1], [1, 0], [0, 1], [-1, 0]][e];
  const mx = x + w / 2 + nx * w / 2, my = y + h / 2 + ny * h / 2;
  const s0 = size * 0.12, L = size * 0.5, hd = size * 0.18;
  const sx = mx + nx * s0, sy = my + ny * s0, tx = mx + nx * (s0 + L), ty = my + ny * (s0 + L);
  const bx = tx - nx * hd, by = ty - ny * hd, px = -ny * hd, py = nx * hd;
  return `M${sx} ${sy}L${tx} ${ty}M${bx + px} ${by + py}L${tx} ${ty}L${bx - px} ${by - py}`;
}

// Where a resistor's colour-ring body is drawn (null: no rings): pins in one row or column at
// least 2 holes apart. flat = lying in a row; top = the body's upper edge in px.
function ringBand(c) {
  if (!partRings(c)) return null;
  const [a, b] = c.pins;
  if (a.col !== b.col && a.row !== b.row) return null;
  const dist = Math.abs(b.col - a.col) + Math.abs(b.row - a.row);
  if (dist < 2) return null;
  const L = dist * SP - 2 * (SP * .22 + 2.5), T = SP * .42;
  const cx = (a.col + b.col + 1) * SP / 2, cy = (a.row + b.row + 1) * SP / 2;
  return { a, b, L, T, cx, cy, len: L, flat: a.row === b.row, top: cy - T / 2 };
}

// Resistor body between the two pins with its colour rings (the last one, the tolerance, at the
// second pin's end, set off by a gap).
function resistorBodySVG(c, rings) {
  const band = ringBand(c);
  if (!band) return '';
  const { a, b, L, T, cx, cy } = band;
  const ang = Math.atan2(b.row - a.row, b.col - a.col) * 180 / Math.PI;
  const five = rings.length === 5;
  const u0 = -L / 2 + T * .6, u1 = L / 2 - T * .6;
  const bw = Math.min(L * .09, 4), step = bw * 1.7;
  const at = (k) => (k === rings.length - 1 ? u1 - bw / 2 : u0 + bw / 2 + k * step);
  // the rings solid, the body half see-through, so wires under the part (solder side) stay visible
  const tint = five ? '#8db8e3' : '#dcbf8f';
  let g = `<g transform="translate(${cx} ${cy}) rotate(${ang})" style="pointer-events:none">`
    + `<rect x="${-L / 2}" y="${-T / 2}" width="${L}" height="${T}" rx="${T / 2}" fill="${tint}" fill-opacity="0.5" stroke="${tint}" stroke-opacity="0.9" stroke-width="1"/>`;
  // a light glow around each ring so it reads on any background
  rings.forEach((_, k) => {
    g += `<rect x="${(at(k) - bw / 2 - 1.4).toFixed(2)}" y="${(-T / 2 + 0.5).toFixed(2)}" width="${(bw + 2.8).toFixed(2)}" height="${(T - 1).toFixed(2)}" rx="1.5" fill="#fff" fill-opacity="0.55"/>`;
  });
  rings.forEach(([, hex], k) => {
    g += `<rect x="${(at(k) - bw / 2).toFixed(2)}" y="${(-T / 2 + 0.5).toFixed(2)}" width="${bw.toFixed(2)}" height="${(T - 1).toFixed(2)}" rx="0.8" fill="${hex}" stroke="#0b0c0e" stroke-width="0.5" stroke-opacity="0.7"/>`;
  });
  return g + '</g>';
}

// opts.photoOpacity: how strongly the part's photo shows (board 0.3: wires under it stay visible);
// opts.mirrorPhoto: the solder-side view (the part's box is mirrored, the photo with it);
// opts.text: BOARD_TEXT (default) or EXPORT_TEXT;
// opts.mark === false: no stand-in marking (the export/print)
export const STANDIN_COLOR = '#d29922'; // = --org
const PIN_TEXT = `fill="#fff" font-family="'Outfit', sans-serif" font-weight="900"`;
const PIN_TEXT_END = `text-anchor="middle" paint-order="stroke" stroke="#000" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none;user-select:none"`;
// One pin: the coloured pad with its label inside (always the same size)
function pinSVG(c, p, idx, activePin, mono, T, activeNets, keepNets = null) {
  const px = cellPx(p.col), py = cellPx(p.row);
  const isActive = activePin && activePin.compId === c.id && activePin.pinIdx === idx;
  const pinColor = mono ? '#ffffff' : netColor(p.net);
  let pad = '';
  // Active pin: soft outer halo ring behind the pad (glow only, no size change)
  if (isActive) pad += `<circle cx="${px}" cy="${py}" r="${SP * .38}" fill="${pinColor}" opacity="0.15" style="pointer-events:none"/>`;
  const pinDim = activeNets?.length && !activeNets.includes(p.net) && !keepNets?.includes(p.net);
  pad += `<circle cx="${px}" cy="${py}" r="${SP * .22}" fill="${pinColor}"${pinDim ? ` opacity="${DIM_OPACITY}"` : ''}${mono ? ' stroke="#000" stroke-width="0.9"' : ''} class="${isActive ? 'active-pin' : ''}" style="${isActive ? `--active-color: ${pinColor}` : ''}"/>`;
  const label = `<text x="${px}" y="${py}" dy=".35em"${pinDim ? ` opacity="${DIM_OPACITY}"` : ''} ${PIN_TEXT} font-size="${String(p.lbl ?? '').length > 3 ? T.pinLong : T.pin}" ${PIN_TEXT_END}>${escXml(p.lbl)}</text>`;
  return { pad, label };
}

// The pins of the glowing nets again, above their wires (which lie above the part bodies), so the
// wires shine at full strength without hiding the pins they end on.
export function activeNetPinsSVG(components, activeNets, activePin = null) {
  if (!activeNets?.length) return '';
  let pads = '', labels = '';
  for (const c of components) c.pins.forEach((p, idx) => {
    if (!activeNets.includes(p.net)) return;
    const r = pinSVG(c, p, idx, activePin, false, BOARD_TEXT, activeNets);
    pads += r.pad; labels += r.label;
  });
  return `<g style="pointer-events:none">${pads}${labels}</g>`;
}

export function renderCompSVG(c, isSelected = false, activePin = null, photo = null, label = null, opts = {}) {
  const T = opts.text || BOARD_TEXT;
  const { x: bx, y: by, w: bw, h: bh } = bodyRect(c);
  const mono = !!opts.mono; // black & white print: no colours, nets told apart by line style
  const mainColor = mono ? '#8a8a8a' : boostColor(compColor(c));

  // Use deterministic hash for "random" animation timing
  const hash = (hashString(c.id) % 1000) / 1000;
  const animDelay = -(hash * 5).toFixed(2) + 's';
  const animDur = (2.5 + hash * 2).toFixed(2) + 's';

  const isGhost = activePin?.ghost || isSelected === 'ghost';
  const ghostOp = 0.4;

  let out = `<g class="pcb-comp ${isSelected === true ? 'component-selected' : ''}" data-id="${escXml(c.id)}" style="--comp-color: ${mainColor}; --anim-delay: ${animDelay}; --anim-dur: ${animDur}; opacity: ${isGhost ? ghostOp : 1}">`;

  // 1. Draw Component Base (balanced shine-through, solid rim)
  const sw = isSelected === true ? 3.1 : 1.9; // selected: thicker rim in the part's colour, glowing (index.css)
  const rimOp = isSelected ? 1.0 : 0.8;
  const tintOp = isSelected ? 0.2 : 0.08;

  const half = sw / 2;
  // Body: Inset by half the stroke width so it doesn't overlap the inner stroke half
  // only a faint shade: the wires under the part (solder side) must stay clearly visible
  out += `<rect x="${bx + half}" y="${by + half}" width="${bw - sw}" height="${bh - sw}" rx="3" fill="#080808" fill-opacity="0.2"/>`;
  // a photo of the real part, between the body and the rim/pins; faint for the same reason
  const pic = photo ? photoSVG(c, photo) : '';
  if (pic) out += `<g opacity="${opts.photoOpacity ?? 0.3}"${opts.mirrorPhoto ? ` transform="translate(${(2 * c.ox + c.w) * SP} 0) scale(-1 1)"` : ''}>${pic}</g>`;
  // Rim: Drawn with fill="none" to ensure uniform wire visibility through the stroke
  out += `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="4" fill="none" class="pcb-comp-rim" stroke="${mainColor}" stroke-width="${sw}" stroke-opacity="${rimOp}"/>`;
  // subtle tint overlay (entire area)
  if (!pic && !mono) out += `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="4" fill="${mainColor}" opacity="${tintOp}" style="pointer-events:none"/>`;
  // a resistor shows its colour code: the body between its two pins with the rings on it
  const rings = pic || mono ? null : partRings(c);
  if (rings) out += resistorBodySVG(c, rings);

  // the side that faces out: a small arrow just outside the middle of that edge
  if (c.edge >= 0) out += `<path d="${edgeArrowPath(bx, by, bw, bh, c.edge)}" fill="none" stroke="${mainColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none"/>`;

  // a stand-in part (not in any library): dashed amber outline and a "?" badge on the corner
  let labelsOut = '';
  if (c.placeholder && opts.mark !== false) {
    labelsOut += `<rect x="${bx - 3}" y="${by - 3}" width="${bw + 6}" height="${bh + 6}" rx="6" fill="none" class="pcb-standin" stroke="${STANDIN_COLOR}" stroke-width="1.8" stroke-dasharray="5 3" style="pointer-events:none"/>`
      + `<circle cx="${bx + bw}" cy="${by}" r="8" fill="${STANDIN_COLOR}" stroke="#000" stroke-width="1" style="pointer-events:none"/>`
      + `<text x="${bx + bw}" y="${by}" dy=".35em" text-anchor="middle" fill="#000" font-family="'Outfit', sans-serif" font-weight="900" font-size="11" style="pointer-events:none;user-select:none">?</text>`;
  }
  // 2. Draw Pins (opts.padsApart: in their own layer, above the wires that run over the bodies)
  let padsOut = '';
  c.pins.forEach((p, idx) => {
    const r = pinSVG(c, p, idx, activePin, mono, T, opts.activeNets, opts.keepNets);
    if (opts.padsApart) padsOut += r.pad; else out += r.pad;
    labelsOut += r.label;
  });

  // 3. Part label: what the part is (value, else name) large, its id small; outside on a
  // leader line when it doesn't fit between the pins (see layoutPartLabels).
  const L = label || layoutPartLabels([c], { text: T })[c.id];
  // outside tags can go to their own layer above every part (opts.tagsApart, see partTagsSVG)
  if (!(opts.tagsApart && L?.mode === 'out')) labelsOut += partLabelSVG(L, mainColor);

  out += `</g>`;

  // Return either as a combined string (default old behavior) or an object if requested
  if (isSelected === 'split' || opts.split) {
    return { base: `<g>${out}</g>`, pads: padsOut ? `<g style="opacity: ${isGhost ? ghostOp : 1}">${padsOut}</g>` : '', labels: `<g>${labelsOut}</g>` };
  }

  return `<g>${out}${labelsOut}</g>`;
}

// ---------------------------------------------------------------------------
// Hole coordinates ("show it the way it looks on MY perfboard")
//
// The engine works in unbounded treadmill coordinates, so absolute grid numbers mean nothing
// to a user. Everything here is relative to a *board frame*: either the layout footprint
// ("auto") or a physical board of cols x rows holes with the layout at its top-left corner,
// inset by `margin` holes. Labels follow the user's printed board: letters or numbers per
// axis, counting from 0 or 1, from any corner.
// ---------------------------------------------------------------------------

export const DEFAULT_BOARD_VIEW = {
  showCoords: false, // master toggle: axis labels along the board/footprint edges
  pinCoords: false,  // additionally label every pin ("C7")
  boardCols: null,   // null = auto (layout footprint)
  boardRows: null,
  margin: 0,         // kept for old saved settings; the board size is the whole board now
  colStyle: 'num',   // 'num' | 'alpha'
  rowStyle: 'alpha',
  start: 1,          // numbers count from 1 or 0 (letters always start at A)
  origin: 'tl',      // corner of label 1/A: 'tl' | 'tr' | 'bl' | 'br'
  // Many boards are printed on both sides, and the solder side's print need not name a hole the
  // way the top does: an axis may count from the other end there (e.g. numbers the same, letters
  // reversed). These apply to the solder-side view only.
  solderFlipCols: false,
  solderFlipRows: false,
};

export function normalizeBoardView(v) {
  const o = { ...DEFAULT_BOARD_VIEW, ...(v && typeof v === 'object' ? v : {}) };
  const dim = (x) => {
    if (x === null || x === '' || x === undefined) return null;
    const n = Math.floor(Number(x));
    return Number.isFinite(n) && n >= 1 ? Math.min(n, 500) : null;
  };
  const m = Math.floor(Number(o.margin));
  return {
    showCoords: !!o.showCoords,
    pinCoords: !!o.pinCoords,
    boardCols: dim(o.boardCols),
    boardRows: dim(o.boardRows),
    margin: Number.isFinite(m) ? Math.min(Math.max(m, 0), 50) : 1,
    colStyle: o.colStyle === 'alpha' ? 'alpha' : 'num',
    rowStyle: o.rowStyle === 'num' ? 'num' : 'alpha',
    start: Number(o.start) === 0 ? 0 : 1,
    origin: ['tl', 'tr', 'bl', 'br'].includes(o.origin) ? o.origin : 'tl',
    solderFlipCols: !!o.solderFlipCols,
    solderFlipRows: !!o.solderFlipRows,
  };
}

/** Layout footprint in grid cells, max exclusive. */
export function layoutBounds(components = [], wires = []) {
  let minC = Infinity, maxC = -Infinity, minR = Infinity, maxR = -Infinity;
  components.forEach(c => {
    if (!isFinite(c.ox) || !isFinite(c.oy)) return;
    minC = Math.min(minC, c.ox); maxC = Math.max(maxC, c.ox + c.w);
    minR = Math.min(minR, c.oy); maxR = Math.max(maxR, c.oy + c.h);
  });
  wires.forEach(w => {
    if (w.failed) return;
    w.path?.forEach(pt => {
      minC = Math.min(minC, pt.col); maxC = Math.max(maxC, pt.col + 1);
      minR = Math.min(minR, pt.row); maxR = Math.max(maxR, pt.row + 1);
    });
  });
  if (!isFinite(minC) || !isFinite(minR)) return null;
  return { minC, minR, maxC, maxR };
}

/**
 * Where the physical board sits in engine coordinates. A set axis is anchored `margin` holes
 * before the layout's first column/row; an auto axis is exactly the footprint.
 */
export function computeBoardFrame(components, wires, view) {
  const b = layoutBounds(components, wires);
  if (!b) return null;
  const v = normalizeBoardView(view);
  const fw = b.maxC - b.minC, fh = b.maxR - b.minR;
  const sizedC = !!v.boardCols, sizedR = !!v.boardRows;
  const need = { cols: fw, rows: fh };
  const cols = sizedC ? v.boardCols : fw;
  const rows = sizedR ? v.boardRows : fh;
  // a set board is drawn with the layout in its middle (left/top aligned if it doesn't fit)
  return {
    c0: b.minC - Math.max(0, Math.floor((cols - fw) / 2)),
    r0: b.minR - Math.max(0, Math.floor((rows - fh) / 2)),
    cols, rows,
    sized: sizedC || sizedR,
    sizedC, sizedR,
    layout: b,
    footprint: { cols: fw, rows: fh },
    need,
    fits: cols >= need.cols && rows >= need.rows,
  };
}

function lettersFor(i) {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/**
 * Index along each axis counted from the origin corner (0-based), or null off the board.
 * side 'bottom': the solder side's own print (an axis may count the other way there).
 */
function axisIndex(frame, view, col, row, side = 'top') {
  let i = col - frame.c0, j = row - frame.r0;
  if ((view.origin[1] === 'r') !== (side === 'bottom' && !!view.solderFlipCols)) i = frame.cols - 1 - i;
  if ((view.origin[0] === 'b') !== (side === 'bottom' && !!view.solderFlipRows)) j = frame.rows - 1 - j;
  return {
    i: i >= 0 && i < frame.cols ? i : null,
    j: j >= 0 && j < frame.rows ? j : null,
  };
}

function fmtAxis(idx, style, start) {
  if (idx === null) return null;
  return style === 'alpha' ? lettersFor(idx) : String(idx + start);
}

/** Label of one hole relative to the board frame, e.g. "C7"; null when off the board. */
export function holeLabel(frame, view, col, row, side = 'top') {
  return holeLabelOf(frame, normalizeBoardView(view), col, row, side);
}

function holeLabelOf(frame, v, col, row, side) {
  const { i, j } = axisIndex(frame, v, col, row, side);
  const c = fmtAxis(i, v.colStyle, v.start), r = fmtAxis(j, v.rowStyle, v.start);
  if (c === null || r === null) return null;
  if (v.colStyle !== v.rowStyle) return v.colStyle === 'alpha' ? c + r : r + c; // letters first
  return `${c},${r}`;
}

const COORD_GAP = 4; // px between the board edge and the label strip

function coordFont(scale) { return 10 * scale; }

function maxLabelChars(n, style, start) {
  return style === 'alpha' ? lettersFor(Math.max(n - 1, 0)).length : String(Math.max(n - 1 + start, start)).length;
}

// estimated width (px) of the widest of an axis's n labels
const axisLabelWidth = (n, style, start, font) => maxLabelChars(n, style, start) * font * (style === 'alpha' ? 0.75 : 0.62);

/**
 * Which display edges carry the axis labels: the two edges meeting at the origin corner.
 * The solder-side view is mirrored left/right, so the row labels move to the other side.
 */
function labelEdges(view, side) {
  let h = view.origin[1] === 'r' ? 'right' : 'left';
  if (side === 'bottom') h = h === 'left' ? 'right' : 'left';
  return { colEdge: view.origin[0] === 'b' ? 'bottom' : 'top', rowEdge: h };
}

const OPPOSITE = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

/**
 * Extra room (px) the axis labels need outside the board frame, per display edge.
 * `all`: labels on all four edges (the export), not only the two at the origin corner.
 */
export function coordGutters(frame, view, side = 'top', scale = 1, all = false) {
  const g = { top: 0, right: 0, bottom: 0, left: 0 };
  const v = normalizeBoardView(view);
  if (!frame || !v.showCoords) return g;
  const font = coordFont(scale);
  const { colEdge, rowEdge } = labelEdges(v, side);
  g[colEdge] = COORD_GAP + font + 8;
  g[rowEdge] = COORD_GAP + Math.max(font + 8, axisLabelWidth(frame.rows, v.rowStyle, v.start, font) + 10);
  if (all) { g[OPPOSITE[colEdge]] = g[colEdge]; g[OPPOSITE[rowEdge]] = g[rowEdge]; }
  return g;
}

/**
 * Board outline + coordinate labels as SVG strings, in the same pixel space as the rest of
 * the drawing: a hole at engine (col,row) is drawn at ((col' - offC) * SP, (row - offR) * SP)
 * with col' = col, or mCenter - col - 1 for the mirrored solder-side view. Labels are
 * computed from the engine hole, so on the mirrored view they read right-to-left exactly like
 * the physical board turned over (the glyphs themselves stay readable).
 *
 * Returns { board, labels }: `board` goes below the components, `labels` on top.
 * `scale` (>= 1) enlarges the text when the canvas is zoomed out; labels thin out when they
 * would collide. `dimOutside` darkens everything off the board (canvas only). `allEdges` puts
 * the labels on all four edges (export); `outset` { top, right, bottom, left } moves a strip that
 * far further out (px), past part tags that sit outside the board.
 */
export function generateCoordinatesSVG({
  frame, view, components = [], side = 'top', mCenter = 0, offC = 0, offR = 0, scale = 1, dimOutside = false,
  allEdges = false, outset = null, pinFont = 6.5,
}) {
  if (!frame) return { board: '', labels: '' };
  const v = normalizeBoardView(view);
  const mirror = side === 'bottom';
  const X = (c) => ((mirror ? mCenter - c - 1 : c) - offC) * SP; // left edge of the cell
  const Y = (r) => (r - offR) * SP;

  const x0 = Math.min(X(frame.c0), X(frame.c0 + frame.cols - 1));
  const y0 = Y(frame.r0);
  const w = frame.cols * SP, h = frame.rows * SP;

  let board = '';
  if (frame.sized) {
    // the board limit, kept subtle: a thin line and a faint shade outside. With only one side
    // set it is a strip through the endless grid (open along the other axis).
    const stroke = frame.fits ? 'rgba(240,246,252,0.35)' : 'rgba(248,81,73,0.7)';
    const B = 50000;
    const bx0 = frame.sizedC ? x0 - 3 : -B, bx1 = frame.sizedC ? x0 + w + 3 : B;
    const by0 = frame.sizedR ? y0 - 3 : -B, by1 = frame.sizedR ? y0 + h + 3 : B;
    if (dimOutside) {
      board += `<path d="M${-B},${-B}H${B}V${B}H${-B}Z M${bx0},${by0}V${by1}H${bx1}V${by0}Z" fill="#050706" fill-opacity="0.22" fill-rule="evenodd" style="pointer-events:none"/>`;
    }
    if (frame.sizedC && frame.sizedR) board += `<rect x="${bx0}" y="${by0}" width="${bx1 - bx0}" height="${by1 - by0}" rx="6" fill="none" stroke="${stroke}" stroke-width="1.2" style="pointer-events:none"/>`;
    else if (frame.sizedC) board += `<path d="M${bx0},${-B}V${B}M${bx1},${-B}V${B}" stroke="${stroke}" stroke-width="1.2" style="pointer-events:none"/>`;
    else board += `<path d="M${-B},${by0}H${B}M${-B},${by1}H${B}" stroke="${stroke}" stroke-width="1.2" style="pointer-events:none"/>`;
  }

  if (!v.showCoords) return { board, labels: '' };

  const font = coordFont(scale);
  const textBase = `font-family="'Outfit', sans-serif" font-weight="700" text-anchor="middle" dy=".35em" paint-order="stroke" stroke="#05070a" stroke-width="2.5" stroke-linejoin="round" style="pointer-events:none;user-select:none"`;
  const { colEdge, rowEdge } = labelEdges(v, side);
  const gut = coordGutters(frame, v, side, scale, allEdges);
  const colEdges = allEdges ? ['top', 'bottom'] : [colEdge];
  const rowEdges = allEdges ? ['left', 'right'] : [rowEdge];
  const out = { top: 0, right: 0, bottom: 0, left: 0, ...outset };
  let labels = '';

  // Label strips: a dark backing so the text stays readable over the copper pads.
  const strip = (x, y, sw, sh) => `<rect x="${x}" y="${y}" width="${sw}" height="${sh}" rx="4" fill="#0d1117" fill-opacity="0.82" stroke="rgba(255,255,255,0.08)" style="pointer-events:none"/>`;
  const colStripH = gut[colEdge] - COORD_GAP;
  const colStripYs = colEdges.map(e => (e === 'top' ? y0 - gut.top - out.top : y0 + h + COORD_GAP + out.bottom));
  const rowStripW = gut[rowEdge] - COORD_GAP;
  const rowStripXs = rowEdges.map(e => (e === 'left' ? x0 - gut.left - out.left : x0 + w + COORD_GAP + out.right));
  colStripYs.forEach(y => { labels += strip(x0, y, w, colStripH); });
  rowStripXs.forEach(x => { labels += strip(x, y0, rowStripW, h); });

  // Thin out labels that would overlap (only when zoomed far out or on huge numbers).
  const steps = [1, 2, 5, 10, 20, 50, 100];
  const colW = axisLabelWidth(frame.cols, v.colStyle, v.start, font) + 6;
  const colStep = steps.find(k => k * SP >= colW) || 100;
  const rowStep = steps.find(k => k * SP >= font * 1.25) || 100;
  const shown = (idx, style, k) => k === 1 || (style === 'alpha' ? idx % k === 0 : (idx + v.start) % k === 0);
  // Every 5th number brighter: makes counting holes on the real board easier.
  const tone = (idx, style) => (style === 'num' && (idx + v.start) % 5 === 0 ? '#f0f6fc' : '#8b949e');
  const axisText = (x, y, idx, style) => `<text x="${x}" y="${y}" font-size="${font}" fill="${tone(idx, style)}" ${textBase}>${fmtAxis(idx, style, v.start)}</text>`;

  for (let c = frame.c0; c < frame.c0 + frame.cols; c++) {
    const { i } = axisIndex(frame, v, c, frame.r0, side);
    if (i === null || !shown(i, v.colStyle, colStep)) continue;
    for (const sy of colStripYs) labels += axisText(X(c) + SP / 2, sy + colStripH / 2, i, v.colStyle);
  }
  for (let r = frame.r0; r < frame.r0 + frame.rows; r++) {
    const { j } = axisIndex(frame, v, frame.c0, r, side);
    if (j === null || !shown(j, v.rowStyle, rowStep)) continue;
    for (const sx of rowStripXs) labels += axisText(sx + rowStripW / 2, Y(r) + SP / 2, j, v.rowStyle);
  }

  if (v.pinCoords) {
    // Small tag at the pad's upper-right, in the gap between holes, on a dark pill so it reads
    // over part bodies and their name/value text.
    const pf = pinFont * Math.min(scale, 1.6);
    const ph = pf + 3;
    components.forEach(comp => comp.pins?.forEach(p => {
      if (!isFinite(p.col) || !isFinite(p.row)) return;
      const lbl = holeLabelOf(frame, v, p.col, p.row, side) || 'off';
      const pw = lbl.length * pf * 0.66 + 4;
      const cx = X(p.col) + SP / 2, cy = Y(p.row) + SP / 2;
      const lx = cx + SP * 0.1, ly = cy - SP * 0.2 - ph; // pill's top-left
      labels += `<rect x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" width="${pw.toFixed(1)}" height="${ph.toFixed(1)}" rx="${(ph / 2).toFixed(1)}" fill="#05070a" fill-opacity="0.85" style="pointer-events:none"/>`
        + `<text x="${(lx + pw / 2).toFixed(1)}" y="${(ly + ph / 2).toFixed(1)}" font-size="${pf}" fill="${lbl === 'off' ? '#f85149' : '#58a6ff'}" font-family="'Outfit', sans-serif" font-weight="800" text-anchor="middle" dy=".35em" style="pointer-events:none;user-select:none">${lbl}</text>`;
    }));
  }

  return { board, labels };
}

// photos: { [part id]: picture record } (App's partImages) to draw the parts' photos
// mono: black & white printer -- every net gets its own line style (solid, dashed, dotted, in black
// and grey) and a legend below the board says which is which
export function generatePrunedSVG({ components, wires, side = 'top', padding = 3, view = null, photos = null, mono = false }) {
  if (!components?.length) return null;
  const lb = layoutBounds(components, wires);
  if (!lb) return null;
  let { minC, maxC, minR, maxR } = lb;

  // Hole coordinates / physical board: a set board size widens the export to the whole board.
  const bv = view ? normalizeBoardView(view) : null;
  const frame = bv && (bv.showCoords || bv.boardCols || bv.boardRows) ? computeBoardFrame(components, wires, bv) : null;
  if (frame?.sized) {
    minC = Math.min(minC, frame.c0); maxC = Math.max(maxC, frame.c0 + frame.cols);
    minR = Math.min(minR, frame.r0); maxR = Math.max(maxR, frame.r0 + frame.rows);
  }

  const mCenter = minC + maxC; // The symmetric center bounds for mirroring

  // Physically mirror the data structures for the layout flip
  const isBottom = side === 'bottom';
  const displayComps = isBottom ? components.map(c => ({
    ...c,
    ox: mCenter - c.ox - c.w,
    pins: c.pins.map(p => ({ ...p, col: mCenter - p.col - 1 }))
  })) : components;

  const displayWires = isBottom ? wires.map(w => ({
    ...w,
    path: w.path?.map(pt => ({ ...pt, col: mCenter - pt.col - 1 }))
  })) : wires;

  // Compute part labels on unshifted display components, then grow bounds so all outside tags fit
  const unshiftedLabels = layoutPartLabels(displayComps, { text: EXPORT_TEXT, wires: displayWires });
  const tags = Object.values(unshiftedLabels).filter(L => L?.mode === 'out');
  tags.forEach(L => {
    minC = Math.min(minC, L.x / SP);
    maxC = Math.max(maxC, (L.x + L.w) / SP);
    minR = Math.min(minR, L.y / SP);
    maxR = Math.max(maxR, (L.y + L.h) / SP);
  });

  // Hole numbers on all four edges. A part tag outside the board pushes that edge's strip out
  // past it instead of being covered by it.
  const gut = coordGutters(frame, bv, side, 1, true);
  const outset = { top: 0, right: 0, bottom: 0, left: 0 };
  if (frame) {
    const fx0 = isBottom ? mCenter - frame.c0 - frame.cols : frame.c0, fx1 = fx0 + frame.cols;
    const fy0 = frame.r0, fy1 = fy0 + frame.rows;
    if (bv.showCoords) {
      const px0 = fx0 * SP, px1 = fx1 * SP, py0 = fy0 * SP, py1 = fy1 * SP;
      tags.forEach(L => {
        const overX = L.x < px1 && L.x + L.w > px0, overY = L.y < py1 && L.y + L.h > py0;
        if (overX) { outset.top = Math.max(outset.top, py0 - L.y); outset.bottom = Math.max(outset.bottom, L.y + L.h - py1); }
        if (overY) { outset.left = Math.max(outset.left, px0 - L.x); outset.right = Math.max(outset.right, L.x + L.w - px1); }
      });
      for (const k in outset) outset[k] = outset[k] > 0 ? Math.ceil(outset[k]) : 0;
    }
    // the strips sit outside the frame (+ outset); tags already widened the bounds past it
    minC = Math.min(minC, fx0 - (gut.left + outset.left) / SP); maxC = Math.max(maxC, fx1 + (gut.right + outset.right) / SP);
    minR = Math.min(minR, fy0 - (gut.top + outset.top) / SP); maxR = Math.max(maxR, fy1 + (gut.bottom + outset.bottom) / SP);
  }
  minC -= padding / SP; minR -= padding / SP;
  maxC += padding / SP; maxR += padding / SP;

  const W = Math.round((maxC - minC) * SP);
  let H = Math.round((maxR - minR) * SP);
  if (W <= 0 || H <= 0) return null;

  // Black & white: the nets that have wires, GND first, each with its line style
  const monoNets = mono ? [...new Set(wires.filter(w => !w.failed && w.path?.length).map(w => w.net).filter(Boolean))]
    .sort((a, b) => (/^gnd$/i.test(b) - /^gnd$/i.test(a)) || a.localeCompare(b)) : [];
  const monoStyle = (net) => MONO_STYLES[Math.max(0, monoNets.indexOf(net)) % MONO_STYLES.length];
  const wireStyle = (net) => (mono ? monoStyle(net) : { c: netColor(net), dash: '' });
  const dashAttr = (m) => (m.dash ? ` stroke-dasharray="${m.dash}"` : '');
  let legend = '';
  if (monoNets.length) {
    const fs = 10, rowH = 16, gap = 14, x0 = 10;
    let x = x0, y = H + 6;
    monoNets.forEach(net => {
      const m = monoStyle(net), iw = 26 + 5 + textWidth(net, fs);
      if (x > x0 && x + iw > W - x0) { x = x0; y += rowH; }
      legend += `<line x1="${x}" y1="${y + rowH / 2}" x2="${x + 26}" y2="${y + rowH / 2}" stroke="${m.c}" stroke-width="2"${dashAttr(m)} stroke-linecap="round"/>`
        + `<text x="${x + 31}" y="${y + rowH / 2}" dy=".35em" fill="#fff" font-family="'Outfit', sans-serif" font-weight="700" font-size="${fs}">${escXml(net)}</text>`;
      x += iw + gap;
    });
    H = y + rowH + 6;
  }

  let inner = `<rect width="${W}" height="${H}" fill="#1a1208" rx="7"/>`;

  // Grid / Pads
  const padR = Math.round(SP * .22), holeR = Math.round(SP * .09);
  for (let c = Math.ceil(minC); c < Math.floor(maxC); c++) {
    for (let r = Math.ceil(minR); r < Math.floor(maxR); r++) {
      const cx = Math.round((c - minC) * SP + SP / 2);
      const cy = Math.round((r - minR) * SP + SP / 2);
      inner += `<circle cx="${cx}" cy="${cy}" r="${padR}" fill="#b87333"/><circle cx="${cx}" cy="${cy}" r="${holeR}" fill="#0d0a06"/>`;
    }
  }

  const px = (pt) => [Math.round((pt.col - minC) * SP + SP / 2), Math.round((pt.row - minR) * SP + SP / 2)];
  // Jumpers are on the component side: arcs on top in the top view, faint in the solder-side view
  const jumpersContent = displayWires.filter(isJumper)
    .map(w => jumperSVG(...px(w.path[0]), ...px(w.path[1]), wireStyle(w.net).c, { width: 2, hidden: isBottom })).join('');
  // colour: a dark casing under every wire first (as on the board), then the wires; mono keeps
  // plain dashed lines
  const copper = displayWires.filter(w => w.path?.length && !w.failed && !w.jumper);
  const wirePts = w => w.path.map(pt => px(pt).join(',')).join(' ');
  const wiresContent = (mono ? '' : copper.map(w => `<polyline points="${wirePts(w)}" fill="none" stroke="#0b0c0e" stroke-opacity="0.8" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`).join(''))
    + copper.map(w => {
      const m = wireStyle(w.net);
      return `<polyline points="${wirePts(w)}" fill="none" stroke="${m.c}" stroke-width="${mono ? 2.6 : 3.4}"${dashAttr(m)} stroke-linecap="round" stroke-linejoin="round"/>`;
    }).join('');

  const dxPx = minC * SP, dyPx = minR * SP;
  const partLabels = {};
  for (const [id, L] of Object.entries(unshiftedLabels)) {
    if (!L) continue;
    partLabels[id] = L.mode === 'in'
      ? { ...L, cx: L.cx - dxPx, y0: L.y0 - dyPx }
      : { ...L, x: L.x - dxPx, y: L.y - dyPx, ax: L.ax - dxPx, ay: L.ay - dyPx, lx: L.lx - dxPx, ly: L.ly - dyPx };
  }

  // the solder-side copies keep their pins' offsets (only the holes are mirrored), so the photo
  // is matched unmirrored and mirrored around the part
  const rendered = displayComps.map(c => renderCompSVG({
    ...c,
    ox: c.ox - minC,
    oy: c.oy - minR,
    pins: c.pins.map(p => ({ ...p, col: p.col - minC, row: p.row - minR }))
  }, 'split', null, photos?.[c.id] || null, partLabels[c.id], { photoOpacity: 0.55, mirrorPhoto: isBottom, text: EXPORT_TEXT, mono, mark: false, tagsApart: true }));
  const bases = rendered.map(r => r.base).join(''), compLabels = rendered.map(r => r.labels).join('');
  const partTags = partTagsSVG(displayComps, partLabels, { mono });
  // top: wires -> parts -> jumpers (component side); bottom: parts -> wires -> part labels on top;
  // the outside tags always last, above everything
  const content = (isBottom ? bases + wiresContent + jumpersContent + compLabels : wiresContent + bases + compLabels + jumpersContent) + partTags;

  const coords = generateCoordinatesSVG({ frame, view: bv, components, side, mCenter, offC: minC, offR: minR, allEdges: true, outset, pinFont: EXPORT_TEXT.pinCoord });
  inner += `${coords.board}<g>${content}</g>${coords.labels}${legend}`;
  inner += dashedFrame(1, 1, W - 2, H - 2);

  return { W, H, inner };
}

// line styles for the nets in a black & white export: [colour, dash pattern]
const MONO_STYLES = [
  { c: '#000000', dash: '' }, { c: '#000000', dash: '6 3.5' }, { c: '#000000', dash: '0.1 4' }, { c: '#000000', dash: '9 3 0.1 3' },
  { c: '#777777', dash: '' }, { c: '#777777', dash: '6 3.5' }, { c: '#777777', dash: '0.1 4' }, { c: '#777777', dash: '9 3 0.1 3' },
];

// rx=7 (4 comp radius + 3 padding) ensures parallel rounding
const dashedFrame = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="rgba(255,255,255,0.25)" stroke-width="2" stroke-dasharray="8 6" rx="7"/>`;

export function generateBoundingBoxSVG(components, wires = []) {
  if (!components.length) return '';
  const b = layoutBounds(components, wires);
  if (!b) return '';
  const padPx = 3; // Exactly one line width gap
  return dashedFrame(b.minC * SP - padPx, b.minR * SP - padPx, (b.maxC - b.minC) * SP + padPx * 2, (b.maxR - b.minR) * SP + padPx * 2);
}

export function generateBoardSVG(components, wires = [], options = {}) {
  const result = generatePrunedSVG({
    components,
    wires,
    side: options.side || 'top',
    padding: 3,
    view: options.view || null,
    photos: options.photos || null,
    mono: !!options.mono
  });
  if (!result) return '';
  const { W, H, inner } = result;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <style>
        text { font-family: 'Outfit', sans-serif; }
      </style>
    </defs>
    ${inner}
  </svg>`;
}

export function generateCombinedSVG(components, wires = [], options = {}) {
  const topSvg = generateBoardSVG(components, wires, { ...options, side: 'top' });
  const bottomSvg = generateBoardSVG(components, wires, { ...options, side: 'bottom' });

  // Extract inner content from both SVGs
  const getInner = (s) => s.replace(/<svg[^>]*>/, '').replace(/<\/svg>/, '');

  // Get dimensions from both views (take max to prevent clipping if mirrored labels differ)
  const topMatch = topSvg.match(/width="(\d+)" height="(\d+)"/);
  const bottomMatch = bottomSvg.match(/width="(\d+)" height="(\d+)"/);
  if (!topMatch && !bottomMatch) return '';
  const topW = topMatch ? parseInt(topMatch[1]) : 0;
  const topH = topMatch ? parseInt(topMatch[2]) : 0;
  const bottomW = bottomMatch ? parseInt(bottomMatch[1]) : 0;
  const bottomH = bottomMatch ? parseInt(bottomMatch[2]) : 0;
  const W = Math.max(topW, bottomW);
  const H = Math.max(topH, bottomH);

  const gap = 30;
  // stack: 'vertical' puts the solder side below the top side; 'auto' stacks vertically when side-by-side overflows portrait page width
  let vertical = options.stack === 'vertical';
  if (!vertical && options.stack === 'auto') {
    const k = options.scale || 1;
    const sideBySideW = ((W * 2 + gap) / SP * 2.54) * k;
    const stackedW = (W / SP * 2.54) * k;
    const stackedH = ((H * 2 + 105) / SP * 2.54) * k;
    // Portrait printable width ~186 mm (A4 210 - 24 mm margins); height ~245 mm (Letter 279.4 - 24 - 10 mm header)
    const PAGE_W = 186, PAGE_H = 245;
    if (sideBySideW > PAGE_W && (stackedH <= PAGE_H || stackedW <= PAGE_W)) {
      vertical = true;
    }
  }
  const totalW = vertical ? W : W * 2 + gap;
  const totalH = vertical ? H * 2 + 105 : H + 60; // Extra room for labels + 15px bottom margin
  const bottomPos = vertical ? `0, ${45 + H + 45}` : `${W + gap}, 45`;

  const commonStyles = `
    <defs>
      <style>
        text { font-family: 'Outfit', sans-serif; paint-order: stroke; stroke: #000; stroke-width: 2px; stroke-linecap: round; stroke-linejoin: round; }
      </style>
    </defs>
  `;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">
    ${commonStyles}
    <!-- No global background rect to allow transparency between views -->
    
    <g transform="translate(0, 45)">
      <text x="${W / 2}" y="-15" fill="#fff" font-family="Outfit, sans-serif" font-weight="800" font-size="22" text-anchor="middle">TOP VIEW</text>
      ${getInner(topSvg)}
    </g>
 
    <g transform="translate(${bottomPos})">
      <text x="${W / 2}" y="-15" fill="#fff" font-family="Outfit, sans-serif" font-weight="800" font-size="22" text-anchor="middle">BOTTOM VIEW</text>
      ${getInner(bottomSvg)}
    </g>
  </svg>`;
}

export function hitComp(col, row, components) {
  return components.find(c =>
    col >= c.ox && col < c.ox + c.w &&
    row >= c.oy && row < c.oy + c.h
  ) || null;
}

export function hitPin(col, row, components) {
  for (const c of components) {
    for (let i = 0; i < c.pins.length; i++) {
      const p = c.pins[i];
      if (p.col === col && p.row === row) {
        return { compId: c.id, pinIdx: i, pin: p };
      }
    }
  }
  return null;
}

export function hitWire(col, row, wires) {
  return wires.find(w => !w.failed && w.path && w.path.some(pt => pt.col === col && pt.row === row)) || null;
}

/**
 * Light theme for paper: turns an exported board SVG (generateBoardSVG / generateCombinedSVG)
 * into dark ink on white. Copper pads stay as faint shapes, wires keep their net colours but
 * darker, text loses its halo. Works on the finished string so the screen renderer stays as is.
 */
export function printThemeSVG(svg, { mono = false } = {}) {
  if (!svg) return svg;
  const swaps = [
    ['#1a1208', '#ffffff'],          // board
    ['#b87333', '#f1e4d6'],          // copper pad ring: faint
    ['#0d0a06', '#ffffff'],          // drill hole
    ['#080808', '#ffffff'],          // part body
    ['#0d1117', '#f6f8fa'],          // coordinate gutters
    ['#05070a', '#ffffff'],          // pin-coordinate pills
    ['#0b0c0e', '#ffffff'],          // part tags
    ['rgba(255,255,255,0.25)', 'rgba(0,0,0,0.35)'],
    ['rgba(255,255,255,0.08)', 'rgba(0,0,0,0.12)'],
  ];
  let out = svg;
  for (const [a, b] of swaps) out = out.split(a).join(b);
  const css = `<style>
    text { fill: #111 !important; stroke: none !important; }
    polyline, line, path { filter: brightness(0.72) saturate(1.5); }${mono ? '\n    image { filter: grayscale(1) contrast(1.2); }' : ''}
  </style>`;
  return out.replace(/(<svg[^>]*>)/, `$1${css}`);
}

/** Give an exported SVG its real size: one hole = 2.54 mm (for printing 1:1). */
export function realSizeSVG(svg) {
  return svg.replace(/<svg([^>]*?)width="([\d.]+)"([^>]*?)height="([\d.]+)"/, (m, a, w, b, h) =>
    `<svg${a}width="${(w / SP * 2.54).toFixed(2)}mm"${b}height="${(h / SP * 2.54).toFixed(2)}mm"`);
}

// The print page (pure, so it can be checked without a browser). `svg` is the light-themed export.
export function printPageHTML(svg, title, mode, pct = 200, date = new Date().toLocaleDateString()) {
    const scaled = mode === 'actual' ? realSizeSVG(svg) : mode === 'custom' ? scaledSVG(svg, pct / 100) : svg;
    const note = mode === 'actual' ? ' · 1:1, 2.54 mm pitch' : mode === 'custom' ? ` · ${pct} %, ${(2.54 * pct / 100).toFixed(2)} mm pitch` : ' · fit to page';
    const fill = mode === 'fill';
    // fill: sheet fits printable area (page height minus both 12 mm margins, 10 mm header, and 2 mm buffer)
    return `<!doctype html><html><head><title>boardroute</title><style>
            @page { margin: 12mm; }
            html, body { margin: 0; }
            body { font: 11px system-ui, sans-serif; color: #333; }
            header { display: flex; justify-content: space-between; margin-bottom: 6mm; height: 4mm; }
            .sheet { ${fill ? 'width: 100%; height: calc(100vh - 24mm - 10mm - 2mm); overflow: hidden;' : ''} }
            .sheet svg { display: block; ${fill ? 'width: 100%; height: 100%;' : ''} }
        </style></head><body><header><span>${title}</span><span>boardroute.com · ${date}${note}</span></header><div class="sheet">${scaled}</div></body></html>`;
}

// svg width/height (px at 28 px per hole) -> mm at factor x actual size
function scaledSVG(svg, factor) {
    return svg.replace(/<svg([^>]*?)width="([\d.]+)"([^>]*?)height="([\d.]+)"/, (m, a, w, b, h) =>
        `<svg${a}width="${(w / SP * 2.54 * factor).toFixed(2)}mm"${b}height="${(h / SP * 2.54 * factor).toFixed(2)}mm"`);
}

