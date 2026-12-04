import React, { useMemo, useEffect, useLayoutEffect, useRef } from 'react';
import { MOBILE_MQ, LANDSCAPE_MQ, PORTRAIT_MQ } from '../mobile.js';
import { generatePrunedSVG } from '../engine/render-utils.js';

export function ProcessingBar({ status, bestSnapshot, onGoodEnough }) {
  const active = !!status.isProcessing || !!status.results;
  const results = status.results;

  useEffect(() => {
    if (!active || results) return;
    const onKey = (e) => { if (e.key === 'Escape') onGoodEnough(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onGoodEnough, active, results]);

  // Phones: the bar is as tall as its content; the canvas controls read that height from --pb-h.
  const barRef = useRef(null);
  useLayoutEffect(() => {
    const el = barRef.current, host = el?.parentElement;
    if (!el || !host) return;
    const set = () => host.style.setProperty('--pb-h', `${el.offsetHeight}px`);
    set();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(set) : null;
    ro?.observe(el);
    return () => { ro?.disconnect(); host.style.removeProperty('--pb-h'); };
  }, []);

  const preview = useMemo(() => {
    if (!bestSnapshot?.components?.length) return null;
    return generatePrunedSVG({
      components: bestSnapshot.components,
      wires: bestSnapshot.wires,
      side: 'top',
      padding: 3
    });
  }, [bestSnapshot]);

  const renderMetrics = (s) => {
    if (!s || typeof s !== 'object') return null;
    return (
      <div className="active-metrics">
        <div className="res-item">
          <div className="res-label">Board area</div>
          <div className="res-val small">{s.width}×{s.height} ({s.area})</div>
        </div>
        <div className="res-item wide">
          <div className="res-label">Wire length</div>
          <div className="res-val small">{s.wl} holes</div>
        </div>
      </div>
    );
  };

  // "Compacting: best 6×10 = 60 holes": the best gets a line of its own on phones upright
  const titleParts = (t) => {
    const m = /^(.*?):\s+best\s+(.+)$/.exec(t);
    return m ? <><span className="pb-head">{m[1]}<span className="pb-colon">:</span></span> <span className="pb-best">best {m[2]}</span></> : t;
  };

  const isShown = active || !!results;
  const improved = results?.improved;

  return (
    <div id="proc-bar" ref={barRef} className={`${results ? "results" : ""} ${isShown ? "shown" : ""} ${status.mode === 'compact' ? "mode-compact" : status.mode === 'wire' ? "mode-wire" : ""} ${status.best?.optimal ? "perfect" : ""}`}>
      <div className="pb-content-wrap">
        <div className="pb-left">
          {results ? (
            <>
              <div className={`pb-title ${improved ? 'success' : ''}`}>
                {results.title || (improved ? "Optimization Successful" : "No Improvement Found")}
              </div>
              <div className="res-grid">
                <div className="res-item">
                  <div className="res-label">Footprint</div>
                  <div className="res-val">
                    {results.startScore.area > results.score.area
                      ? `-${Math.round((results.startScore.area - results.score.area) / results.startScore.area * 100)}%`
                      : 'Optimal'}
                  </div>
                  <div className="res-sub">{results.startScore.width}×{results.startScore.height} → {results.score.width}×{results.score.height}</div>
                </div>
                <div className="res-item">
                  <div className="res-label">Wire length</div>
                  <div className="res-val">
                    {results.startScore.wl > results.score.wl
                      ? `-${Math.round((results.startScore.wl - results.score.wl) / results.startScore.wl * 100)}%`
                      : 'Optimal'}
                  </div>
                  <div className="res-sub">{results.startScore.wl} → {results.score.wl} holes</div>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="pb-title">{titleParts(status.title || 'Processing...')}</div>
              {renderMetrics(status.best)}
              {/* Before the first layout there is nothing to measure progress against; after it, the
                  bar fills up as time passes without an improvement and the search stops when full. */}
              <div className={`pb-track ${status.progress == null ? 'indeterminate' : ''}`}>
                <div className="pb-fill" style={status.progress == null ? undefined : { width: `${status.progress}%` }} />
              </div>
              {status.detail && <div className="pb-detail">{status.detail}</div>}
              {/* the red rings on the board (phone upright only, see CSS): what they mean */}
              {bestSnapshot && <div className="pb-legend"><span className="pb-legend-dot" aria-hidden="true" />Red rings: spots the solver is still sorting out</div>}
              <button className="pb-btn-glass" onClick={onGoodEnough} disabled={status.isProcessing && !bestSnapshot}>
                <span className="pb-btn-long">Apply current best</span><span className="pb-btn-short">Use best</span>
              </button>
            </>
          )}
        </div>

        {preview && (
          <div className="pb-preview">
            <div className="pb-preview-label">{results ? "Final design" : "Current best"}</div>
            <div className={`pb-preview-wrap ${results && improved ? 'success' : ''}`}>
              <svg viewBox={`-30 0 ${preview.W + 60} ${preview.H}`} style={{ height: '100%', maxWidth: '100%', display: 'block', overflow: 'visible' }}>
                <g dangerouslySetInnerHTML={{ __html: preview.inner }} />
              </svg>
            </div>
          </div>
        )}
      </div>

      <style dangerouslySetInnerHTML={{
        __html: `
        #proc-bar {
          position: absolute;
          bottom: 0;
          left: 0;
          right: 0;
          display: flex;
          align-items: center;
          padding: 0 40px;
          background: var(--glass-bg);
          backdrop-filter: blur(20px);
          border-top: 2px solid var(--acc);
          height: 240px;
          box-shadow: 0 -10px 40px rgba(0,0,0,0.4);
          z-index: 100;
          transition: transform 0.4s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.3s ease;
          transform: translateY(100%);
          opacity: 0;
          pointer-events: none;
        }
        #proc-bar.shown {
          transform: translateY(0);
          opacity: 1;
          pointer-events: auto;
        }
        .pb-content-wrap {
          display: flex;
          align-items: center;
          gap: 48px;
          width: 100%;
          height: 100%;
          max-width: 1200px;
          margin: 0 auto;
        }
        .pb-left {
          display: flex;
          flex-direction: column;
          gap: 12px;
          flex: 1;
          min-width: 0;
        }
        .active-metrics {
          display: flex;
          gap: 32px;
          padding: 8px 0;
        }
        .pb-track {
          height: 12px;
          background: rgba(0,0,0,0.3);
          border-radius: 100px;
          overflow: hidden;
          border: 1px solid var(--border);
          position: relative;
          margin-top: 4px;
        }
        .pb-fill {
          height: 100%;
          background: var(--acc);
          transition: width 0.15s cubic-bezier(0.1, 0, 0, 1);
        }
        .pb-track.indeterminate .pb-fill {
          width: 30%;
          transition: none;
          animation: pb-sweep 1.2s ease-in-out infinite;
        }
        @keyframes pb-sweep { 0% { transform: translateX(-100%); } 100% { transform: translateX(340%); } }
        .pb-detail { font-size: var(--fs-xs); color: var(--txt1); margin-top: 6px; }
        .pb-title {

          font-size: var(--fs-18);
          color: var(--txt0);
          font-weight: 600;
          white-space: nowrap;
          letter-spacing: -0.02em;
          flex-shrink: 0;
        }
        .res-grid { 
          display: flex; 
          gap: 40px; 
          flex: 1;
        }
        .res-item { 
          display: flex; 
          flex-direction: column; 
          gap: 2px;
          flex-shrink: 0;
        }
        .res-item.wide {
          width: 180px;
        }
        .res-label { 
          font-size: var(--fs-12); 
          color: var(--txt1); 
          font-weight: 600; 
          white-space: nowrap;
        }
        .res-val { 
          font-size: 1.8rem; 
          font-weight: 600; 
          color: #fff; 
          font-family: 'Outfit', sans-serif; 
          line-height: 1; 
          font-variant-numeric: tabular-nums;
        }
        .res-val.small { 
          font-size: 1.4rem; 
          color: #fff;
          font-family: 'Outfit', sans-serif; 
        }
        .res-sub { 
          font-size: var(--fs-11); 
          color: var(--txt1); 
          font-family: 'Consolas', monospace; 
          opacity: 0.7; 
          white-space: nowrap;
        }
        .pb-btn-glass {
          width: fit-content;
          min-width: 140px;
          height: 38px;
          padding: 0 24px;
          background: var(--acc-subtle);
          border: 1px solid var(--ui-primary-border);
          color: var(--ui-primary-hover);
          border-radius: var(--radius-md);

          font-weight: 600;
          font-size: var(--fs-15);
          cursor: pointer;
          backdrop-filter: blur(8px);
          transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease, opacity 0.14s ease, box-shadow 0.14s ease, transform 0.14s ease;
          margin-top: 8px;
          display: flex;
          align-items: center;
          justify-content: center;
          box-shadow: 0 4px 15px rgba(0,0,0,0.2);
        }
        .pb-btn-glass:hover {
          background: var(--ui-primary);
          color: var(--ui-primary-text);
          transform: translateY(-1px);
        }
        .pb-btn-glass:active {
          transform: translateY(0);
          background: var(--ui-primary-active);
        }
        .pb-esc {
          font-size: var(--fs-11);
          opacity: 0.6;
          margin-left: 10px;
          background: rgba(0,0,0,0.2);
          padding: 2px 6px;
          border-radius: 4px;
          color: #fff;
          border: 1px solid rgba(255,255,255,0.1);
        }
        .pb-preview {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 12px;
          flex-shrink: 0;
          width: 300px; /* Slightly wider */
        }
        .pb-preview-label {

          font-size: var(--fs-12);
          color: var(--txt1);
          font-weight: 600;
        }
        .pb-preview-wrap {
          height: 180px;
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: background-color 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;
          position: relative;
        }
        .pb-preview-wrap.success {
        }
        /* Compact: the purple of its step in the top bar; gold once the board is provably perfect */
                                        #proc-bar.perfect { border-top-color: var(--acc); }
        #proc-bar.perfect .pb-title { color: var(--acc-hover); }
        /* Wire runs in its step colour (green), like its result card */
        #proc-bar.mode-wire {
          --acc: var(--step-wire); --acc-hover: var(--step-wire); --acc-subtle: rgba(63, 185, 80, 0.14);
          --ui-primary: #238636; --ui-primary-hover: var(--step-wire); --ui-primary-active: #1f7a30;
          --ui-primary-border: rgba(63, 185, 80, 0.45); --ui-primary-text: #fff;
        }
        /* Compact runs in its step colour (purple), like its result card */
        #proc-bar.mode-compact {
          --acc: var(--step-compact); --acc-hover: var(--step-compact); --acc-subtle: rgba(163, 113, 247, 0.14);
          --ui-primary: var(--ui-purple); --ui-primary-hover: var(--step-compact); --ui-primary-active: var(--ui-purple-active);
          --ui-primary-border: rgba(163, 113, 247, 0.45); --ui-primary-text: var(--ui-purple-text);
        }
        #proc-bar.results { border-top-color: var(--acc); background: var(--bg2); }

        @media ${MOBILE_MQ} {
          /* as tall as its content, opaque enough to read over the board, clear of the home indicator */
          #proc-bar {
            height: auto;
            padding: 10px 14px calc(12px + env(safe-area-inset-bottom, 0px));
            bottom: 0;
            border-top-width: 1px;
            background: rgba(13, 17, 23, 0.96);
          }
          .pb-content-wrap {
            gap: 10px;
            flex-direction: column;
            align-items: stretch;
            height: auto;
          }
          .pb-preview {
            display: none !important;
          }
          .pb-left {
            gap: 6px;
          }
          .pb-title {
            font-size: var(--fs-15);
            white-space: normal;
            line-height: 1.25;
          }
          .active-metrics {
            gap: 16px;
            padding: 2px 0;
          }
          .res-item.wide { width: auto; }
          .pb-track { height: 10px; }
          .pb-detail { margin-top: 2px; line-height: 1.4; }
          .pb-btn-glass {
            width: 100%;
            min-height: 44px;
            margin-top: 4px;
          }
          .res-grid {
            gap: 12px;
          }
          .res-val {
            font-size: 1.25rem;
          }
          .res-val.small {
            font-size: 1.1rem;
          }
        }
        .pb-btn-short { display: none; }
        .pb-legend { display: none; }
        /* Phone upright: a slim panel at the bottom (the Parts/Inspector tabs step aside during a
           run): title and the stop
           button in one row, the numbers small below, the bar, one line of detail */
        @media ${PORTRAIT_MQ} {
          /* phone upright: one column (title, the best on its own line, wire length, bar, note,
             legend, button); the picture of the best sits at the right of the first lines */
          #proc-bar { padding: 12px 16px calc(12px + var(--sab, 0px)); border-radius: 14px 14px 0 0; border: 1px solid var(--border2); border-top: 1px solid var(--acc); box-shadow: 0 -6px 20px rgba(0,0,0,.45); }
          .pb-left { display: flex; flex-direction: column; gap: 8px; }
          .pb-left > .pb-title { font-size: 1.0625rem; line-height: 1.25; }
          .pb-title .pb-best { display: block; margin-top: 3px; font-size: var(--fs-15); font-weight: 600; color: var(--acc-hover, var(--acc)); }
          .pb-title .pb-best::first-letter { text-transform: uppercase; }
          .pb-title .pb-colon { display: none; }
          /* the current best: a real picture (about 112 x 96) in a little frame, no label */
          #proc-bar .pb-preview { display: flex !important; position: absolute; top: 12px; right: 16px; width: 112px; gap: 0; }
          #proc-bar .pb-preview-label { display: none; }
          #proc-bar .pb-preview-wrap { height: 96px; padding: 3px; box-sizing: border-box; border-radius: 8px; background: rgba(0,0,0,.28); border: 1px solid var(--border); }
          #proc-bar:has(.pb-preview) .pb-left > .pb-title { padding-right: 124px; min-height: 54px; }
          #proc-bar:has(.pb-preview) .pb-left > .active-metrics { padding-right: 124px; min-height: 30px; align-items: flex-end; }
          .pb-left:has(.pb-best) .active-metrics .res-item:first-child { display: none; }
          .active-metrics { gap: 18px; padding: 0; flex-wrap: wrap; }
          .active-metrics .res-item { flex-direction: row; align-items: baseline; gap: 6px; }
          .res-label { font-size: var(--fs-13); margin: 0; }
          .res-val, .res-val.small { font-size: var(--fs-15); }
          .pb-track { height: 6px; margin-top: 2px; }
          .pb-detail { margin: 0; font-size: var(--fs-13); line-height: 1.35; white-space: normal; color: color-mix(in srgb, var(--txt0), var(--txt1) 25%); }
          .pb-legend { display: flex; align-items: center; gap: 7px; margin: -2px 0 0; font-size: var(--fs-12); line-height: 1.3; color: var(--txt1); }
          .pb-legend-dot { flex-shrink: 0; width: 11px; height: 11px; border-radius: 50%; border: 2px solid #ef5350; box-sizing: border-box; }
          /* the stop button is a quiet outline, not the loudest thing on the panel */
          .pb-left > .pb-btn-glass { order: 99; width: 100%; min-height: 38px; height: 38px; margin: 4px 0 0; font-size: var(--fs-14, 14px); background: transparent; box-shadow: none; color: var(--acc-hover, var(--acc)); border-color: color-mix(in srgb, var(--acc), transparent 50%); }
          .res-grid { gap: 10px; }
          #proc-bar.results .res-val { font-size: 1.05rem; }
        }
        /* Phone sideways: numbers and progress on the left, the stop button beside them */
        @media ${LANDSCAPE_MQ} {
          #proc-bar { padding: 8px max(14px, env(safe-area-inset-right)) calc(8px + env(safe-area-inset-bottom, 0px)) max(14px, env(safe-area-inset-left)); }
          .pb-left {
            display: grid;
            grid-template-columns: minmax(0, 1fr) 200px;
            column-gap: 16px;
            row-gap: 4px;
            align-items: center;
          }
          .pb-left > :not(.pb-btn-glass) { grid-column: 1; }
          .pb-left .pb-btn-glass { grid-column: 2; grid-row: 1 / span 4; margin-top: 0; }
          .pb-title { font-size: var(--fs-15); }
          .active-metrics { padding: 0; }
          .pb-detail { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        }
      `}} />
    </div>
  );
}
