// An example's finished layout (examples.json `preview`, the best the benchmark found) as engine
// components + wires: used on a first visit, so the board opens wired and compact instead of empty.
import { processTemplate } from './engine/templates.js';
import { makeComp } from './engine/initial-placement.js';
import { rotateComp90InPlace, moveComp } from './engine/placer.js';

const pinKey = pins => pins.map(p => `${p.lbl}:${p.dCol},${p.dRow}`).sort().join(' ');

// null when the preview doesn't match the circuit (then load the bare example instead)
export function exampleLayout(ex) {
    if (!ex?.preview) return null;
    const comps = processTemplate(ex.circuit).map((d, i) => makeComp(d, 0, i * 20));
    for (const c of comps) {
        const best = ex.preview.components.find(k => k.id === c.id);
        if (!best) return null;
        const want = pinKey(best.pins);
        // the preview's orientation: one of 4 turns, possibly with the pin order reversed (interchangeable pins)
        let found = false;
        for (let flip = 0; flip < 2 && !found; flip++) {
            if (flip) {
                const offs = c.pins.map(q => [q.dCol, q.dRow]).reverse();
                c.pins.forEach((q, i) => { [q.dCol, q.dRow] = offs[i]; });
            }
            for (let t = 0; t < 4 && !found; t++) {
                if (pinKey(c.pins) === want) found = true;
                else rotateComp90InPlace(c);
            }
        }
        if (!found) return null;
        moveComp(c, best.ox, best.oy);
    }
    return { components: comps, wires: ex.preview.wires.map(w => ({ ...w, path: w.path.map(p => ({ ...p })) })) };
}
