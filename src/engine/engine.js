import { route, incrementalReroute } from './router.js';
import { Grid, BLOCKED_WIRE } from './grid.js';
import { scoreState, recenterComponents, calculateComponentBounds } from './metrics.js';
import { netCompletion } from './net-completion.js';
import { areaLowerBound, isPerfect, targetExcess } from './lower-bound.js';
// The legacy optimizer (optimizer.js) is loaded on demand by optimize()/plateau(); the UI no longer uses it.
const legacyOptimizer = () => import('./optimizer.js');
import { placeInitial, compOptions, makeComp } from './initial-placement.js';
import { anneal, moveComp, rotateComp90InPlace, hasOverlap, anyOverlap } from './placer.js';
import { saveComps, restoreComps, completion } from './state-utils.js';
import { analyzeTopology } from './topology.js';
import { solveBox } from './solver/boxsolver.js';
import { polishLayout } from './solver/polish.js';
import { buildModel, toEngine } from './solver/model.js';
import { BoxRouter } from './solver/boxrouter.js';
import { processTemplate, generateJSONFromState, isBands } from './templates.js';

// |col| or |row| beyond this = a board that has drifted off; setState() brings it back
const FAR = 10000;

/**
 * AutorouterEngine - A "Headless" wrapper for the PCB autorouting logic.
 * This class encapsulates state and provides a clean API for the UI.
 */
// What makes a live search state illegal, for drawing it: holes claimed by two nets (or a wire
// on another net's pin) and parts that overlap. The negotiating router allows both while it
// searches; watching them disappear is how the search becomes visible.
function findConflicts(components, wires) {
    const owner = new Map(), cells = new Map();
    const key = (c, r) => c * 100003 + r;
    for (const c of components) for (const p of c.pins) owner.set(key(c.ox + p.dCol, c.oy + p.dRow), p.net || '');
    const bad = new Map();
    for (const w of wires) {
        if (w.failed || w.jumper || !w.path) continue;
        for (const pt of w.path) {
            const k = key(pt.col, pt.row);
            const pinNet = owner.get(k);
            if ((pinNet !== undefined && pinNet !== w.net) || (cells.has(k) && cells.get(k) !== w.net)) bad.set(k, { col: pt.col, row: pt.row });
            cells.set(k, w.net);
        }
    }
    const parts = [];
    for (let i = 0; i < components.length; i++) for (let j = i + 1; j < components.length; j++) {
        if (hasOverlap(components[i], components[j])) parts.push(components[i].id, components[j].id);
    }
    return { cells: [...bad.values()], parts: [...new Set(parts)] };
}

// The whole layout turned 90° clockwise, in place: hole (x, y) -> (-y, x); parts turn with it
// (pins, cable side) via rotateComp90InPlace. Callers recentre afterwards.
function turnBoard90(components, wires) {
    for (const c of components) {
        const nx = -(c.oy + c.h - 1), ny = c.ox;
        rotateComp90InPlace(c);
        moveComp(c, nx, ny);
    }
    for (const w of wires) for (const pt of w.path || []) { const col = -pt.row; pt.row = pt.col; pt.col = col; }
}

// Wires that start or end in one of `cells` ("col,row") become failed straight lines (ripped up);
// with `nets`, only wires of those nets.
function failWiresAt(wires, cells, nets = null) {
    const at = (pt) => cells.has(`${pt.col},${pt.row}`);
    return wires.map(w => {
        if (!w.path || (nets && !nets.has(w.net))) return w;
        const a = w.path[0], b = w.path[w.path.length - 1];
        return at(a) || at(b) ? { ...w, failed: true, path: [a, b] } : w;
    });
}

// How many pins each net has on the board.
function netPinCounts(components) {
    const counts = new Map();
    for (const c of components) for (const p of c.pins) counts.set(p.net, (counts.get(p.net) || 0) + 1);
    return counts;
}

// Wire a board without moving anything, with the solver's negotiating router (much stronger in
// tight spots than the classic one). Returns the wires, or null if the parts overlap or some net
// can't be connected.
export function routeFixed(components) {
    if (!components.length) return null;
    // placement is fixed: no cable-side rule (it counts as overlap in the solver's router)
    const model = buildModel(processTemplate(generateJSONFromState(components)).map(d => ({ ...d, edge: -1 })));
    const minC = Math.min(...components.map(c => c.ox)) - 1, minR = Math.min(...components.map(c => c.oy)) - 1;
    const W = Math.max(...components.map(c => c.ox + c.w)) - minC + 1, H = Math.max(...components.map(c => c.oy + c.h)) - minR + 1;
    const pl = { ox: Int32Array.from(components.map(c => c.ox - minC)), oy: Int32Array.from(components.map(c => c.oy - minR)), rot: new Int32Array(components.length) };
    const router = new BoxRouter(model, W, H);
    router.jumpCost = 0;
    if (router.setPlacement(pl) > 0) return null;
    const negotiate = () => {
        let res = null;
        for (let k = 0; k < 4 && !(res && res.miss === 0 && res.overuse === 0); k++) res = router.negotiate({ maxIter: 60, pres0: 0.6, partial: false });
        return res;
    };
    let r = negotiate();
    if (r.miss > 0 || r.overuse > 0) {
        router.jumpCost = 6;
        r = negotiate();
    }
    if (!r || r.miss > 0 || r.overuse > 0 || (r.jumpers || 0) > 1) return null;
    return toEngine(model, pl, r, W, minC, minR).wires;
}

export class AutorouterEngine {
    constructor(cols = 30, rows = 20) {
        this.components = [];
        this.wires = [];
        this.cols = cols;
        this.rows = rows;
        this.config = {
            maxEpochs: 1,
            maxIters: 100,
            maxTimeMs: 25000,
            saTrigger: 5,
            plateauTrigger: 8,
            deepStagnation: 12
        };

        this.gCancelRequested = false;
        // Stop after stallMsPerPart · parts without improvement (clamped to stallMinMs..stallMaxMs).
        // Calibrated by replaying the benchmark traces: near full-minute quality, ~19 s average.
        this.layoutConfig = { budgetMs: 60000, stallMsPerPart: 1200, stallMinMs: 3000, stallMaxMs: 15000, jumperAfterMs: 10000, maxWorkers: 4,
            // After Compact: tidy the best layout at the same board size (solver/polish.js) for
            // polishMsPerPart · parts, clamped to polishMinMs..polishMaxMs; 0 = off.
            polishMsPerPart: 60, polishMinMs: 400, polishMaxMs: 1500 };
        this.activeWorkers = [];
        // Show the search at work (the state being evaluated) instead of only each new best.
        this.liveView = true;

        // Callbacks for UI updates
        this.onStateChange = null;
        this.onProgress = null;
        this.onStatusUpdate = null;
        this.onBestSnapshot = null;
        this.tick = 0;
    }

    setCallbacks({ onStateChange, onProgress, onStatusUpdate, onBestSnapshot }) {
        if (onStateChange) this.onStateChange = onStateChange;
        if (onProgress) this.onProgress = onProgress;
        if (onStatusUpdate) this.onStatusUpdate = onStatusUpdate;
        if (onBestSnapshot) this.onBestSnapshot = onBestSnapshot;
    }

    setState(newState) {
        if (newState.components) {
            this.components = newState.components;
            // A board far from the origin (an old link, a board made with huge cols/rows) is
            // drawn at tens of millions of px, where the browser's SVG maths is too coarse:
            // parts vanish and wires miss their holes. Bring it back to the origin.
            if (this.components.length) {
                const b = calculateComponentBounds(this.components);
                if (Math.max(Math.abs(b.minCol), Math.abs(b.maxCol), Math.abs(b.minRow), Math.abs(b.maxRow)) > FAR) {
                    recenterComponents(this.components, Array.isArray(newState.wires) ? newState.wires : null);
                }
            }
        }
        if (newState.wires) this.wires = newState.wires;
        if (newState.cols) this.cols = newState.cols;
        if (newState.rows) this.rows = newState.rows;
        this.changed();
    }

    // A finished board put on screen (link, saved board) lies the way the screen does, like a
    // layout() result: on a tall screen a wide board is turned 90° about its centre. True if turned.
    turnToScreen(orient) {
        if (orient !== 'portrait' || !this.components.length) return false;
        const sc = scoreState(this.components, this.wires);
        if (!(sc.width > sc.height)) return false;
        const centre = () => {
            const b = calculateComponentBounds(this.components);
            return [Math.round((b.minCol + b.maxCol + 1) / 2), Math.round((b.minRow + b.maxRow + 1) / 2)];
        };
        const [x0, y0] = centre();
        turnBoard90(this.components, this.wires);
        const [x1, y1] = centre();
        const dx = x0 - x1, dy = y0 - y1;
        this.components.forEach(c => moveComp(c, c.ox + dx, c.oy + dy));
        this.wires.forEach(w => (w.path || []).forEach(pt => { pt.col += dx; pt.row += dy; }));
        this.changed();
        return true;
    }

    // a new tick tells the UI the board changed, also where the arrays are the same objects
    changed() {
        this.tick++;
        this.notify();
    }

    notify() {
        this.onStateChange?.({
            components: this.components,
            wires: this.wires,
            conflicts: this.conflicts || null,
            cols: this.cols,
            rows: this.rows,
            tick: this.tick
        });
    }

    cancel() {
        this.gCancelRequested = true;
        this.activeWorkers.forEach(w => w.postMessage({ type: 'stop' }));
    }

    /**
     * Place, route and pack with the box solver (src/engine/solver/).
     * Wire step: { firstOnly: true } -- fresh placement, stop at the first fully routed layout.
     * Compact step: { refine: true } -- start from the current board, shrink until progress stalls.
     *
     * Runs one solver per spare CPU core (layoutConfig.maxWorkers), each with its own random
     * stream, and keeps the overall best. While searching, the board shows what the first
     * solver is looking at right now (onLive); the best layout so far goes to onBestSnapshot.
     * When the run ends, the board is set to the best layout (or back to where it was).
     */
    // target = { cols, rows } (either may be null): the board the layout has to fit on. The
    // search may wander outside it, but a layout that fits always wins, Wire runs until one
    // fits, and the result is turned 90° when it only fits that way round.
    // orient = 'portrait' | 'landscape' (the screen's shape): without a target, a result lying the
    // other way round is turned 90°, so a tall phone shows a tall board (same board, turned).
    async layout(compDefs, { refine = false, firstOnly = false, target: targetIn = null, orient = null } = {}) {
        if (!compDefs?.length) return null;
        const target = targetIn && (targetIn.cols || targetIn.rows) ? targetIn : null;
        this.gCancelRequested = false;

        const topo = await this.topology(compDefs);
        const variant = topo.planar ? { jumperAfterMs: this.layoutConfig.jumperAfterMs } : { jumpers: 1 };

        const t0 = performance.now();
        const { budgetMs, stallMsPerPart, stallMinMs, stallMaxMs } = this.layoutConfig;
        const stallMs = Math.max(stallMinMs, Math.min(stallMaxMs, stallMsPerPart * compDefs.length));
        const before = { components: this.components, wires: this.wires };
        let best = null, lastImprove = null;
        // Keep results where the parts were, so the camera doesn't have to chase them.
        let cx = 0, cy = 0;
        if (this.components.length) {
            const b = calculateComponentBounds(this.components);
            cx = Math.round((b.minCol + b.maxCol + 1) / 2);
            cy = Math.round((b.minRow + b.maxRow + 1) / 2);
        }
        // should a w x h layout be turned 90°? A board limit decides; else the screen's shape
        const turnFor = (w, h) => target ? targetExcess(w, h, target).turned
            : orient === 'portrait' ? w > h : orient === 'landscape' ? h > w : false;
        const place = (components, wires) => {
            const sc0 = scoreState(components, wires);
            if (turnFor(sc0.width, sc0.height)) turnBoard90(components, wires);
            recenterComponents(components, wires);
            components.forEach(c => moveComp(c, c.ox + cx, c.oy + cy));
            wires.forEach(w => w.path.forEach(pt => { pt.col += cx; pt.row += cy; }));
        };
        const show = (components, wires, conflicts = null) => {
            this.components = components;
            this.wires = wires;
            this.conflicts = conflicts;
            this.changed();
        };
        // a jumper counts as 4 holes, like in the solver
        const keyOf = (m) => m.area + 4 * (m.jumpers || 0) + (m.excess > 0 ? 1e6 + 1e4 * m.excess : 0);
        // Provable minimum: a layout that reaches it is perfect and ends the run. A non-planar
        // circuit needs a jumper, which needs 3 holes free of parts.
        const bound = areaLowerBound(compDefs, { jumpers: topo.planar ? 0 : 1 });
        const judge = (m) => {
            const tx = targetExcess(m.width, m.height, target);
            const turned = turnFor(m.width, m.height);
            const width = turned ? m.height : m.width;
            const height = turned ? m.width : m.height;
            return { ...m, width, height, excess: tx.excess, fits: tx.excess === 0, bound: bound.area, optimal: tx.excess === 0 && isPerfect(m.area, m.jumpers, bound, topo.planar) };
        };
        const onBest = (components, wires, rawMetrics) => {
            const metrics = judge(rawMetrics);
            // a board limit: a layout that breaks it is not a result (not shown, not kept)
            if (target && !metrics.fits) return;
            if (best && (keyOf(metrics) > best.key || (keyOf(metrics) === best.key && metrics.wl >= best.metrics.wl))) return;
            place(components, wires);
            best = { components, wires, metrics, key: keyOf(metrics) };
            lastImprove = performance.now();
            if (!this.liveView) show(components, wires);
            this.onBestSnapshot?.({ components, wires });
            this.onStatusUpdate?.({ best: metrics });
            progressTick(); // defined below; only called once the solvers run
        };
        let lastLiveShown = 0;
        const onLive = (components, wires) => {
            const t = performance.now();
            if (t - lastLiveShown < 60) return;
            lastLiveShown = t;
            place(components, wires);
            show(components, wires, findConflicts(components, wires));
        };
        // Stop rule (same as the benchmark-calibrated single solver): no better layout for
        // stallMs, or for half the time it took to find the last one. Never before the first.
        const stalled = () => {
            // nothing that fits the board limit yet: give up after a while instead of the full budget
            if (!best) return !!target && performance.now() - t0 > Math.max(2 * stallMs, 20000);
            if (best.metrics.optimal || (firstOnly && best.metrics.fits)) return true;
            return performance.now() - lastImprove > Math.max(stallMs, (lastImprove - t0) * 0.5);
        };
        const nWorkers = typeof Worker === 'undefined' ? 0 : this.workerCount();
        const label = refine ? 'Compacting' : 'Wiring';
        const progressTick = () => {
            const now = performance.now();
            if (!best) {
                this.onProgress?.(null, firstOnly ? 'Arranging parts until every net is wired' : 'Searching for a first routable layout',
                    `Running for ${((now - t0) / 1000).toFixed(0)} s`);
                return;
            }
            const window = Math.max(stallMs, (lastImprove - t0) * 0.5);
            const since = (now - lastImprove) / 1000;
            const m = best.metrics;
            this.onProgress?.(Math.min(100, ((now - lastImprove) / window) * 100),
                m.optimal ? `Perfect: ${m.width}×${m.height} = ${m.area} holes` : `${label}: best ${m.width}×${m.height} = ${m.area} holes`,
                // the bar fills while nothing better turns up; a better board starts it again
                m.optimal ? 'provably the smallest board, no need to search further'
                    : `Smallest possible ${m.bound} holes · stops in ${Math.max(0, Math.ceil(window / 1000 - since))} s`);
        };
        const initial = refine && this.components.length ? this.components : null;
        // Compact must never hand back a worse board than it started from: a fully wired
        // starting layout is the best to beat.
        if (initial && before.wires.length) {
            const nc = netCompletion(before.components, before.wires);
            const sc0 = scoreState(before.components, before.wires);
            // with a board limit the starting board only counts if it fits
            if (nc.total > 0 && nc.done === nc.total && !targetExcess(sc0.width, sc0.height, target).excess) {
                place(before.components, before.wires);
                const sc = scoreState(before.components, before.wires);
                const metrics = judge({ area: sc.area, width: sc.width, height: sc.height, wl: sc.wl, jumpers: before.wires.filter(w => w.jumper && !w.failed).length });
                best = { components: before.components, wires: before.wires, metrics, key: keyOf(metrics) };
                lastImprove = t0;
                show(before.components, before.wires);
                this.onBestSnapshot?.({ components: before.components, wires: before.wires });
                this.onStatusUpdate?.({ best: metrics });
            }
        }
        this.onStatusUpdate?.({ title: refine ? 'Compacting' : 'Arranging parts until every net is wired', best: best ? best.metrics : null });
        const ticker = setInterval(progressTick, 200);
        progressTick();

        try {
            let ranWorkers = false;
            if (nWorkers > 0) {
                await new Promise((resolve) => {
                    const workers = [];
                    let open = 0, stopping = false;
                    const stopAll = () => { if (!stopping) { stopping = true; workers.forEach(w => w.postMessage({ type: 'stop' })); } };
                    const watchdog = setInterval(() => { if (this.gCancelRequested || stalled()) stopAll(); }, 100);
                    const finishOne = (w) => {
                        w.terminate();
                        if (--open === 0) { clearInterval(watchdog); this.activeWorkers = []; resolve(); }
                    };
                    try {
                        for (let i = 0; i < nWorkers; i++) {
                            const worker = new Worker(new URL('./solver/solver.worker.js', import.meta.url), { type: 'module' });
                            workers.push(worker);
                            let done = false;
                            const finish = () => { if (!done) { done = true; finishOne(worker); } };
                            worker.onmessage = (e) => {
                                const m = e.data;
                                if (m.type === 'best') { onBest(m.components, m.wires, m.metrics); if (firstOnly && best?.metrics.fits) stopAll(); }
                                else if (m.type === 'live') { if (!stopping) onLive(m.components, m.wires); }
                                else if (m.type === 'done') finish();
                            };
                            worker.onerror = (err) => { console.error('Solver worker failed', err); finish(); };
                            // the engine decides when to stop (stallMs: null), worker 0 streams its live state
                            worker.postMessage({ type: 'solve', defs: compDefs, initial, budgetMs, stallMs: null, variant, firstOnly, target, live: this.liveView && i === 0 });
                        }
                    } catch (err) {
                        console.error('Failed to create solver worker', err);
                    }
                    if (workers.length === 0) {
                        clearInterval(watchdog);
                        this.activeWorkers = [];
                        resolve();
                        return;
                    }
                    open = workers.length;
                    this.activeWorkers = workers;
                    ranWorkers = true;
                    if (this.gCancelRequested) stopAll();
                });
            }
            if (!ranWorkers) {
                await solveBox(compDefs, {
                    budgetMs, initial, variant, target,
                    shouldStop: () => this.gCancelRequested || stalled(),
                    onBest,
                    onLive: this.liveView ? onLive : null,
                });
            }
        } finally {
            clearInterval(ticker);
        }
        if (refine && best && !this.gCancelRequested) await this.polishBest(compDefs, best, place);
        if (best) show(best.components, best.wires);
        else show(before.components, before.wires);
        return { found: !!best, jumpers: best?.metrics.jumpers || 0, optimal: !!best?.metrics.optimal, bound: bound.area, topology: topo, score: best ? scoreState(this.components, this.wires) : null, fits: best ? best.metrics.fits : null, target };
    }

    // Polish (after Compact): same board size, tidier layout. Runs in a solver worker so the UI
    // stays responsive; replaces best.components/wires only if the result is fully wired and
    // no bigger (area and perimeter) than the layout it started from.
    async polishBest(compDefs, best, place) {
        const { polishMsPerPart, polishMinMs, polishMaxMs } = this.layoutConfig;
        if (!polishMsPerPart) return;
        const budgetMs = Math.max(polishMinMs, Math.min(polishMaxMs, polishMsPerPart * compDefs.length));
        this.onProgress?.(null, 'Tidying up', 'same board size: lining parts up, straighter wires, room around connectors');
        let res = null;
        try {
            if (typeof Worker === 'undefined') {
                res = await polishLayout(compDefs, best.components, best.wires, { budgetMs, shouldStop: () => this.gCancelRequested });
            } else {
                res = await new Promise((resolve) => {
                    let w;
                    try { w = new Worker(new URL('./solver/solver.worker.js', import.meta.url), { type: 'module' }); }
                    catch { resolve(null); return; }
                    this.activeWorkers = [w];
                    const end = (r) => { clearTimeout(timer); w.terminate(); this.activeWorkers = []; resolve(r); };
                    const timer = setTimeout(() => end(null), budgetMs + 5000); // never hang Compact on it
                    w.onmessage = (e) => { if (e.data.type === 'polished') end(e.data); };
                    w.onerror = () => end(null);
                    w.postMessage({ type: 'polish', defs: compDefs, components: best.components, wires: best.wires, budgetMs });
                    if (this.gCancelRequested) w.postMessage({ type: 'stop' });
                });
            }
        } catch (err) {
            console.error('Polish failed', err);
            res = null;
        }
        if (!res?.components || this.gCancelRequested) return;
        const s0 = scoreState(best.components, best.wires), s1 = scoreState(res.components, res.wires);
        const nc = netCompletion(res.components, res.wires);
        const jumpers = res.wires.filter(w => w.jumper && !w.failed).length;
        if (nc.done !== nc.total || s1.area > s0.area || s1.perim > s0.perim || jumpers > (best.metrics.jumpers || 0)) return;
        place(res.components, res.wires);
        best.components = res.components;
        best.wires = res.wires;
        best.metrics = { ...best.metrics, wl: s1.wl };
        best.polish = { before: res.before, after: res.after };
        this.onBestSnapshot?.({ components: res.components, wires: res.wires });
        this.onStatusUpdate?.({ best: best.metrics });
    }

    // Planarity check (+ certificate) in a worker so a slow certificate can't freeze the UI.
    topology(defs) {
        if (typeof Worker === 'undefined') return Promise.resolve(analyzeTopology(defs));
        return new Promise((resolve) => {
            try {
                const w = new Worker(new URL('./topology.worker.js', import.meta.url), { type: 'module' });
                const done = (r) => { w.terminate(); resolve(r); };
                w.onmessage = (e) => done(e.data.error ? analyzeTopology(defs) : e.data);
                w.onerror = () => done(analyzeTopology(defs));
                w.postMessage({ defs });
            } catch {
                resolve(analyzeTopology(defs));
            }
        });
    }

    // One solver per spare core, at most layoutConfig.maxWorkers.
    workerCount() {
        const hc = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2;
        return Math.max(1, Math.min(this.layoutConfig.maxWorkers, hc - 1));
    }

    // callbacks for the legacy optimizer's compactBoard / optimizeBoard
    legacyOptions() {
        return {
            onProgress: this.onProgress,
            onStatusUpdate: this.onStatusUpdate,
            checkCancel: () => this.gCancelRequested,
            onStateChange: (state) => {
                this.components = state.components;
                this.wires = state.wires;
                this.changed();
            },
            onBestSnapshot: (snapshot) => { this.onBestSnapshot?.(snapshot); }
        };
    }

    async optimize() {
        this.gCancelRequested = false;
        const options = this.legacyOptions();
        const { compactBoard } = await legacyOptimizer();
        const res = await compactBoard(
            this.components,
            this.wires,
            this.cols,
            this.rows,
            this.config,
            options
        );

        if (res.improved) {
            this.wires = res.wires;
        }
        this.notify();
        return res;
    }

    async plateau() {
        this.gCancelRequested = false;
        const options = this.legacyOptions();
        const { optimizeBoard } = await legacyOptimizer();
        const res = await optimizeBoard(
            this.components,
            this.wires,
            this.cols,
            this.rows,
            options
        );

        if (res.improved) {
            this.wires = res.wires;
        }
        this.notify();
        return res;
    }

    async routeOnly() {
        this.gCancelRequested = false;
        // Parts stay put. Without hand-drawn wires, use the solver's negotiating router first:
        // the classic one lays nets one after another and walls itself in on a compact board
        // that Wire/Compact routed fine. It stays as the fallback (overlapping parts, a net the
        // strong one can't close, or hand-drawn wires to keep).
        if (!this.wires.some(w => w.manual)) {
            await new Promise(r => setTimeout(r, 0)); // let the busy state paint first
            const strong = routeFixed(this.components);
            if (strong) {
                this.wires = strong;
                this.notify();
                return scoreState(this.components, strong);
            }
        }
        const testWires = await route(
            this.components,
            this.cols,
            this.rows,
            (p, m) => this.onProgress?.(p * 100, m),
            () => this.gCancelRequested,
            this.wires
        );
        this.wires = testWires;
        this.notify();
        return scoreState(this.components, testWires);
    }

    // After a part's footprint was edited (e.g. a resistor made one hole longer): keep the board
    // and make it whole again. First just route what broke; if the part now overlaps another one or
    // its nets don't connect, try it one or two holes off and turned, nearest first, and keep the
    // first spot where everything is wired. Returns true if the board is fully wired again.
    async repairPart(id) {
        const comp = this.components.find(c => c.id === id);
        if (!comp) return false;
        const complete = () => { const nc = netCompletion(this.components, this.wires); return nc.done === nc.total; };
        const overlaps = () => anyOverlap(comp, this.components);
        const start = { ox: comp.ox, oy: comp.oy, pins: comp.pins.map(p => ({ ...p })), w: comp.w, h: comp.h, edge: comp.edge };
        // nothing broke on this part (a new picture, a renamed pin): keep the wiring as it is
        // (only its own nets count: a net left open elsewhere is no reason to re-route)
        const own = netCompletion(this.components, this.wires, new Set(comp.pins.map(p => p.net).filter(Boolean)));
        if (!overlaps() && own.done === own.total) return true;
        const startWires = this.wires;
        const restore = () => { Object.assign(comp, { ox: start.ox, oy: start.oy, w: start.w, h: start.h, pins: start.pins.map(p => ({ ...p })) }); if (start.edge !== undefined) comp.edge = start.edge; this.wires = startWires; };
        const shifts = [];
        for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) shifts.push([dx, dy]);
        shifts.sort((a, b) => Math.abs(a[0]) + Math.abs(a[1]) - Math.abs(b[0]) - Math.abs(b[1]));
        for (const turns of [0, 2, 1, 3]) {
            for (const [dx, dy] of shifts) {
                restore();
                for (let t = 0; t < turns; t++) rotateComp90InPlace(comp);
                // turning keeps the part's centre
                const cx = start.ox + Math.floor((start.w - comp.w) / 2), cy = start.oy + Math.floor((start.h - comp.h) / 2);
                moveComp(comp, cx + dx, cy + dy);
                if (overlaps()) continue;
                const w = routeFixed(this.components);
                if (w) this.wires = w;
                if (w && complete()) { this.components = [...this.components]; this.changed(); return true; }
            }
        }
        restore();
        await this.routeOnly();
        return complete();
    }

    async route() {
        this.gCancelRequested = false;
        this.onStatusUpdate?.({ title: 'Rerouting...', isProcessing: true });
        const manualOnly = this.wires.filter(w => w.manual);
        const res = await route(
            this.components,
            this.cols,
            this.rows,
            (p, m) => this.onProgress?.(p * 100, m),
            () => this.gCancelRequested,
            manualOnly
        );
        this.wires = res;
        this.onStatusUpdate?.({ isProcessing: false });
        this.notify();
        return res;
    }

    async placeAndRoute(compDefs) {
        if (!compDefs || compDefs.length === 0) {
            return;
        }

        this.gCancelRequested = false;
        const maxAttempts = 100;
        let bestWires = null;
        let bestComps = null;
        let bestCompletion = 0;

        this.onStatusUpdate?.({ title: 'Initializing...' });
        this.onProgress?.(0, 'Starting placement...');

        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            if (this.gCancelRequested) break;

            this.onStatusUpdate?.({ title: `Attempt ${attempt}/${maxAttempts}` });

            // 1. Initial random placement centered around 0,0
            const currentComponents = placeInitial(compDefs, 0, 0);
            recenterComponents(currentComponents, null);

            // 2. Simulated Annealing
            await anneal(currentComponents, this.cols, this.rows, (p, s) => {
                recenterComponents(currentComponents, null);
                this.onProgress?.(p * 100, `[${attempt}/${maxAttempts}] SA — ${s}`);
            }, () => this.gCancelRequested);

            if (this.gCancelRequested) break;

            // 3. Routing
            const candidateWires = await route(
                currentComponents, this.cols, this.rows,
                (p, s) => { this.onProgress?.(p * 100, `[${attempt}/${maxAttempts}] Route — ${s}`); },
                () => this.gCancelRequested
            );
            recenterComponents(currentComponents, candidateWires);

            const c = completion(candidateWires);
            if (c > bestCompletion) {
                bestCompletion = c;
                bestWires = candidateWires;
                bestComps = saveComps(currentComponents);

                // Push best so far to preview bar
                const hydratedComps = currentComponents.map(comp => ({
                    ...comp,
                    pins: comp.pins.map(p => ({ ...p, col: comp.ox + p.dCol, row: comp.oy + p.dRow }))
                }));
                this.onBestSnapshot?.({ components: hydratedComps, wires: candidateWires });
            }

            if (c === 1.0) break; // Found 100% solution
        }

        if (bestComps) {
            const startScore = scoreState(this.components, this.wires);
            this.components = placeInitial(compDefs, 0, 0); // Reset structure
            restoreComps(this.components, bestComps);
            this.wires = bestWires;

            this.notify();
            const finalScore = scoreState(this.components, this.wires);
            return { score: finalScore, startScore };
        }
        return null;
    }

    moveComponent(id, ox, oy) {
        const c = this.components.find(x => x.id === id);
        if (c) {
            moveComp(c, ox, oy);
            if (this.wires.length > 0) {
                this.updateIncrementalWires(c);
            }
            this.components = [...this.components];
            this.changed();
        }
    }

    /** Resistor colour rings: 4, 5 or 0 (off); only how the part is drawn. */
    setBands(id, n) {
        const c = this.components.find(x => x.id === id);
        if (!c || !isBands(n)) return;
        c.bands = n;
        this.components = [...this.components];
        this.changed();
    }

    rotateComponent(id) {
        const c = this.components.find(x => x.id === id);
        if (c) {
            rotateComp90InPlace(c);
            if (this.wires.length > 0) {
                this.updateIncrementalWires(c);
            }
            this.components = [...this.components];
            this.changed();
        }
    }

    updateIncrementalWires(movedComp) {
        const { wires } = incrementalReroute(this.components, this.wires, movedComp);
        this.wires = wires;
    }

    async previewManualRoute(startPin, currentPos, targetNet = null) {
        // Fast A* for single path
        const { minCol, maxCol, minRow, maxRow } = calculateComponentBounds(this.components);
        const pad = 15;
        const gridMinC = Math.min(minCol - pad, startPin.pin.col, currentPos.col);
        const gridMinR = Math.min(minRow - pad, startPin.pin.row, currentPos.row);
        const gridCols = Math.max(maxCol - minCol + pad * 2, Math.abs(currentPos.col - gridMinC) + pad, Math.abs(startPin.pin.col - gridMinC) + pad);
        const gridRows = Math.max(maxRow - minRow + pad * 2, Math.abs(currentPos.row - gridMinR) + pad, Math.abs(startPin.pin.row - gridMinR) + pad);

        const grid = new Grid(gridCols, gridRows, gridMinC, gridMinR);
        this.components.forEach(c => grid.registerComp(c));

        const startNet = startPin.pin.net;
        const startIndices = new Set([grid.idx(startPin.pin.col, startPin.pin.row)]);
        const targetIndices = [grid.idx(currentPos.col, currentPos.row)];

        this.wires.forEach(w => {
            if (!w.failed && w.path) {
                const isStartNet = startNet && w.net === startNet;
                const isTargetNet = targetNet && w.net === targetNet;

                if (isStartNet || isTargetNet) {
                    // Same net: don't block. Also add as valid start/end points
                    w.path.forEach(pt => {
                        if (grid.inBounds(pt.col, pt.row)) {
                            const kidx = grid.idx(pt.col, pt.row);
                            if (isStartNet) startIndices.add(kidx);
                            if (isTargetNet) targetIndices.push(kidx);
                        }
                    });
                } else {
                    // every cell, ends included: box-solver wires end at branch points and jumper legs
                    w.path.forEach(pt => grid.set(pt.col, pt.row, BLOCKED_WIRE));
                }
            }
        });

        // the hole under the mouse wins a tie: a target net's other holes are only taken when they are closer
        const res = grid.astarMultiTarget(startIndices, targetIndices, true, targetIndices[0]);
        return res ? res.path : null;
    }

    initializeBoard(compDefs) {
        this.components = placeInitial(compDefs, 0, 0);
        this.wires = [];
        this.changed(); // a new board: the UI drops anything tied to the old one (result card)
    }

    mergeBoard(compDefs) {
        if (!compDefs || compDefs.length === 0) {
            this.components = [];
            this.wires = [];
            this.changed();
            return;
        }

        const newIDs = new Set(compDefs.map(d => d.id));
        const oldIDs = new Set(this.components.map(c => c.id));

        const missingOld = [...oldIDs].filter(id => !newIDs.has(id));
        const addedNew = [...newIDs].filter(id => !oldIDs.has(id));

        const renameMap = new Map();
        if (missingOld.length === 1 && addedNew.length === 1) {
            renameMap.set(addedNew[0], missingOld[0]); // map newID -> oldID
        }

        // 1. Remove missing components that aren't renames
        const renamedOld = new Set(renameMap.values());
        for (const id of missingOld) {
            if (!renamedOld.has(id)) {
                this.deleteComponent(id);
            }
        }

        // 2. Add / Update components
        compDefs.forEach(def => {
            const searchId = renameMap.get(def.id) || def.id;
            const oldComp = this.components.find(c => c.id === searchId);
            if (!oldComp) {
                // Add new
                // fully right of the board, not at (cols, rows): coordinates stay near the origin with no overlap
                let x = 0, y = 0;
                if (this.components.length) {
                    const b = calculateComponentBounds(this.components);
                    x = b.maxCol + 3; y = Math.round((b.minRow + b.maxRow - def.h) / 2);
                }
                this.components.push(makeComp(def, x, y));
            } else {
                // Update in-place
                oldComp.id = def.id; // Apply rename if occurred
                oldComp.name = def.name;
                oldComp.value = def.value;
                oldComp.color = def.color;
                delete oldComp.swap; delete oldComp.edge; delete oldComp.bands; delete oldComp.placeholder;
                Object.assign(oldComp, compOptions(def));

                const incomingPins = def.offsets.map((off, idx) => ({
                    dCol: off[0],
                    dRow: off[1],
                    net: def.pinNets[idx],
                    lbl: def.pinLbls[idx]
                }));

                const oldPinsMap = new Map();
                oldComp.pins.forEach(p => oldPinsMap.set(`${p.dCol},${p.dRow}`, p));

                const dimensionsChanged = (oldComp.w !== def.w || oldComp.h !== def.h);
                if (dimensionsChanged) {
                    oldComp.w = def.w;
                    oldComp.h = def.h;
                }

                // Detect topological changes
                const changedCoords = new Set();
                const incomingKeys = new Set();
                incomingPins.forEach(inp => {
                    const key = `${inp.dCol},${inp.dRow}`;
                    incomingKeys.add(key);
                    const oldP = oldPinsMap.get(key);
                    if (!oldP || oldP.net !== inp.net || oldP.lbl !== inp.lbl) {
                        changedCoords.add(key);
                    }
                });
                oldPinsMap.forEach((oldP, key) => {
                    if (!incomingKeys.has(key)) changedCoords.add(key);
                });

                if (changedCoords.size > 0 || dimensionsChanged) {
                    oldComp.pins = incomingPins.map(inp => ({
                        col: oldComp.ox + inp.dCol,
                        row: oldComp.oy + inp.dRow,
                        dCol: inp.dCol,
                        dRow: inp.dRow,
                        net: inp.net,
                        lbl: inp.lbl
                    }));

                    // Rip-up wires attached to shifted/changed pins
                    const oldAbsSet = new Set([...changedCoords].map(key => {
                        const [dc, dr] = key.split(',').map(Number);
                        return `${oldComp.ox + dc},${oldComp.oy + dr}`;
                    }));
                    this.wires = failWiresAt(this.wires, oldAbsSet);
                }
            }
        });

        // Cleanup orphaned wires
        const counts = netPinCounts(this.components);
        this.wires = this.wires.filter(w => (counts.get(w.net) || 0) >= 2);

        // Cleanup wires ending where no pin of that net is any more
        const pinNets = new Set();
        for (const c of this.components) for (const p of c.pins) if (p.net) pinNets.add(`${p.net}|${p.col},${p.row}`);
        this.wires = this.wires.filter(w => {
            if (!w.path?.length) return false;
            if (!w.failed) return true;
            const a = w.path[0], b = w.path[w.path.length - 1];
            return pinNets.has(`${w.net}|${a.col},${a.row}`) && pinNets.has(`${w.net}|${b.col},${b.row}`);
        });

        this.changed();
    }

    deleteComponent(id) {
        // Collect all nets associated with the component being deleted
        const comp = this.components.find(c => c.id === id);
        const affectedNets = new Set();
        if (comp && Array.isArray(comp.pins)) {
            comp.pins.forEach(p => {
                if (p && p.net) {
                    affectedNets.add(p.net);
                }
            });
        }

        // Remove the component itself
        this.components = this.components.filter(c => c.id !== id);

        // For nets touched by this component, remove wires if the net
        // no longer has at least two pins remaining on the board.
        if (affectedNets.size > 0) {
            // Drop wires whose nets have fewer than 2 remaining pins
            const counts = netPinCounts(this.components);
            this.wires = this.wires.filter(w => !w || w.net == null || !affectedNets.has(w.net) || (counts.get(w.net) || 0) >= 2);

            // For nets that still exist, rip up wires that end where the deleted pins were
            this.wires = failWiresAt(this.wires, new Set(comp.pins.map(p => `${p.col},${p.row}`)), affectedNets);
        }
        this.changed();
    }

    deleteWire(net) {
        this.wires = this.wires.filter(w => w.net !== net);
        this.changed();
    }

    updatePinNet(compId, pinIdx, net) {
        const c = this.components.find(x => x.id === compId);
        if (c && c.pins[pinIdx]) {
            c.pins[pinIdx].net = net;
            this.changed();
        }
    }

    addManualWire(net, path) {
        this.wires.push({ net, path, failed: false, manual: true });
        this.changed();
    }

    mergeNets(oldNet, newNet) {
        if (!oldNet || !newNet || oldNet === newNet) return;
        // Update pins
        this.components.forEach(c => {
            c.pins.forEach(p => {
                if (p.net === oldNet) p.net = newNet;
            });
        });
        // Update wires
        this.wires.forEach(w => {
            if (w.net === oldNet) w.net = newNet;
        });
        this.changed();
    }
}
