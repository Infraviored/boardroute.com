import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { MOBILE_MQ, LANDSCAPE_MQ, PORTRAIT_MQ } from '../mobile.js';
import { X, Link2, Check, Download, Minimize2, CircleCheck, Trophy } from 'lucide-react';

// Floating summary after a Wire/Compact run: footprint, wire length, jumpers, change vs. the
// start, and the natural next steps. Sits over the bottom of the canvas without blocking it.
export function ResultCard({ result, onClose, onCompact, onExport, onShare }) {
  const [share, setShare] = useState({ state: 'idle', url: '' }); // idle | busy | copied | manual
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  // Phones: the canvas controls move up above the card; they read its height from --rc-h.
  // A narrow canvas (small window, embed) gets the short card: one row of buttons.
  const cardRef = useRef(null);
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const el = cardRef.current, host = el?.parentElement;
    if (!el || !host) return;
    const set = () => { host.style.setProperty('--rc-h', `${el.offsetHeight}px`); setNarrow(host.clientWidth < 520); };
    set();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(set) : null;
    ro?.observe(el); ro?.observe(host);
    return () => { ro?.disconnect(); host.style.removeProperty('--rc-h'); };
  }, [result]);

  if (!result) return null;
  const { mode, width, height, start, optimal, bound } = result;
  const isCompact = mode === 'compact' || optimal;

  // Compact: how much smaller than the board it started from
  let pct = null;
  if (mode === 'compact' && start?.area) pct = Math.round((start.area - result.area) / start.area * 100);
  const shrunk = pct != null && pct > 0;

  const title = optimal ? 'Perfect' : mode === 'compact' ? 'Compacted' : 'Wired';
  const sizeLine = shrunk ? `${width} × ${height} holes, was ${start.width} × ${start.height}` : `${width} × ${height} holes`;
  const subLine = optimal ? 'Smallest possible board, proven'
    : mode === 'compact' ? (shrunk ? `No board can be smaller than ${bound} holes` : `No smaller layout this run · minimum ${bound} holes`)
    : 'Every net is connected';

  // before/after sketch to scale: the old board dashed, the new one filled
  const sketch = shrunk && (() => {
    const W = Math.max(start.width, width), H = Math.max(start.height, height), k = 44 / Math.max(W, H);
    return (
      <svg className="rc-sketch" width={W * k + 2} height={H * k + 2} viewBox={`-1 -1 ${W * k + 2} ${H * k + 2}`} aria-hidden="true">
        <rect x="0" y="0" width={start.width * k} height={start.height * k} rx="2" className="rc-sk-old" />
        <rect x="0" y="0" width={width * k} height={height * k} rx="2" className="rc-sk-new" />
      </svg>
    );
  })();

  const handleShare = async () => {
    setShare({ state: 'busy', url: '' });
    let url = '';
    try {
      url = await onShare();
      await navigator.clipboard.writeText(url);
      setShare({ state: 'copied', url });
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setShare(s => (s.state === 'copied' ? { state: 'idle', url: '' } : s)), 2200);
    } catch (e) {
      // No clipboard access (insecure origin, denied permission): show the link to copy by hand.
      console.warn('share link', e);
      setShare({ state: url ? 'manual' : 'idle', url });
    }
  };

  const shareLabel = share.state === 'copied' ? 'Copied' : share.state === 'busy' ? 'Creating…' : 'Share link';

  return (
    <div ref={cardRef} className={`result-card ${isCompact ? 'is-compact' : ''} ${narrow ? 'narrow' : ''}`} role="status" aria-live="polite">
      <div className="rc-head">
        {optimal ? <Trophy size={15} className="rc-ok" aria-hidden="true" /> : <CircleCheck size={15} className="rc-ok" aria-hidden="true" />}
        <span className="rc-title">{title}</span>
        <button className="rc-close" onClick={onClose} aria-label="Close result"><X size={15} /></button>
      </div>

      <div className="rc-body">
        {shrunk && <div className="rc-big">−{pct}%</div>}
        <div className="rc-lines">
          <div className="rc-size">{sizeLine}</div>
          <div className="rc-sub">{subLine}</div>
        </div>
        {sketch}
      </div>

      {share.state === 'manual' && (
        <input className="rc-link" readOnly value={share.url} onFocus={e => e.target.select()} autoFocus aria-label="Share link" />
      )}

      <div className="rc-actions">
        {!optimal && (
          <button className={`rc-btn compact ${mode === 'compact' ? 'again' : 'next'}`} onClick={onCompact}>
            <Minimize2 size={14} /> {mode === 'compact' ? 'Compact again' : 'Compact'}
          </button>
        )}
        <button className={`rc-btn ${isCompact ? 'primary' : ''} ${share.state === 'copied' ? 'copied' : ''}`} onClick={handleShare} disabled={share.state === 'busy'}>
          {share.state === 'copied' ? <Check size={14} /> : <Link2 size={14} />} {shareLabel}
        </button>
        <button className="rc-btn" onClick={onExport}>
          <Download size={14} /> Export
        </button>
      </div>

      <style dangerouslySetInnerHTML={{
        __html: `
        .result-card {
          --rc-step: var(--step-wire);
          position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%);
          z-index: 90; width: min(440px, calc(100% - 24px));
          padding: 12px 14px 14px; border-radius: var(--radius-xl);
          background: var(--glass-bg); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
          border: 1px solid var(--glass-border);
          box-shadow: var(--shadow-premium), inset 0 2px 0 -0.5px color-mix(in srgb, var(--rc-step), transparent 30%);
          animation: rc-in 0.35s cubic-bezier(0.16, 1, 0.3, 1);
          font-family: 'Inter', system-ui, sans-serif;
        }
        /* the card takes the colour of the step it reports (as the tabs at the top): Wire green, Compact purple */
        .result-card.is-compact { --rc-step: var(--step-compact); }
        @keyframes rc-in { from { opacity: 0; transform: translate(-50%, 16px); } to { opacity: 1; transform: translate(-50%, 0); } }
        .rc-head { display: flex; align-items: center; gap: 7px; min-width: 0; }
        .rc-ok { color: var(--rc-step); flex-shrink: 0; }
        .rc-title { flex: 1; font-weight: 600; font-size: var(--fs-13); color: var(--rc-step); letter-spacing: 0.01em; }
        .rc-close { background: none; border: none; color: var(--txt1); cursor: pointer; padding: 4px; margin: -4px -6px -4px 0; border-radius: var(--radius-sm); display: flex; flex-shrink: 0; }
        .rc-close:hover { color: var(--txt0); background: var(--ui-ghost-hover); }
        .rc-body { display: flex; align-items: center; gap: 14px; margin: 8px 0 14px; min-width: 0; }
        .rc-big { font-family: 'Outfit', sans-serif; font-weight: 600; font-size: 2rem; line-height: 1; letter-spacing: -0.02em; color: var(--txt0); font-variant-numeric: tabular-nums; white-space: nowrap; }
        .rc-lines { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
        .rc-size { font-size: var(--fs-15); font-weight: 600; color: var(--txt0); font-variant-numeric: tabular-nums; }
        .rc-sub { font-size: var(--fs-12); color: var(--txt1); line-height: 1.3; }
        .rc-sketch { flex-shrink: 0; }
        .rc-sk-old { fill: none; stroke: var(--txt1); stroke-opacity: 0.55; stroke-width: 1; stroke-dasharray: 3 2; }
        .rc-sk-new { fill: color-mix(in srgb, var(--rc-step), transparent 72%); stroke: var(--rc-step); stroke-width: 1.2; }
        .rc-link { width: 100%; margin: -4px 0 10px; padding: 6px 8px; border-radius: var(--radius-md); border: 1px solid var(--border2); background: var(--bg2); color: var(--txt0); font: 12px Consolas, monospace; }
        .rc-actions { display: flex; gap: 8px; }
        .rc-btn {
          flex: 1 1 0; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
          height: 34px; padding: 0 10px; border-radius: var(--radius-md); cursor: pointer; white-space: nowrap;
          background: transparent; border: 1px solid var(--border2); color: var(--txt0);
          font-weight: 600; font-size: var(--fs-13);
          transition: background 0.15s, border-color 0.15s, color 0.15s;
        }
        .rc-btn:hover:not(:disabled) { background: var(--ui-neutral-hover); }
        .rc-btn:active:not(:disabled) { background: var(--ui-neutral-active); }
        .rc-btn:disabled { opacity: 0.6; cursor: default; }
        /* Compact is always the purple step, outlined so it never fights the card's own colour */
        .rc-btn.compact { color: var(--step-compact); border-color: color-mix(in srgb, var(--step-compact), transparent 50%); }
        .rc-btn.compact:hover:not(:disabled) { background: color-mix(in srgb, var(--step-compact), transparent 86%); border-color: var(--step-compact); }
        .rc-btn.primary { background: var(--ui-purple); border-color: var(--ui-purple); color: var(--ui-purple-text); }
        .rc-btn.primary:hover:not(:disabled) { background: var(--ui-purple-hover); }
        .rc-btn.primary:active:not(:disabled) { background: var(--ui-purple-active); }
        .rc-btn.copied { border-color: var(--grn-bright); color: var(--grn-bright); }
        .rc-btn.primary.copied { color: #fff; }
        .result-card.narrow { padding: 10px 11px 11px; }
        .result-card.narrow .rc-body { margin: 6px 0 10px; gap: 10px; }
        .result-card.narrow .rc-big { font-size: 1.5rem; }
        .result-card.narrow .rc-sketch { display: none; }
        .result-card.narrow .rc-actions { gap: 6px; }
        .result-card.narrow .rc-btn { padding: 0 6px; gap: 5px; }
        @media ${MOBILE_MQ} {
          .result-card { bottom: calc(var(--bottom-nav-height, 54px) + 8px); width: calc(100% - 16px); padding: 10px 12px 12px; }
          .rc-close { width: 40px; height: 40px; margin: -12px -12px -12px 0; align-items: center; justify-content: center; }
          .rc-actions { gap: 6px; }
          .rc-btn { min-height: 40px; padding: 0 8px; }
        }
        /* Phone upright. One colour rule: the card (line, icon, title, sketch) wears the step it
           reports; the one FILLED button is the step to take next (Wired: Compact in its purple;
           Compacted: Share link), the others are plain outlines. The three buttons are equal. */
        @media ${PORTRAIT_MQ} {
          .result-card { padding: 10px 14px 14px; }
          .rc-head { min-height: 32px; }
          .rc-title { font-size: var(--fs-15); }
          .rc-ok { width: 18px; height: 18px; }
          .rc-close { width: 32px; height: 32px; margin: -2px -6px -2px 0; border-radius: 50%; background: var(--ui-ghost-hover); color: var(--txt0); align-items: center; justify-content: center; }
          .rc-body { margin: 6px 0 14px; gap: 16px; }
          .rc-big { font-size: 2.2rem; }
          .rc-lines { gap: 4px; }
          .rc-size { font-size: 16px; line-height: 1.25; }
          .rc-sub { font-size: var(--fs-13); color: color-mix(in srgb, var(--txt0), var(--txt1) 30%); line-height: 1.35; }
          .rc-actions { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
          .rc-btn { min-width: 0; padding: 0 4px; font-size: var(--fs-13); }
          .rc-btn svg { display: none; }
          .rc-btn.compact.again { color: var(--txt0); border-color: var(--border2); }
          .rc-btn.compact.again:hover:not(:disabled) { background: var(--ui-neutral-hover); border-color: var(--border2); }
          .rc-btn.compact.next { background: var(--ui-purple); border-color: var(--ui-purple); color: var(--ui-purple-text); }
          .rc-btn.compact.next:hover:not(:disabled) { background: var(--ui-purple-hover); border-color: var(--ui-purple-hover); }
          .rc-btn.compact.next:active:not(:disabled) { background: var(--ui-purple-active); }
        }
        @media ${LANDSCAPE_MQ} {
          .result-card { width: min(420px, calc(100% - 260px)); padding: 8px 12px 10px; }
          .rc-body { margin: 4px 0 8px; }
          .rc-big { font-size: 1.5rem; }
          .rc-sketch { display: none; }
          .rc-btn { height: 40px; padding: 0 8px; }
        }
      `}} />
    </div>
  );
}
