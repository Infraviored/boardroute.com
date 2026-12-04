import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { MOBILE_MQ, LANDSCAPE_MQ } from '../mobile.js';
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
  const isCompact = mode === 'compact';

  let delta = null;
  if (isCompact && start?.area) {
    const pct = Math.round((start.area - result.area) / start.area * 100);
    delta = pct > 0
      ? { good: true, text: `${pct}% smaller`, sub: `${start.width} × ${start.height} → ${width} × ${height}` }
      : { good: false, text: optimal ? 'Already perfect' : 'No smaller layout this run', sub: optimal ? 'Nothing left to shrink' : `${start.width} × ${start.height} stays` };
  }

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
    <div ref={cardRef} className={`result-card ${optimal ? 'perfect' : ''} ${isCompact ? 'is-compact' : ''} ${narrow ? 'narrow' : ''}`} role="status" aria-live="polite">
      <div className="rc-head">
        {optimal ? <Trophy size={16} className="rc-ok" aria-hidden="true" /> : <CircleCheck size={16} className="rc-ok" aria-hidden="true" />}
        <span className="rc-title">{optimal ? 'Perfect' : isCompact ? 'Compacted' : 'Wired'}</span>
        <span className="rc-hint">{optimal
          ? 'Smallest possible board, proven'
          : isCompact ? `Best found, the minimum is ${bound} holes` : 'Every net is connected'}</span>
        <button className="rc-close" onClick={onClose} aria-label="Close result"><X size={15} /></button>
      </div>

      {/* Board size, wire length and jumpers are in the sidebar stats; the card only says what changed */}
      {delta && (
        <div className="rc-stats">
          <div className={`rc-delta ${delta.good ? 'good' : ''}`} title={delta.sub}>
            <div className="rc-delta-main">{delta.text}</div>
            <div className="rc-delta-sub">{delta.sub}</div>
          </div>
        </div>
      )}

      {share.state === 'manual' && (
        <input className="rc-link" readOnly value={share.url} onFocus={e => e.target.select()} autoFocus aria-label="Share link" />
      )}

      <div className="rc-actions">
        {!optimal && (
          <button className={`rc-btn compact ${isCompact ? '' : 'primary'}`} onClick={onCompact}>
            <Minimize2 size={14} /> {isCompact ? 'Compact again' : 'Compact'}
          </button>
        )}
        <button className={`rc-btn ${isCompact || optimal ? 'primary' : ''} ${share.state === 'copied' ? 'copied' : ''}`} onClick={handleShare} disabled={share.state === 'busy'}>
          {share.state === 'copied' ? <Check size={14} /> : <Link2 size={14} />} {shareLabel}
        </button>
        <button className="rc-btn" onClick={onExport}>
          <Download size={14} /> Export
        </button>
      </div>

      <style dangerouslySetInnerHTML={{
        __html: `
        .result-card {
          position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%);
          z-index: 90; width: min(460px, calc(100% - 24px));
          padding: 12px 14px 14px; border-radius: var(--radius-xl);
          background: var(--glass-bg); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
          border: 1px solid var(--glass-border); border-top: 2px solid var(--step-wire);
          box-shadow: var(--shadow-premium);
          animation: rc-in 0.35s cubic-bezier(0.16, 1, 0.3, 1);
          font-family: 'Inter', system-ui, sans-serif;
        }
        @keyframes rc-in { from { opacity: 0; transform: translate(-50%, 16px); } to { opacity: 1; transform: translate(-50%, 0); } }
        .rc-head { display: flex; align-items: center; gap: 8px; min-width: 0; margin-bottom: 12px; }
        .rc-ok { color: var(--grn-bright); flex-shrink: 0; }
        .rc-title { font-weight: 600; font-size: var(--fs-15); color: var(--txt0); letter-spacing: -0.01em; }
        .rc-hint { font-size: var(--fs-12); line-height: 1.3; color: var(--txt1); flex: 1; min-width: 0; }
        .rc-close { background: none; border: none; color: var(--txt1); cursor: pointer; padding: 4px; border-radius: var(--radius-sm); display: flex; flex-shrink: 0; }
        .rc-close:hover { color: var(--txt0); background: var(--ui-ghost-hover); }
        .rc-stats { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 6px 22px; margin: 0 0 12px; }
        .rc-stat { display: flex; flex-direction: column; gap: 2px; }
        .rc-val { font-family: 'Outfit', sans-serif; font-weight: 600; font-size: 1.5rem; line-height: 1; color: var(--txt0); font-variant-numeric: tabular-nums; white-space: nowrap; }
        .rc-lbl { font-size: var(--fs-12); font-weight: 600; color: var(--txt1); white-space: nowrap; }
        .rc-delta { padding: 5px 9px; border-radius: var(--radius-md); background: rgba(255,255,255,0.04); border: 1px solid var(--border); }
        .rc-delta.good { background: color-mix(in srgb, var(--rc-step, var(--step-compact)), transparent 88%); border-color: color-mix(in srgb, var(--rc-step, var(--step-compact)), transparent 65%); }
        .rc-delta-main { font-family: 'Outfit', sans-serif; font-weight: 600; font-size: var(--fs-15); color: var(--txt1); white-space: nowrap; }
        .rc-delta.good .rc-delta-main { color: var(--rc-step, var(--step-compact)); }
        .rc-delta-sub { font-family: Consolas, monospace; font-size: var(--fs-11); color: var(--txt1); opacity: 0.8; white-space: nowrap; }
        .rc-link { width: 100%; margin: -4px 0 10px; padding: 6px 8px; border-radius: var(--radius-md); border: 1px solid var(--border2); background: var(--bg2); color: var(--txt0); font: 12px Consolas, monospace; }
        .rc-actions { display: flex; flex-wrap: wrap; gap: 8px; }
        .rc-btn {
          flex: 1 1 auto; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
          height: 34px; padding: 0 12px; border-radius: var(--radius-md); cursor: pointer; white-space: nowrap;
          background: var(--ui-neutral); border: 1px solid var(--border2); color: var(--txt0);
 font-weight: 600; font-size: var(--fs-15);
          transition: background 0.15s, border-color 0.15s, transform 0.15s;
        }
        .rc-btn:hover:not(:disabled) { background: var(--ui-neutral-hover); border-color: var(--border2); transform: translateY(-1px); }
        .rc-btn:active:not(:disabled) { background: var(--ui-neutral-active); transform: translateY(0); }
        .rc-btn:disabled { opacity: 0.6; cursor: default; }
        .rc-btn.primary { background: var(--ui-primary); border-color: var(--ui-primary); color: var(--ui-primary-text); }
        .rc-btn.primary:hover:not(:disabled) { background: var(--ui-primary-hover); }
        .rc-btn.primary:active:not(:disabled) { background: var(--ui-primary-active); }
        /* One accent per card: purple, the colour of its main button (Compact, Share link);
           green next to a purple button looked mixed */
        .result-card { --rc-step: var(--step-compact); border-top-color: var(--rc-step); }
        .result-card .rc-ok, .result-card.perfect .rc-title { color: var(--rc-step); }
        .rc-btn.compact { color: var(--step-compact); border-color: rgba(163, 113, 247, 0.55); }
        .rc-btn.compact:hover:not(:disabled) { background: rgba(163, 113, 247, 0.14); border-color: var(--step-compact); }
        .result-card .rc-btn.primary { background: var(--ui-purple); border-color: var(--ui-purple); color: var(--ui-purple-text); }
        .result-card .rc-btn.primary:hover:not(:disabled) { background: var(--ui-purple-hover); }
        .result-card .rc-btn.primary:active:not(:disabled) { background: var(--ui-purple-active); }
        .rc-btn.copied { border-color: var(--grn-bright); color: var(--grn-bright); }
        .rc-btn.primary.copied { color: #fff; }
        .result-card.narrow { padding: 9px 11px 11px; }
        .result-card.narrow .rc-head { margin-bottom: 9px; }
        .result-card.narrow .rc-stats { margin: 0 0 10px; }
        .result-card.narrow .rc-delta { padding: 4px 8px; }
        .result-card.narrow .rc-delta-sub { display: none; }
        .result-card.narrow .rc-actions { flex-wrap: nowrap; gap: 6px; }
        .result-card.narrow .rc-btn { flex: 1 1 auto; padding: 0 8px; font-size: var(--fs-13); gap: 5px; }
        @media ${MOBILE_MQ} {
          .result-card {
            bottom: calc(var(--bottom-nav-height, 54px) + 8px);
            width: calc(100% - 16px);
            padding: 10px 12px;
          }
          /* 40 px hit area, the visible icon stays small */
          .rc-close { width: 40px; height: 40px; margin: -10px -10px -10px 0; align-items: center; justify-content: center; }
          .rc-actions {
            gap: 6px;
          }
          .rc-btn {
            min-height: 40px;
            font-size: var(--fs-13);
            padding: 0 10px;
          }
        }
        /* Phone: one row of numbers, the delta's "from -> to" line goes into its tooltip. */
        @media (max-width: 480px) {
          .result-card { bottom: calc(var(--bottom-nav-height, 54px) + 8px); padding: 9px 11px 11px; width: calc(100% - 16px); }
          .rc-title { font-size: var(--fs-15); }
          .rc-head { margin-bottom: 9px; }
          .rc-stats { gap: 4px 14px; margin: 0 0 10px; flex-wrap: nowrap; }
          .rc-val { font-size: 1.2rem; }
          .rc-lbl { font-size: var(--fs-11); }
          .rc-delta { padding: 4px 8px; }
          .rc-delta-sub { display: none; }
          .rc-btn { min-height: 40px; height: 40px; padding: 0 8px; font-size: var(--fs-13); gap: 5px; }
        }
        /* Phone sideways: the card sits between the edge tabs and the control column, one row of numbers */
        @media ${LANDSCAPE_MQ} {
          .result-card { width: min(440px, calc(100% - 260px)); padding: 8px 12px 10px; }
          .rc-head { margin-bottom: 8px; }
          .rc-stats { gap: 4px 16px; margin: 0 0 8px; flex-wrap: nowrap; }
          .rc-val { font-size: 1.2rem; }
          .rc-lbl { font-size: var(--fs-11); }
          .rc-delta { padding: 4px 8px; }
          .rc-delta-sub { display: none; }
          .rc-hint { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
          .rc-btn { height: 40px; padding: 0 8px; font-size: var(--fs-13); gap: 5px; }
        }
      `}} />
    </div>
  );
}
