// Polish: make a finished layout tidier without making it any bigger.
//
// Runs after Compact on the best layout. The board box is fixed to that layout's footprint
// (W x H, wires included), so every candidate fits in the same box: area and perimeter can't
// grow, and a candidate is only accepted when it is fully wired with no more jumpers. Within
// that, a short simulated anneal lowers aestheticScore (aesthetics.js): fewer wire corners,
// less wire hugging wire, parts of a kind lined up and turned the same way, room around
// connectors. Moves: shift, turn, swap two parts of the same kind, line a part up with another
// (copying its turn if it is the same kind), and re-route a few nets with a router that
// charges for corners and for running next to other nets.
import { buildModel, toEngine } from './model.js';
import { BoxRouter } from './boxrouter.js';
import { placementFromEngine } from './boxsolver.js';
import { aestheticScore, kindOf } from '../aesthetics.js';

const now = () => globalThis.performance?.now?.() ?? Date.now();
const clonePl = (pl) => ({ ox: pl.ox.slice(), oy: pl.oy.slice(), rot: pl.rot.slice() });

export const POLISH_DEFAULTS = {
    turnCost: 0.6,    // router: cost of a corner (search uses 0.2)
    spacing: 0.3,     // router: cost per neighbouring wire of another net
    jumperCost: 6,
    T0: 1.5, T1: 0.05,
    wlSlack: 0.15,    // wire length may grow by at most this share (+2 holes)
    pShift: 30, pRot: 12, pSwap: 12, pAlign: 22, pReroute: 24,
};

/**
 * defs: the circuit (processTemplate output); components/wires: a fully wired layout of it.
 * Returns { components, wires, before, after, evals, accepted, why, W, H }: components/wires in box
 * coordinates (0..W-1, 0..H-1), null if nothing beat the given layout; before/after are
 * aestheticScore()s. Returns null when the layout can't be read back (then keep it as it is).
 */
export async function polishLayout(defs, components, wires, opts = {}) {
    const { budgetMs = 1000, shouldStop = null } = opts;
    const V = { ...POLISH_DEFAULTS, ...(opts.variant || {}) };
    const t0 = now();
    const rnd = Math.random;
    const ri = (n) => Math.floor(rnd() * n);
    if (!components?.length || !wires?.length) return null;

    const model = buildModel(defs);
    const start = placementFromEngine(model, components);
    if (!start) return null;
    // the box: footprint of parts and wires
    let fx = Infinity, fy = Infinity, gx = -Infinity, gy = -Infinity, px = Infinity, py = Infinity;
    for (const c of components) {
        fx = Math.min(fx, c.ox); fy = Math.min(fy, c.oy); gx = Math.max(gx, c.ox + c.w - 1); gy = Math.max(gy, c.oy + c.h - 1);
        px = Math.min(px, c.ox); py = Math.min(py, c.oy);
    }
    for (const w of wires) for (const p of w.path || []) { fx = Math.min(fx, p.col); fy = Math.min(fy, p.row); gx = Math.max(gx, p.col); gy = Math.max(gy, p.row); }
    const W = gx - fx + 1, H = gy - fy + 1;
    const nC = model.comps.length;
    const pl0 = start.pl;
    for (let i = 0; i < nC; i++) { pl0.ox[i] += px - fx; pl0.oy[i] += py - fy; }

    const jumpers0 = wires.filter(w => w.jumper && !w.failed).length;
    const wireLength = (ws) => ws.reduce((t, w) => t + (w.jumper || w.failed ? 0 : (w.path?.length || 1) - 1), 0);
    const wl0 = wireLength(wires);
    const wlMax = Math.ceil(wl0 * (1 + V.wlSlack)) + 2;

    const router = new BoxRouter(model, W, H);
    router.jumpCost = jumpers0 > 0 ? V.jumperCost : 0;
    router.turnCost = V.turnCost;
    router.spacing = V.spacing;

    // The original wiring as router state (cells of the box), so the first state is exactly
    // the layout we were given.
    const netIdx = new Map(model.netNames.map((n, i) => [n, i]));
    // Per net: the copper as a graph (wire steps and jumper hops), then split into paths the
    // way the router builds them -- each from the tree grown so far to the next pin -- because
    // the router only keeps a connection that ends on a pin of its net.
    const pinCells = model.netNames.map(() => []);
    for (const c of components) for (const p of c.pins) {
        const n = netIdx.get(p.net);
        if (n !== undefined) pinCells[n].push((c.oy + p.dRow - fy) * W + (c.ox + p.dCol - fx));
    }
    const adj = model.netNames.map(() => new Map());
    const link = (n, a, b) => {
        const m = adj[n];
        if (!m.has(a)) m.set(a, []); if (!m.has(b)) m.set(b, []);
        m.get(a).push(b); m.get(b).push(a);
    };
    for (const w of wires) {
        const n = netIdx.get(w.net);
        if (n === undefined || w.failed || !w.path?.length) continue;
        for (let i = 1; i < w.path.length; i++) link(n, (w.path[i - 1].row - fy) * W + (w.path[i - 1].col - fx), (w.path[i].row - fy) * W + (w.path[i].col - fx));
    }
    const conns0 = model.netNames.map((_, n) => {
        const pins = pinCells[n], m = adj[n];
        if (pins.length < 2 || !m.has(pins[0])) return [];
        const parent = new Map([[pins[0], -1]]);
        const q = [pins[0]];
        for (let qi = 0; qi < q.length; qi++) for (const b of m.get(q[qi])) if (!parent.has(b)) { parent.set(b, q[qi]); q.push(b); }
        const inTree = new Set([pins[0]]), out = [];
        for (const p of pins.slice(1)) {
            if (inTree.has(p) || !parent.has(p)) continue;
            const path = [];
            let k = p;
            while (!inTree.has(k)) { path.push(k); k = parent.get(k); }
            path.push(k);
            path.reverse();
            for (const x of path) inTree.add(x);
            out.push(Int32Array.from(path));
        }
        return out;
    });
    const state0 = { conns: conns0, missing: new Int32Array(model.netNames.length) };

    // score the given layout with the circuit's names (saved layouts may lack them)
    const defById = new Map(defs.map(d => [d.id, d]));
    const named = components.map(c => {
        const d = defById.get(c.id) || {};
        return { ...c, name: c.name ?? d.name, value: c.value ?? d.value, edge: c.edge ?? d.edge, swap: c.swap ?? d.swap };
    });
    const before = aestheticScore(named, wires);
    let evals = 0, accepted = 0;
    const legal = (r) => r.miss === 0 && r.overuse === 0 && (r.jumpers || 0) <= jumpers0;
    const finish = (pl, route) => {
        // clean trees (no loops or dangling ends) before drawing, as the solver's record() does
        const conns = route.conns.map((cs, n) => cs && router.prune(n, cs).conns);
        const out = toEngine(model, pl, { ...route, conns }, W);
        return out;
    };
    const why = { overlap: 0, route: 0, wl: 0, ok: 0 }; // what became of the candidates
    const evaluate = (pl, state) => {
        evals++;
        if (router.setPlacement(pl) > 0) { why.overlap++; return null; }
        let route = router.negotiate({ state, maxIter: 6, partial: true });
        if (!legal(route)) route = router.negotiate({ maxIter: 12, partial: false });
        if (!legal(route)) { why.route++; return null; }
        const out = finish(pl, route);
        if (wireLength(out.wires) > wlMax) { why.wl++; return null; }
        why.ok++;
        const sc = aestheticScore(out.components, out.wires);
        return { pl, route, out, score: sc.total, sc };
    };

    // first state: the given layout; if it doesn't read back as legal, leave it alone
    let cur = evaluate(pl0, state0);
    if (!cur) return null;
    // the given layout itself is the one to beat (cur may already be re-routed)
    let best = { score: before.total, sc: before, out: null };
    if (cur.score < best.score) best = cur;

    const kinds = model.comps.map(c => kindOf({ name: c.def.name, pins: c.net, w: c.rots[0].w, h: c.rots[0].h }));
    const sameKind = model.comps.map((_, i) => model.comps.map((__, j) => j).filter(j => j !== i && kinds[j] === kinds[i]));
    const moveCum = (() => {
        const w = [V.pShift, V.pRot, V.pSwap, V.pAlign, V.pReroute];
        const sum = w.reduce((a, b) => a + b, 0);
        let acc = 0;
        return w.map(x => (acc += x / sum));
    })();
    const clamp = (pl, i) => {
        const R = model.comps[i].rots[pl.rot[i]];
        pl.ox[i] = Math.max(0, Math.min(W - R.w, pl.ox[i]));
        pl.oy[i] = Math.max(0, Math.min(H - R.h, pl.oy[i]));
    };
    const turnTo = (pl, i, rot) => {
        const R0 = model.comps[i].rots[pl.rot[i]];
        pl.rot[i] = rot;
        const R1 = model.comps[i].rots[rot];
        pl.ox[i] += Math.floor((R0.w - R1.w) / 2);
        pl.oy[i] += Math.floor((R0.h - R1.h) / 2);
    };

    const propose = () => {
        const pl = clonePl(cur.pl);
        let state = cur.route;
        const i = ri(nC);
        const kind = moveCum.findIndex(x => rnd() < x);
        if (kind === 0) {
            const step = rnd() < 0.8 ? 1 : 2, s = rnd() < 0.5 ? -step : step;
            if (rnd() < 0.5) pl.ox[i] += s; else pl.oy[i] += s;
        } else if (kind === 1) {
            const c = model.comps[i];
            turnTo(pl, i, rnd() < 0.5 ? (pl.rot[i] & ~3) | ((pl.rot[i] + 2) & 3) : ri(c.rots.length));
        } else if (kind === 2 && sameKind[i].length) {
            const j = sameKind[i][ri(sameKind[i].length)];
            const Ri = model.comps[i].rots[pl.rot[i]], Rj = model.comps[j].rots[pl.rot[j]];
            const cxi = pl.ox[i] + Ri.w / 2, cyi = pl.oy[i] + Ri.h / 2, cxj = pl.ox[j] + Rj.w / 2, cyj = pl.oy[j] + Rj.h / 2;
            pl.ox[i] = Math.round(cxj - Ri.w / 2); pl.oy[i] = Math.round(cyj - Ri.h / 2);
            pl.ox[j] = Math.round(cxi - Rj.w / 2); pl.oy[j] = Math.round(cyi - Rj.h / 2);
            clamp(pl, j);
        } else if (kind === 3 && nC > 1) {
            // line up with another part, preferably one of the same kind (then also its turn)
            const pool = sameKind[i].length && rnd() < 0.7 ? sameKind[i] : null;
            let j = pool ? pool[ri(pool.length)] : ri(nC - 1);
            if (!pool && j >= i) j++;
            if (pool && rnd() < 0.5) turnTo(pl, i, pl.rot[j]);
            const Ri = model.comps[i].rots[pl.rot[i]], Rj = model.comps[j].rots[pl.rot[j]];
            const m = ri(3);
            if (rnd() < 0.5) pl.ox[i] = m === 0 ? pl.ox[j] : m === 1 ? pl.ox[j] + Rj.w - Ri.w : pl.ox[j] + Math.round((Rj.w - Ri.w) / 2);
            else pl.oy[i] = m === 0 ? pl.oy[j] : m === 1 ? pl.oy[j] + Rj.h - Ri.h : pl.oy[j] + Math.round((Rj.h - Ri.h) / 2);
        } else {
            // re-route 1-3 nets with the polish router (placement unchanged)
            const nets = model.routedNets;
            const missing = Int32Array.from(cur.route.missing);
            const k = 1 + ri(Math.min(3, nets.length));
            for (let t = 0; t < k; t++) missing[nets[ri(nets.length)]] = 1;
            state = { conns: cur.route.conns, missing };
        }
        clamp(pl, i);
        return { pl, state };
    };

    const alpha = Math.pow(V.T1 / V.T0, 1 / Math.max(1, budgetMs));
    let lastYield = now();
    while (now() - t0 < budgetMs && !(shouldStop && shouldStop())) {
        const T = V.T0 * Math.pow(alpha, now() - t0);
        const { pl, state } = propose();
        const c = evaluate(pl, state);
        if (c) {
            const d = c.score - cur.score;
            if (d <= 0 || rnd() < Math.exp(-d / T)) {
                cur = c; accepted++;
                if (c.score < best.score) best = c;
            }
        }
        if (now() - lastYield > 40) { lastYield = now(); await new Promise(r => setTimeout(r, 0)); }
    }
    if (best.score >= before.total || !best.out) return { components: null, wires: null, before, after: before, evals, accepted, why, W, H };
    return { components: best.out.components, wires: best.out.wires, before, after: best.sc, evals, accepted, why, W, H };
}
