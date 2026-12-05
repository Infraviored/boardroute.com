import React, { useMemo } from 'react';
import { MOBILE_MQ } from '../mobile.js';
import { PartActions } from './PartActions.jsx';
import { isResistor, bandsOf, parseOhms, ringsFor } from '../engine/resistor-code.js';
import { netColor, normalizeBoardView, computeBoardFrame } from '../engine/render-utils.js';
import {
  Settings2,
  Tag,
  Hash,
  MapPin,
  FlipHorizontal,
  ChevronDown,
  MousePointer2,
  Share2,
  Ruler,
  AlertTriangle,
  X
} from 'lucide-react';

const SECTIONS_KEY = 'pcb_rsb_sections';

// The board the layout has to fit on (Wire and Compact aim for it); same setting as in Export.
function BoardSizeRow({ view, setView, components, wires }) {
  const v = normalizeBoardView(view);
  const set = (patch) => setView(prev => normalizeBoardView({ ...prev, ...patch }));
  const sized = !!(v.boardCols || v.boardRows);
  const frame = sized && components.length ? computeBoardFrame(components, wires, v) : null;
  return (
    <div className="rs-board" title="The perfboard you have: Wire and Compact make the layout fit on it. Leave a side empty for any length.">
      <div className="rs-board-row">
        <span className="rs-board-l">Max size</span>
        <input type="number" min="1" max="500" inputMode="numeric" placeholder="no limit" aria-label="Board width in holes" value={v.boardCols ?? ''} onChange={e => set({ boardCols: e.target.value })} />
        <span className="rs-board-x">×</span>
        <input type="number" min="1" max="500" inputMode="numeric" placeholder="no limit" aria-label="Board height in holes" value={v.boardRows ?? ''} onChange={e => set({ boardRows: e.target.value })} />
        <span className="rs-board-unit">holes</span>
        {sized && <button type="button" className="rs-board-clear" onClick={() => set({ boardCols: null, boardRows: null })} aria-label="Any board size" title="Any board size"><X size={12} /></button>}
      </div>
      {frame && <div className="rs-board-row"><span className="rs-board-l" /><span className={`rs-board-fit ${frame.fits ? 'ok' : 'bad'}`}>{frame.fits ? 'layout fits' : `layout is ${frame.need.cols} × ${frame.need.rows}`}</span></div>}
    </div>
  );
}

// Resistor colour rings, switchable right where the selected part is shown: 5 / 4 / off.
function RingsRow({ comp, onSet }) {
  const n = bandsOf(comp);
  const ohms = parseOhms(comp.value);
  const coded = n && ohms !== null && !ringsFor(ohms, n);
  return (
    <div className="rs-rings">
      <div className="rs-rings-head">
        <span>Colour rings</span>
        <div className="rs-seg" role="group" aria-label="Colour rings">
          {[[5, '5'], [4, '4'], [0, 'Off']].map(([k, l]) => (
            <button key={k} type="button" className={n === k ? 'active' : ''} aria-pressed={n === k} onClick={() => onSet(k)}
              title={k === 5 ? '4 colour rings + tolerance (1 %)' : k === 4 ? '3 colour rings + tolerance (5 %)' : 'No rings on the board'}>{l}</button>
          ))}
        </div>
      </div>
      {ohms === null && n > 0 && <div className="rs-rings-hint">Value is not a resistance (10k, 4k7, 220)</div>}
      {coded && <div className="rs-rings-hint">{comp.value} needs {n === 4 ? '5' : 'other'} rings</div>}
    </div>
  );
}

export function SidebarRight({
  stats,
  selectedComp,
  nets,
  hoveredNet,
  setHoveredNet,
  selectedNet,
  setSelectedNet,
  activeNets = [],
  mobileOpen = false,
  onCloseDrawer,
  boardView = null,
  setBoardView = null,
  components = [],
  wires = [],
  onSetBands = null,
  onReplaceStandIn = null, // { library(id), photo(id), keep(id) } for a stand-in part
  onRotateComp = null, // Rotate / Edit / Delete buttons for the selected part (null while a run is busy)
  onEditComp = null,
  onDeleteComp = null,
  canRotate = true,
}) {
  // Which accordion sections are open. Component and Network also open on their own when
  // something gets selected.
  const [open, setOpen] = React.useState(() => {
    const defaults = { comp: true, nets: true, board: false, bottom: false };
    try {
      const saved = JSON.parse(localStorage.getItem(SECTIONS_KEY) || 'null');
      return saved && typeof saved === 'object' ? { ...defaults, ...saved } : defaults;
    } catch {
      return defaults;
    }
  });

  React.useEffect(() => {
    try { localStorage.setItem(SECTIONS_KEY, JSON.stringify(open)); } catch { /* storage unavailable */ }
  }, [open]);

  const toggle = (sec) => setOpen(prev => ({ ...prev, [sec]: !prev[sec] }));

  // Auto-open on a new selection.
  const selKey = selectedComp?.id ?? null;
  const prevSel = React.useRef({ comp: selKey, net: selectedNet });
  React.useEffect(() => {
    const openComp = Boolean(selKey && selKey !== prevSel.current.comp && !open.comp);
    const openNets = Boolean(selectedNet && selectedNet !== prevSel.current.net && !open.nets);
    prevSel.current = { comp: selKey, net: selectedNet };
    if (openComp || openNets) {
      setOpen(prev => ({ ...prev, ...(openComp ? { comp: true } : {}), ...(openNets ? { nets: true } : {}) }));
    }
  }, [selKey, selectedNet, open.comp, open.nets]);

  const netCount = Object.keys(nets).length;
  // who is on each net ("U1.5V, J2.1"): auto-made names like B1 say nothing, the pins do
  const members = useMemo(() => {
    void nets; // new on every board tick: pins are edited in place
    const m = {};
    for (const c of components) for (const p of c.pins) if (p.net) (m[p.net] ||= []).push(`${c.id}.${p.lbl}`);
    return m;
  }, [components, nets]);
  const done = stats.completion >= 100;
  // a net with a single pin connects nothing (typically left over after a part was changed)
  const lonely = Object.entries(nets).filter(([, pins]) => pins.length === 1).map(([name]) => name);

  return (
    <aside id="rsb" className={mobileOpen ? 'mobile-open' : ''}>
      <div className="mobile-sheet-head">
<div className="mobile-sheet-title">Inspector &amp; stats</div>
        <button type="button" className="mobile-sheet-close" onClick={onCloseDrawer} aria-label="Close drawer"><X size={18} /></button>
      </div>
      {/* Board stats: always visible, one compact block */}
      <div className="rs-stats" aria-label="Board stats">
        <div className="rs-stat-grid">
          <div className="rs-stat"><span className="rs-v">{stats.components}</span><span className="rs-l">Parts</span></div>
          <div className="rs-stat"><span className="rs-v">{stats.nets}</span><span className="rs-l">Connections</span></div>
          <div className="rs-stat"><span className="rs-v">{stats.footprint || '—'}</span><span className="rs-l">Holes</span></div>
          <div className="rs-stat"><span className="rs-v">{stats.wireLength || '—'}</span><span className="rs-l">Wire</span></div>
        </div>
        <div className="rs-progress" title="Share of connections that are wired">
          <div className="rs-progress-bar" style={{ width: `${stats.completion || 0}%`, background: done ? 'var(--grn-bright)' : 'var(--blu-bright)' }} />
        </div>
        <div className="rs-progress-row">
          <span>{stats.completion !== null ? (done ? 'All connections wired' : `${stats.completion}% wired`) : 'Not wired yet'}</span>
          {stats.jumpers > 0 && <span className="rs-jumpers">{stats.jumpers} jumper{stats.jumpers === 1 ? '' : 's'}</span>}
        </div>
        {lonely.length > 0 && (
          <div className="rs-lonely" title="Give another pin the same connection name, or remove the connection from that pin">
            <AlertTriangle size={13} /> <span>{lonely.join(', ')} {lonely.length === 1 ? 'has' : 'have'} only one pin, connected to nothing</span>
          </div>
        )}
        {setBoardView && <BoardSizeRow view={boardView} setView={setBoardView} components={components} wires={wires} />}
      </div>

      {/* Selected component */}
      <section className={`rs-sec ${open.comp ? 'open' : ''}`}>
        <button type="button" className="rs-head" onClick={() => toggle('comp')} aria-expanded={!!open.comp}>
          <MousePointer2 size={15} />
          <span className="rs-title">{selectedComp ? (selectedComp.name && selectedComp.name !== '?' ? selectedComp.name : 'Part') : 'Selected part'}</span>
          {selectedComp && <span className="rs-chip">{selectedComp.id}</span>}
          <ChevronDown size={14} className="rs-chev" />
        </button>

        {open.comp && (selectedComp ? (
          <div id="selInfo">
            {onRotateComp && onEditComp && onDeleteComp && (
              <PartActions variant="inspector" comp={selectedComp} onRotate={onRotateComp} onEdit={onEditComp} onDelete={onDeleteComp} canRotate={canRotate} />
            )}
            {selectedComp.placeholder && (
              <div className="rs-standin">
                <div className="rs-standin-head"><AlertTriangle size={13} /> <span>Stand-in — check pins. Not in any library, drawn as a plain pin header.</span></div>
                {onReplaceStandIn && (
                  <div className="rs-standin-btns" role="group" aria-label="Replace…">
                    <button type="button" onClick={() => onReplaceStandIn.library(selectedComp.id)} title="Search the library for the real part; connections move to the pins with the same name">Pick from library</button>
                    <button type="button" onClick={() => onReplaceStandIn.photo(selectedComp.id)} title="Pins and outline from a photo of the part">Footprint from a photo</button>
                    <button type="button" onClick={() => onReplaceStandIn.keep(selectedComp.id)} title="It is right as it is: remove the stand-in marking">Keep as pin header</button>
                  </div>
                )}
              </div>
            )}
            <div className="prop-list">
              <div className="prop-item">
                <Tag size={12} className="prop-icon" />
                <div className="prop-label">ID</div>
                <div className="prop-value">{selectedComp.id}</div>
              </div>
              <div className="prop-item">
                <Settings2 size={12} className="prop-icon" />
                <div className="prop-label">Name</div>
                <div className="prop-value">{selectedComp.name}</div>
              </div>
              <div className="prop-item">
                <Hash size={12} className="prop-icon" />
                <div className="prop-label">Value</div>
                <div className="prop-value">{selectedComp.value}</div>
              </div>
              {onSetBands && isResistor(selectedComp) && <RingsRow comp={selectedComp} onSet={n => onSetBands(selectedComp.id, n)} />}
              <div className="prop-item">
                <MapPin size={12} className="prop-icon" />
                <div className="prop-label">Origin</div>
                <div className="prop-value">({selectedComp.ox}, {selectedComp.oy})</div>
              </div>

              <div className="pin-list-header">Pins ({selectedComp.pins.length})</div>
              <div className="pin-list">
                {selectedComp.pins.map((p, i) => (
                  <div className="pin-row" key={i}>
                    <span className="pin-label" style={{ borderLeft: `2px solid ${netColor(p.net)}` }}>{p.lbl}</span>
                    <span className="pin-net">{p.net || '—'}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="rs-hint">Select a part on the board or in the Parts list to see its pins.</div>
        ))}
      </section>

      {/* Nets */}
      <section className={`rs-sec ${open.nets ? 'open' : ''}`}>
        <button type="button" className="rs-head" onClick={() => toggle('nets')} aria-expanded={!!open.nets}>
          <Share2 size={15} />
          <span className="rs-title">Connections</span>
          {selectedNet
            ? <span className="rs-chip" style={{ '--chip-color': netColor(selectedNet) }}>{selectedNet}</span>
            : <span className="rs-chip muted">{netCount}</span>}
          <ChevronDown size={14} className="rs-chev" />
        </button>

        {open.nets && (
          <div id="netPanel">
            {netCount === 0 && <div className="rs-hint">No connections yet.</div>}
            {Object.entries(nets).map(([name, pins]) => {
              const isMarked = activeNets.includes(name);
              return (
                <div
                  key={name}
                  className={`net-row ${hoveredNet === name ? 'hov' : ''} ${isMarked ? 'sel' : ''}`}
                  style={{ '--net-color': netColor(name) }}
                  onMouseEnter={() => setHoveredNet(name)}
                  onMouseLeave={() => setHoveredNet(null)}
                  onClick={() => setSelectedNet(selectedNet === name ? null : name)}
                >
                  <span className="net-dot" aria-hidden="true" />
                  <span className="net-text">
                    <span className="net-name">{name}</span>
                    {members[name] && <span className="net-members">{members[name].join(' · ')}</span>}
                  </span>
                  {pins.length === 1 && <span className="net-count lonely" title="Only one pin: connected to nothing">1 pin</span>}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <style dangerouslySetInnerHTML={{
        __html: `
        #rsb {
          width: var(--rsb-width);
          background: var(--bg2);
          border-left: 1px solid var(--border);
          display: flex;
          flex-direction: column;
          z-index: 10;
          min-width: 0;
          overflow-y: auto;
        }
        .sidebar-section {
          display: flex;
          flex-direction: column;
          padding: 4px 0;
        }
        .section-header {
           padding: 12px 12px 8px 16px;
           display: flex;
           align-items: center;
           gap: 10px;
           color: var(--txt0);
           user-select: none;
           cursor: default;
        }
.section-header h2 {
           font-size: var(--fs-lg);
           font-weight: 600;
           margin: 0;
           letter-spacing: -0.01em;
           color: var(--txt0);
        }
        .section-header svg:not(.toggle-icon-right) {
           color: var(--txt1);
           opacity: 0.6;
        }
.section-divider {
           height: 1px;
           background: linear-gradient(90deg, transparent, var(--border2), transparent);
           margin: 4px 12px 4px 16px;
           opacity: 0.3;
        }
        .lbody {
          padding: 0 12px 12px 16px;
          display: flex;
          flex-direction: column;
          min-width: 0;
        }
        .empty-state {
          padding: 20px;
          text-align: center;
          font-size: var(--fs-sm);
          color: var(--txt2);
          background: rgba(255,255,255,0.01);
          border-radius: 8px;
          border: 1px dashed var(--border);
        }

        /* --- Always-visible stats --- */
        .rs-stats {
          padding: 12px 12px 10px 14px;
          border-bottom: 1px solid var(--border);
          background: linear-gradient(180deg, rgba(255,255,255,0.015), transparent);
          flex-shrink: 0;
        }
        .rs-stat-grid {
          display: grid;
          /* Connections is the long word: its tile gets the room */
          grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.5fr) minmax(0, 1fr) minmax(0, 0.85fr);
          gap: 4px;
        }
        .rs-stat {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 1px;
          padding: 5px 2px;
          background: var(--bg3);
          border: 1px solid var(--border);
          border-radius: 6px;
          min-width: 0;
        }
        .rs-v {
          font-family: 'Outfit', sans-serif;
          font-size: var(--fs-md);
          font-weight: 600;
          color: var(--txt0);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          max-width: 100%;
        }
        .rs-l {
          font-size: var(--fs-12);
          color: var(--txt1);
          font-weight: 600;
        }
        .rs-progress {
          margin-top: 8px;
          height: 4px;
          border-radius: 2px;
          background: var(--bg0);
          overflow: hidden;
        }
        .rs-progress-bar { height: 100%; transition: width 0.3s ease; }
        .rs-progress-row {
          margin-top: 5px;
          display: flex;
          justify-content: space-between;
          gap: 8px;
          font-size: var(--fs-xs);
          color: var(--txt1);
          font-weight: 600;
        }
        .rs-jumpers { color: var(--blu-bright); }
        .rs-lonely { display: flex; gap: 6px; align-items: flex-start; margin-top: 8px; font-size: var(--fs-12); line-height: 1.35; color: var(--org); }
        .rs-standin { margin: 8px 12px 0; padding: 8px 10px; border: 1px dashed var(--org); border-radius: 8px; }
        .rs-standin-head { display: flex; gap: 6px; align-items: flex-start; font-size: var(--fs-12); line-height: 1.35; color: var(--org); }
        .rs-standin-head svg { flex: none; margin-top: 1px; }
        .rs-standin-btns { display: flex; flex-direction: column; gap: 4px; margin-top: 8px; }
        .rs-standin-btns button { text-align: left; padding: 6px 10px; font-size: var(--fs-12); font-weight: 600; background: var(--bg3, transparent); color: var(--txt0); border: 1px solid var(--border); border-radius: 6px; cursor: pointer; }
        .rs-standin-btns button:hover { border-color: var(--org); }
        .rs-lonely svg { flex: none; margin-top: 1px; }
        .rs-board { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; font-size: var(--fs-12); color: var(--txt2); }
        .rs-board-row { display: flex; align-items: center; gap: 5px; min-width: 0; }
        .rs-board-l { font-weight: 600; width: 58px; flex: none; }
        .rs-board-unit { margin-left: 2px; }
        .rs-board input { width: 58px; height: 24px; padding: 0 4px; text-align: center; background: var(--bg0); border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--txt0); font: inherit; font-size: var(--fs-12); -moz-appearance: textfield; flex: none; }
        .rs-board input::-webkit-outer-spin-button, .rs-board input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
        .rs-board input:focus { outline: none; border-color: var(--ui-accent-hover); }
        .rs-board-x { color: var(--txt2); }
        .rs-board-clear { width: 22px; height: 22px; display: grid; place-items: center; padding: 0; margin-left: auto; background: none; border: 0; color: var(--txt2); cursor: pointer; }
        .rs-board-fit { margin-left: 4px; font-weight: 600; white-space: nowrap; }
        .rs-board-fit.ok { color: var(--grn-bright); }
        .rs-board-fit.bad { color: var(--org); }
        .net-count.lonely { color: var(--org); }

        /* --- Accordion sections --- */
        .rs-sec { border-bottom: 1px solid var(--border); flex-shrink: 0; }
        .rs-head {
          width: 100%;
          display: flex;
          align-items: center;
          gap: 9px;
          padding: 10px 12px 10px 14px;
          background: none;
          border: none;
          color: var(--txt0);
          cursor: pointer;
          text-align: left;
          font: inherit;
        }
        .rs-head:hover { background: rgba(255,255,255,0.025); }
        .rs-head:focus-visible { outline: 2px solid var(--blu-bright); outline-offset: -2px; }
        .rs-head > svg:first-child { color: var(--txt1); opacity: 0.7; flex-shrink: 0; }
        .rs-sec.open .rs-head > svg:first-child { color: var(--blu-bright); opacity: 0.9; }
        .rs-title {

          font-size: var(--fs-md);
          font-weight: 600;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          min-width: 0;
        }
        .rs-chip {
          --chip-color: var(--blu-bright);
          margin-left: auto;
          font-family: 'Consolas', monospace;
          font-size: var(--fs-xs);
          font-weight: 600;
          color: var(--chip-color);
          background: color-mix(in srgb, var(--chip-color), transparent 88%);
          border: 1px solid color-mix(in srgb, var(--chip-color), transparent 65%);
          border-radius: 5px;
          padding: 1px 6px;
          max-width: 90px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          flex-shrink: 1;
        }
        .rs-chip.muted { color: var(--txt2); background: none; border-color: var(--border); font-family: inherit; }
        .rs-chev {
          flex-shrink: 0;
          color: var(--txt1);
          opacity: 0.4;
          transform: rotate(-90deg);
          transition: transform 0.25s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s;
        }
        .rs-title + .rs-chev { margin-left: auto; }
        .rs-sec.open .rs-chev { transform: none; opacity: 0.8; color: var(--blu-bright); }
        .rs-hint {
          padding: 0 14px 12px;
          font-size: var(--fs-sm);
          color: var(--txt1);
        }
        #netPanel .rs-hint { padding: 0 2px; }

.prop-list {
          padding: 8px 12px;
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .prop-item {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 6px 0;
          border-bottom: 1px solid var(--border);
          min-width: 0;
          overflow: hidden;
        }
        .rs-rings { padding: 6px 0; border-bottom: 1px solid var(--border); }
        .rs-rings-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: var(--fs-xs); color: var(--txt1); font-weight: 600; }
        .rs-seg { display: flex; gap: 2px; background: var(--bg0); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 2px; }
        .rs-seg button { background: none; border: 0; color: var(--txt1); font: inherit; font-size: var(--fs-xs); font-weight: 600; padding: 4px 10px; border-radius: var(--radius-sm); cursor: pointer; }
        .rs-seg button.active { background: var(--ui-accent); color: var(--acc-text); }
        .rs-rings-hint { margin-top: 4px; font-size: var(--fs-xs); color: var(--txt2); }
        .prop-icon { color: var(--txt2); flex-shrink: 0; }
        .prop-label { font-size: var(--fs-xs); color: var(--txt1); font-weight: 600; width: 45px; flex-shrink: 0; }
        .prop-value { 
          font-size: var(--fs-md); 
          color: var(--txt0); 
          font-family: 'Consolas', monospace; 
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }


        .pin-list-header {
           font-size: var(--fs-xs);
           font-weight: 600;
           color: var(--txt1);
           margin-top: 12px;
           margin-bottom: 4px;
        }
        .pin-list {
           display: grid;
           grid-template-columns: 1fr;
           gap: 2px;
           max-height: 200px;
           overflow-y: auto;
        }
        .pin-row {
           display: flex;
           justify-content: space-between;
           padding: 4px 8px;
           background: rgba(255,255,255,0.02);
           border-radius: 4px;
           font-size: var(--fs-sm);
        }
        .pin-label { color: var(--txt1); padding-left: 6px; }
        .pin-net { color: var(--txt0); font-family: 'Consolas', monospace; }

        #netPanel {
          padding: 8px 12px 16px 12px;
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .net-row {
          display: flex;
          align-items: center;
          padding: 6px 10px;
          gap: 10px;
          border: 1px solid var(--border);
          background: var(--ui-neutral);
          border-radius: var(--radius-md);
          transition: background-color 0.15s, border-color 0.15s;
          cursor: pointer;
          user-select: none;
        }
        .net-row:hover { 
          background: var(--ui-neutral-hover); 
          border-color: var(--border2);
        }
        .net-row.sel {
           background: var(--ui-neutral-hover);
           border-color: var(--net-color);
           box-shadow: 0 0 0 1px var(--net-color), 0 0 12px color-mix(in srgb, var(--net-color), transparent 60%);
        }
        .net-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
        .net-members { font-size: var(--fs-11); color: var(--txt2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .net-name {
          min-width: 0;
          font-size: var(--fs-md); 
          color: var(--txt0); 
          font-family: 'Consolas', monospace; 
          font-weight: 500; 
          text-transform: none;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .net-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--net-color); flex-shrink: 0; }
        .net-count { 
          font-size: var(--fs-xs); 
          font-weight: 500; 
          color: var(--txt2); 
          white-space: nowrap;
          flex-shrink: 0;
        }

        .mobile-sheet-head { display: none; }

        @media ${MOBILE_MQ} {
          .mobile-sheet-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 12px 16px 10px;
            position: sticky;
            top: 0;
            background: var(--bg2);
            z-index: 20;
            border-bottom: 1px solid var(--border);
          }
.mobile-sheet-title {

            font-size: var(--fs-15);
            font-weight: 600;
            color: var(--txt0);
          }
          .mobile-sheet-close {
            background: none;
            border: none;
            color: var(--txt1);
            width: 44px;
            height: 44px;
            display: flex;
            align-items: center;
            justify-content: center;
            border-radius: 6px;
            cursor: pointer;
          }
          .mobile-sheet-close:active {
            background: var(--bg4);
            color: var(--txt0);
          }
          .net-row {
            min-height: 44px;
            padding: 8px 12px;
          }
          .rs-head {
            min-height: 44px;
          }
          /* 44 px tap targets: colour rings, stand-in actions */
          .rs-seg button { min-height: 44px; padding: 4px 14px; }
          .rs-standin-btns button { min-height: 44px; padding: 8px 12px; font-size: var(--fs-13); }
          .rs-stat {
            padding: 8px 4px;
          }
        }
      `}} />
    </aside>
  );
}

