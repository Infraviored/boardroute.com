// How tidy a finished layout looks (lower = better). Used by the polish pass (solver/polish.js),
// which only runs at a fixed board size, so area and perimeter are already decided: this
// ranks layouts that are equally small and fully wired.
//
// Terms (each also reported on its own):
//   bends      corners in copper runs (a corner is harder to solder and looks busy)
//   crowd      unit steps of wire running right next to a parallel wire of another net
//   wl         wire length (light weight: keeps the polish from buying looks with detours)
//   kind       parts of the same kind (same name and footprint, e.g. all resistors) lying
//              across each other (3), pointing the other way (0.5) or not lined up (1)
//   loose      parts that share no row/column edge or centre line with any other part
//   connector  headers, screw terminals and parts with a cable side: other parts' bodies in
//              the ring of holes around them (0.5 per hole), and not on the board edge (2)
export const AESTHETIC_WEIGHTS = { bends: 1, crowd: 0.3, wl: 0.05, kind: 1, loose: 0.5, connector: 1 };

const CONNECTOR = /header|terminal|connector|jack|socket|usb|barrel|plug|screw|klemme/i;
export const isConnector = (c) => (c.edge >= 0) || CONNECTOR.test(`${c.name || ''} ${c.value || ''}`);

// Same kind = same name and the same footprint up to turning.
export function kindOf(c) {
    const a = Math.min(c.w, c.h), b = Math.max(c.w, c.h);
    return `${(c.name || '').toLowerCase()}|${c.pins.length}|${a}x${b}`;
}

const k2 = (c, r) => `${c},${r}`;

export function aestheticScore(components, wires, weights = AESTHETIC_WEIGHTS) {
    const parts = { bends: 0, crowd: 0, wl: 0, kind: 0, loose: 0, connector: 0 };
    let c0 = Infinity, r0 = Infinity, c1 = -Infinity, r1 = -Infinity;
    const grow = (c, r) => { if (c < c0) c0 = c; if (c > c1) c1 = c; if (r < r0) r0 = r; if (r > r1) r1 = r; };
    for (const c of components) { grow(c.ox, c.oy); grow(c.ox + c.w - 1, c.oy + c.h - 1); }

    // --- wires: bends, length, parallel neighbours of other nets
    const seg = new Map(); // "c,r,dir" (unit step from the lower/left hole) -> net
    for (const w of wires || []) {
        if (w.failed || !w.path) continue;
        const p = w.path;
        for (const q of p) grow(q.col, q.row);
        if (w.jumper) continue;
        parts.wl += p.length - 1;
        for (let i = 1; i < p.length; i++) {
            const dc = p[i].col - p[i - 1].col, dr = p[i].row - p[i - 1].row;
            if (Math.abs(dc) + Math.abs(dr) !== 1) continue;
            if (i >= 2) {
                const ec = p[i - 1].col - p[i - 2].col, er = p[i - 1].row - p[i - 2].row;
                if (ec !== dc || er !== dr) parts.bends++;
            }
            const a = dc + dr > 0 ? p[i - 1] : p[i];
            seg.set(`${a.col},${a.row},${dc !== 0 ? 'h' : 'v'}`, w.net);
        }
    }
    for (const [key, net] of seg) {
        const [c, r, d] = key.split(',');
        const col = +c, row = +r;
        // the parallel step one hole further right/down (each pair counted once)
        const n = d === 'h' ? seg.get(`${col},${row + 1},h`) : seg.get(`${col + 1},${row},v`);
        if (n !== undefined && n !== net) parts.crowd++;
    }

    // --- parts: same-kind orientation and alignment, loose parts
    const info = components.map(c => {
        const horiz = c.w > c.h ? 1 : c.w < c.h ? 0 : -1;
        const p0 = c.pins[0];
        const dir = p0 ? [Math.sign(p0.dCol - (c.w - 1) / 2), Math.sign(p0.dRow - (c.h - 1) / 2)] : [0, 0];
        return {
            kind: kindOf(c), horiz, dir, swap: !!c.swap,
            x: [c.ox, c.ox + c.w - 1, 2 * c.ox + c.w - 1], // left, right, centre (doubled)
            y: [c.oy, c.oy + c.h - 1, 2 * c.oy + c.h - 1],
        };
    });
    const lined = (a, b) => a.x[0] === b.x[0] || a.x[1] === b.x[1] || a.x[2] === b.x[2] || a.y[0] === b.y[0] || a.y[1] === b.y[1] || a.y[2] === b.y[2];
    const hasPartner = new Array(components.length).fill(false);
    // pair penalties of a kind with m parts are divided by m - 1, so the term grows with the
    // number of parts, not with the number of pairs
    const kindCount = new Map();
    for (const a of info) kindCount.set(a.kind, (kindCount.get(a.kind) || 0) + 1);
    for (let i = 0; i < components.length; i++) {
        for (let j = i + 1; j < components.length; j++) {
            const A = info[i], B = info[j];
            const ln = lined(A, B);
            if (ln) hasPartner[i] = hasPartner[j] = true;
            if (A.kind !== B.kind) continue;
            const f = 1 / (kindCount.get(A.kind) - 1);
            if (A.horiz >= 0 && A.horiz !== B.horiz) { parts.kind += 3 * f; continue; }
            if (!A.swap && (A.dir[0] !== B.dir[0] || A.dir[1] !== B.dir[1])) parts.kind += 0.5 * f;
            if (!ln) parts.kind += f;
        }
    }
    if (components.length > 1) for (const h of hasPartner) if (!h) parts.loose++;

    // --- connectors: room around them, and on the edge of the board
    const bodyAt = new Map();
    components.forEach((c, i) => {
        for (let dc = 0; dc < c.w; dc++) for (let dr = 0; dr < c.h; dr++) bodyAt.set(k2(c.ox + dc, c.oy + dr), i);
    });
    components.forEach((c, i) => {
        if (!isConnector(c)) return;
        for (let dc = -1; dc <= c.w; dc++) for (let dr = -1; dr <= c.h; dr++) {
            if (dc >= 0 && dc < c.w && dr >= 0 && dr < c.h) continue;
            const j = bodyAt.get(k2(c.ox + dc, c.oy + dr));
            if (j !== undefined && j !== i) parts.connector += 0.5;
        }
        const onEdge = c.ox === c0 || c.oy === r0 || c.ox + c.w - 1 === c1 || c.oy + c.h - 1 === r1;
        if (!onEdge) parts.connector += 2;
    });

    let total = 0;
    for (const k of Object.keys(parts)) { total += (weights[k] ?? 0) * parts[k]; parts[k] = Math.round(parts[k] * 100) / 100; }
    return { total: Math.round(total * 100) / 100, ...parts };
}
