import React from 'react';
import { MOBILE_MQ, LANDSCAPE_MQ, PORTRAIT_MQ, useIsMobile } from '../mobile.js';
import { createPortal } from 'react-dom';
import {
  X,
  Zap,
  Cable,
  Minimize2,
  Undo2,
  Redo2,
  Download,
  RotateCcw,
  Eraser,
  FileJson,
  BookOpen,
  Share2,
  MoreVertical,
  Cloud,
  Check
} from 'lucide-react';

export function Topbar({
  workflowStep,
  hasWires = false,
  quietHints = false,
  onStepClick,
  onUndo,
  onRedo,
  onClearWires,
  onReset,
  onExportSVG,
  onRouteOnly,
  onShareLink,
  onAccount,
  account,
  hasLayout,
  isProcessing
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const phone = useIsMobile(); // phone: the sheet lists everything; otherwise only what the bar hides
  const [shareState, setShareState] = React.useState(null); // null | 'copied' | 'failed'
  const [shareToast, setShareToast] = React.useState(false); // menu closes at once: confirm in a toast
  const shareTimer = React.useRef(null);
  React.useEffect(() => () => clearTimeout(shareTimer.current), []);
  const share = async (toast = false) => {
    try {
      const url = await onShareLink();
      await navigator.clipboard.writeText(url);
      setShareState('copied');
    } catch { setShareState('failed'); }
    setShareToast(toast);
    clearTimeout(shareTimer.current);
    shareTimer.current = setTimeout(() => { setShareState(null); setShareToast(false); }, 2000);
  };
  const wireRef = React.useRef(null);
  const compactRef = React.useRef(null);
  const logoRef = React.useRef(null);
  const [hintsSeen, setHintsSeen] = React.useState(readHints);
  const markHint = (key, n = 1) => setHintsSeen(prev => {
    const next = { ...prev, [key]: (prev[key] || 0) + n };
    writeHints(next);
    return next;
  });

  // A run counts for its hint however it was started (top bar, result card, W/C keys).
  const runningStep = isProcessing ? workflowStep : 0;
  React.useEffect(() => {
    if (runningStep === 2) markHint('wire');
    else if (runningStep === 3) markHint('compact');
  }, [runningStep]);

  // Next-step coach mark: after Load point at Wire, after Wire at Compact; only for the first runs.
  // Follows the actual board: no wires yet -> Wire, wired -> Compact; nothing after a finished layout was loaded.
  const hintKey = isProcessing || quietHints || workflowStep < 1 || workflowStep > 2 ? null : hasWires && workflowStep === 2 ? 'compact' : 'wire';
  const hint = hintKey && (hintsSeen[hintKey] || 0) < HINT_RUNS ? HINTS[hintKey] : null;

  return (
    <header id="topbar">
      <div className="topbar-row-1">
        <div className="logo" ref={logoRef}><img className="logo-board" src="/logo-board.svg" alt="board" /><img className="logo-route" src="/logo-route.svg" alt="route" /></div>
        <div className="sep logo-sep"></div>
        <div className="workflow-track">
          <button
            className={`flow-btn ${workflowStep >= 1 && !(workflowStep === 1 && isProcessing) ? 'completed' : ''} ${workflowStep === 1 && isProcessing ? 'processing' : ''} ${workflowStep === 0 && !isProcessing ? 'next' : ''}`}
            onClick={() => onStepClick(1)}
            disabled={isProcessing}
            style={{ '--flow-color': 'var(--step-load)' }}
          >
            <FileJson size={14} />
            <span>Load</span>
          </button>
          <button
            className={`flow-btn ${workflowStep >= 2 && !(workflowStep === 2 && isProcessing) ? 'completed' : ''} ${workflowStep === 2 && isProcessing ? 'processing' : ''} ${workflowStep === 1 && !isProcessing ? 'next' : ''}`}
            ref={wireRef}
            onClick={() => onStepClick(2)}
            disabled={workflowStep < 1 || isProcessing}
            title="Arrange the parts until every connection is wired (W)"
            style={{ '--flow-color': 'var(--step-wire)' }}
          >
            <Cable size={14} />
            <span>Wire</span>
          </button>
          <button
            className={`flow-btn ${workflowStep >= 3 && !(workflowStep === 3 && isProcessing) ? 'completed' : ''} ${workflowStep === 3 && isProcessing ? 'processing' : ''} ${workflowStep === 2 && !isProcessing ? 'next' : ''}`}
            ref={compactRef}
            onClick={() => onStepClick(3)}
            disabled={workflowStep < 2 || isProcessing}
            title="Shrink the board as far as possible, starting from the current layout, also after moving parts by hand (C)"
            style={{ '--flow-color': 'var(--step-compact)' }}
          >
            <Minimize2 size={14} />
            <span>Compact</span>
          </button>
        </div>
      </div>

      <div className="sep"></div>

      <div className="topbar-actions">
        <div className="btn-group">
          <button className="tbtn" onClick={onClearWires} title="Clear wires: remove every wire, parts stay where they are" disabled={isProcessing}>
            <Eraser size={16} />
            Clear wires
          </button>
          <button className="tbtn" onClick={onRouteOnly} title="Reroute: wire again without moving any part, e.g. after moving parts by hand" disabled={isProcessing}>
            <Zap size={16} />
            Reroute
          </button>
        </div>

        <div className="sep"></div>

        <div className="btn-group">
          <button className="tbtn" onClick={onUndo} title="Undo">
            <Undo2 size={16} />
          </button>
          <button className="tbtn" onClick={onRedo} title="Redo">
            <Redo2 size={16} />
          </button>
        </div>

        <div className="sep"></div>

        <div className="spc" style={{ flex: 1 }}></div>

        <button className={`tbtn account-btn sec-action ${account ? 'signed-in' : ''}`} onClick={onAccount} title={account ? `My circuits (${account.email})` : 'Save circuits online and share them (optional account)'}>
          <Cloud size={16} />
          <span className="docs-link-label">{account ? 'My circuits' : 'Sign in'}</span>
        </button>

        <button className={`tbtn share-btn ${shareState || ''}`} onClick={() => share()} disabled={!hasLayout || isProcessing} title="Copy a link to this board (circuit and layout inside the link, nothing is uploaded)">
          <Share2 size={16} />
          <span className="docs-link-label">{shareState === 'copied' ? 'Link copied' : shareState === 'failed' ? 'Copy failed' : 'Share link'}</span>
        </button>

        <button className="tbtn export-btn" onClick={onExportSVG} disabled={!hasLayout} title="Export: image (SVG/PNG), print, project file">
          <Download size={16} />
          <span>Export</span>
        </button>

        <a className="tbtn docs-link sec-action" href="/how-it-works/" title="How the autorouter works">
          <BookOpen size={16} />
          <span className="docs-link-label">How it works</span>
        </a>

        <button className="tbtn reset-btn sec-action" onClick={onReset} title="Reset board" aria-label="Reset board">
          <RotateCcw size={16} />
        </button>
      </div>

      <button
        className="mobile-more-btn"
        onClick={() => setMobileMenuOpen(o => !o)}
        aria-label="More actions"
        aria-expanded={mobileMenuOpen}
      >
        <MoreVertical size={20} />
      </button>

      {mobileMenuOpen && typeof document !== 'undefined' && createPortal(
        <div className={`mobile-action-sheet-overlay ${phone ? '' : 'desk'}`} onClick={() => setMobileMenuOpen(false)}>
          <div className="mobile-action-sheet" onClick={e => e.stopPropagation()}>
            <div className="mas-header">
              <span className="mas-title">Menu &amp; Actions</span>
              <button className="mas-close" onClick={() => setMobileMenuOpen(false)} aria-label="Close menu">
                <X size={18} />
              </button>
            </div>
            <div className="mas-grid">
              <button className={`mas-btn account-btn ${account ? 'signed-in' : ''}`} onClick={() => { onAccount(); setMobileMenuOpen(false); }}>
                <Cloud size={18} />
                <span>{account ? 'My circuits' : 'Sign in'}</span>
              </button>
              {phone && <>
              <button className={`mas-btn share-btn ${shareState || ''}`} onClick={() => { share(true); setMobileMenuOpen(false); }} disabled={!hasLayout || isProcessing}>
                <Share2 size={18} />
                <span>{shareState === 'copied' ? 'Link copied' : 'Share link'}</span>
              </button>
              <button className="mas-btn" onClick={() => { onExportSVG(); setMobileMenuOpen(false); }} disabled={!hasLayout}>
                <Download size={18} />
                <span>Export board</span>
              </button>
              <button className="mas-btn" onClick={() => { onUndo(); setMobileMenuOpen(false); }}>
                <Undo2 size={18} />
                <span>Undo</span>
              </button>
              <button className="mas-btn" onClick={() => { onRedo(); setMobileMenuOpen(false); }}>
                <Redo2 size={18} />
                <span>Redo</span>
              </button>
              <button className="mas-btn" onClick={() => { onRouteOnly(); setMobileMenuOpen(false); }} disabled={isProcessing}>
                <Zap size={18} />
                <span>Reroute</span>
              </button>
              <button className="mas-btn" onClick={() => { onClearWires(); setMobileMenuOpen(false); }} disabled={isProcessing}>
                <Eraser size={18} />
                <span>Clear wires</span>
              </button>
              </>}
              <a className="mas-btn docs-btn" href="/how-it-works/">
                <BookOpen size={18} />
                <span>How it works</span>
              </a>
              <button className="mas-btn danger-btn" onClick={() => { onReset(); setMobileMenuOpen(false); }}>
                <RotateCcw size={18} />
                <span>Reset board</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {shareToast && shareState && typeof document !== 'undefined' && createPortal(
        <div className={`share-toast ${shareState}`} role="status" aria-live="polite">
          {shareState === 'copied' ? <><Check size={15} /> Link copied</> : 'Copy failed'}
        </div>,
        document.body
      )}

      <style dangerouslySetInnerHTML={{
        __html: `
        #topbar {
          min-height: var(--topbar-height);
          background: var(--glass-bg);
          backdrop-filter: blur(12px);
          border-bottom: 1px solid var(--border);
          display: flex;
          align-items: center;
          gap: 0;
          padding: 0 16px;
          flex-shrink: 0;
          z-index: 100;
          overflow-x: hidden;
        }

        #topbar > .sep {
          display: block;
        }

        .topbar-row-1 {
          display: flex;
          align-items: center;
          flex-shrink: 0;
        }

        .topbar-actions {
          display: flex;
          align-items: center;
          flex: 1;
          min-width: 0;
        }

        @media (max-width: 1000px) {
          #topbar > .sep { display: none; }
        }

        .logo {
          font-family: 'Outfit', sans-serif;
          font-size: 1.6rem;
          line-height: 1;
          font-weight: 800;
          color: var(--txt0);
          width: calc(var(--lsb-width) - 16px);
          margin: 0;
          white-space: nowrap;
          letter-spacing: -0.03em;
          display: flex;
          align-items: flex-end;
          flex-shrink: 0;
        }

        .logo-sep {
          margin-left: 0 !important;
        }

        /* Wide screens: the wordmark fills the column above the left sidebar (up to the separator),
           scaled by width; "route" keeps sitting on the baseline of the copper letters */
        @media (min-width: 1151px) {
          .logo { max-width: 340px; padding: 4px 16px 0 0; box-sizing: border-box; gap: 1.5%; }
          .logo .logo-board { width: 56.5%; height: auto; }
          .logo .logo-route { width: 42%; height: auto; margin-bottom: 4.8%; }
          /* the three workflow steps fill the taller bar (ids win over the base .flow-btn rules below) */
          #topbar .flow-btn { font-size: var(--fs-15); padding: 11px 26px 11px 34px; gap: 10px; }
          #topbar .flow-btn:first-child { padding-left: 24px; }
          #topbar .flow-btn:last-child { padding-right: 24px; }
          #topbar .flow-btn svg { width: 17px; height: 17px; }
        }
        
        /* Responsive Spacing */
        @media (max-width: 1150px) {
          .logo { width: auto; margin-right: 8px; }
          .sep { margin: 0 6px; }
          .btn-group, .workflow-track, .tbtn { margin: 0 4px; }
          .tbtn { padding: 6px 8px; }
          #topbar .flow-btn { padding-left: 24px; padding-right: 14px; }
          #topbar .flow-btn:first-child { padding-left: 16px; }
          #topbar .flow-btn:last-child { padding-right: 16px; }
        }

        /* Two Line Wrap */
        @media (max-width: 1000px) {
          #topbar {
            flex-direction: column;
            align-items: stretch;
            padding: 0;
          }
          .logo { 
            width: auto; 
            padding: 10px 16px; 
            font-size: 1.3rem;
          }
          .topbar-row-1 {
            display: flex;
            align-items: center;
            height: var(--topbar-height);
            border-bottom: 1px solid var(--border);
            padding: 0 16px;
          }
          .topbar-actions {
            padding: 8px 16px;
            background: rgba(0,0,0,0.15);
            flex-wrap: wrap;
            gap: 8px 0;
          }
          .topbar-actions .sep { height: 16px; }
          .topbar-actions .spc { display: none; }
        }

        .sep {
          width: 1px;
          height: 24px;
          background: repeating-linear-gradient(
            0deg,
            var(--border),
            var(--border) 2px,
            transparent 2px,
            transparent 4px
          );
          margin: 0 12px;
          flex-shrink: 0;
        }
        
        .sep:not(.logo-sep) { background: none; }

        .btn-group, .workflow-track, .tbtn {
          margin: 0 8px;
          flex-shrink: 0;
        }
        
        .btn-group {
          display: flex;
          align-items: center;
          gap: 0;
        }

        .btn-group .tbtn {
          border-radius: 0;
          margin-left: -1px;
        }
        .btn-group .tbtn:first-child {
          margin-left: 0;
          border-radius: var(--radius-md) 0 0 var(--radius-md);
        }
        .btn-group .tbtn:last-child {
          border-radius: 0 var(--radius-md) var(--radius-md) 0;
        }

        .tbtn {
          background: transparent;
          border: 1px solid transparent;
          color: var(--txt1);
          padding: 6px 12px;
          height: 34px;
          border-radius: var(--radius-md);
          cursor: pointer;
          font-size: var(--fs-13);
          font-weight: 500;
          display: flex;
          align-items: center;
          gap: 8px;
          transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease, opacity 0.14s ease, box-shadow 0.14s ease, transform 0.14s ease;
          white-space: nowrap;
          position: relative;
        }
        .tbtn:hover:not(:disabled) {
          background: var(--ui-neutral-hover);
          color: var(--txt0);
          z-index: 10;
        }
        .tbtn:active:not(:disabled) {
          transform: translateY(0);
          background: var(--ui-neutral-active);
        }

        .docs-link { text-decoration: none; }
        /* the one filled button: the main way out of the app */
        .export-btn { color: var(--txt0); background: var(--ui-neutral); border-color: var(--border2); }
        .export-btn:hover:not(:disabled) { border-color: rgba(255, 255, 255, 0.25); }
        .share-btn.copied { color: var(--grn-bright); border-color: rgba(116,179,134,.5); }
        .share-btn.failed { color: var(--red); }
        @media (max-width: 1500px) and (min-width: 1001px) { .docs-link-label { display: none; } }
        @media (max-width: 1500px) { .sep { margin: 0 6px; } .btn-group, .workflow-track, .tbtn { margin: 0 4px; } }
        /* the text label of How it works where there is room for it */
        @media (min-width: 1401px) { .docs-link.sec-action .docs-link-label { display: inline; } }

        /* Narrow windows: the secondary actions (Sign in, How it works, Reset) live in the menu button */
        @media (max-width: 1300px) {
          .sec-action { display: none !important; }
          .sep { margin: 0 6px; }
          .btn-group, .workflow-track, .tbtn { margin: 0 4px; }
          .tbtn { padding: 6px 8px; }
          #topbar .flow-btn { padding-left: 24px; padding-right: 14px; }
          #topbar .flow-btn:first-child { padding-left: 16px; }
          #topbar .flow-btn:last-child { padding-right: 16px; }
          #topbar .mobile-more-btn {
            display: flex; align-items: center; justify-content: center; flex-shrink: 0;
            width: 34px; height: 34px; margin: 0 0 0 8px; padding: 0;
            background: transparent; border: 1px solid transparent; border-radius: var(--radius-md);
            color: var(--txt1); cursor: pointer;
          }
          #topbar .mobile-more-btn:hover { background: var(--ui-neutral-hover); color: var(--txt0); }
        }
        @media (min-width: 769px) and (max-width: 1000px) and (min-height: 501px) {
          #topbar { position: relative; }
          #topbar .mobile-more-btn { position: absolute; top: calc((var(--topbar-height) - 34px) / 2); right: 12px; margin: 0; }
        }
        /* the menu as a small panel under the button, not a bottom sheet (wide windows only) */
        .mobile-action-sheet-overlay.desk { justify-content: flex-start; align-items: flex-end; padding: 56px 12px 0; background: transparent; backdrop-filter: none; }
        .mobile-action-sheet-overlay.desk .mobile-action-sheet { width: 320px; max-width: 100%; border: 1px solid var(--border2); border-radius: var(--radius-xl); padding: 12px; animation: mas-fade 0.15s ease-out; }
        .mobile-action-sheet-overlay.desk .mas-grid { grid-template-columns: 1fr; }
        .mobile-action-sheet-overlay.desk .mas-header { margin-bottom: 8px; }

        /* Phones: logo on its own line, the three workflow steps share the full width below */
        @media (max-width: 520px) {
          .topbar-row-1 { height: auto; flex-wrap: wrap; padding: 0 12px 8px; }
          .logo { flex-basis: 100%; padding: 10px 4px 8px; }
          #topbar .workflow-track { margin: 0; width: 100%; }
          .flow-btn { flex: 1; justify-content: center; padding-left: 20px; padding-right: 8px; }
          .logo-sep { display: none; }
        }

        /* the coloured bars run edge to edge: no inner padding, the track's rounding cuts them */
        .workflow-track {
          display: flex;
          gap: 0;
          padding: 0;
          overflow: hidden;
          background: rgba(0,0,0,0.22);
          border-radius: 10px;
          border: 1px solid var(--border);
          box-shadow: inset 0 2px 4px rgba(0,0,0,0.2);
        }

        .flow-btn {
          background: transparent;
          border: none;
          color: var(--txt2);
          padding: 7px 20px 7px 28px;
          cursor: pointer;
          font-size: var(--fs-12);
          font-weight: 600;
          display: flex;
          align-items: center;
          gap: 9px;
          transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease, opacity 0.14s ease, box-shadow 0.14s ease, transform 0.14s ease;
          position: relative;
          border-radius: 0;
          clip-path: polygon(calc(100% - 10px) 0%, 100% 50%, calc(100% - 10px) 100%, 0% 100%, 10px 50%, 0% 0%);
          margin-left: -9px;
        }
        
        .flow-btn:first-child {
          padding-left: 20px;
          margin-left: 0;
          clip-path: polygon(calc(100% - 10px) 0%, 100% 50%, calc(100% - 10px) 100%, 0% 100%, 0% 0%);
        }
        .flow-btn:last-child {
          padding-right: 20px;
          clip-path: polygon(100% 0%, 100% 100%, 0% 100%, 10px 50%, 0% 0%);
        }
        
        .flow-btn.completed {
          background: var(--bg4);
          color: var(--txt0);
          z-index: 1;
          opacity: 1 !important;
          filter: none !important;
        }

        .flow-btn.next {
          background: var(--bg4);
          color: var(--txt0);
          box-shadow: inset 0 1px 0 rgba(255,255,255,0.06);
          z-index: 2;
        }

        .flow-btn.processing {
          background-color: var(--bg4);
          background-image: linear-gradient(color-mix(in srgb, var(--flow-color), transparent 90%), color-mix(in srgb, var(--flow-color), transparent 90%));
          color: var(--txt0);
          z-index: 5;
          opacity: 1 !important; /* Force visibility even if disabled */
          filter: none !important; /* disabled steps are greyed (index.css); the running one keeps its colour */
          animation: flow-run-pulse 1.6s ease-in-out infinite;
        }
        .flow-btn.processing::before { animation: flow-run-bar 1.6s ease-in-out infinite; }
        /* the running step breathes in its own colour: bar and tint (the text stays white) */
        @keyframes flow-run-pulse {
          0%, 100% { background-image: linear-gradient(color-mix(in srgb, var(--flow-color), transparent 93%), color-mix(in srgb, var(--flow-color), transparent 93%)); }
          50% { background-image: linear-gradient(color-mix(in srgb, var(--flow-color), transparent 78%), color-mix(in srgb, var(--flow-color), transparent 78%)); }
        }
        @keyframes flow-run-bar {
          0%, 100% { opacity: 0.45; box-shadow: none; }
          50% { opacity: 1; box-shadow: 0 0 10px var(--flow-color); }
        }
        @media (prefers-reduced-motion: reduce) {
          .flow-btn.processing, .flow-btn.processing::before { animation: none; }
        }

        .flow-btn.completed svg { color: var(--flow-color); opacity: 0.9; }
        .flow-btn.next svg, .flow-btn.processing svg {
          color: var(--flow-color);
        }

        .flow-btn.completed::before, .flow-btn.next::before, .flow-btn.processing::before {
          content: '';
          position: absolute;
          /* a bar inside the button, clear of the chevrons and the track's round corners */
          top: 3px;
          left: 14px;
          right: 14px;
          height: 3px;
          border-radius: 2px;
          background: var(--flow-color);
          pointer-events: none;
        }
        .flow-btn:first-child::before { left: 8px; }
        .flow-btn:last-child::before { right: 8px; }
        .flow-btn.completed::before { opacity: 0.5; }
        .flow-btn.next::before { opacity: 1; }
        .flow-btn.processing::before { opacity: 1; }

        .flow-btn:disabled:not(.processing):not(.completed) {
          opacity: 0.22;
          cursor: not-allowed;
          filter: grayscale(1);
        }
        
        .flow-btn.completed:disabled {
          cursor: not-allowed;
          opacity: 1 !important;
          filter: none !important;
        }

        .svg-export-btn {
          color: var(--txt0);
          background: var(--ui-neutral);
          border: 1px solid var(--border2);
          font-weight: 600;
        }
        .svg-export-btn:hover:not(:disabled) {
          background: var(--ui-neutral-hover);
          color: var(--txt0);
          border-color: var(--border2);
        }

        .reset-btn {
          color: var(--txt1);
          border-radius: var(--radius-md);
        }
        .reset-btn:hover:not(:disabled) {
          background: var(--ui-danger);
          color: #fff;
          border-color: var(--ui-danger);
        }

        .mobile-more-btn { display: none; }
        .mobile-action-sheet-overlay {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.65);
          backdrop-filter: blur(4px);
          z-index: 300;
          display: flex;
          flex-direction: column;
          justify-content: flex-end;
          animation: mas-fade 0.2s ease-out;
        }
        @keyframes mas-fade { from { opacity: 0; } to { opacity: 1; } }
        .mobile-action-sheet {
          background: var(--bg2);
          border-top: 1px solid var(--border2);
          border-radius: var(--radius-xl) var(--radius-xl) 0 0;
          padding: 16px 16px calc(16px + env(safe-area-inset-bottom, 0px));
          box-shadow: 0 -8px 32px rgba(0,0,0,0.5);
          animation: sheet-up 0.25s cubic-bezier(0.16, 1, 0.3, 1);
          /* whole viewport minus the safe area on top; only the list scrolls, header stays */
          max-height: calc(100dvh - env(safe-area-inset-top, 0px) - 12px);
          display: flex;
          flex-direction: column;
        }
        @keyframes sheet-up { from { transform: translateY(100%); } to { transform: translateY(0); } }
        .mas-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 14px;
        }
        .mas-title {

          font-size: var(--fs-18);
          font-weight: 600;
          color: var(--txt0);
        }
        .mas-close {
          background: none;
          border: none;
          color: var(--txt1);
          width: 38px;
          height: 38px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: var(--radius-sm);
          cursor: pointer;
        }
        .mas-close:hover { background: var(--ui-ghost-hover); color: var(--txt0); }
        .mas-close:active { background: var(--bg4); color: var(--txt0); }
        .mas-grid {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          gap: 10px;
          min-height: 0;
          overflow-y: auto;
          overscroll-behavior: contain;
        }
        /* phone sideways: three columns so the whole list fits without scrolling */
        @media (max-height: 500px) and (orientation: landscape) {
          .mas-grid { grid-template-columns: repeat(3, 1fr); }
          .mobile-action-sheet { padding-top: 10px; }
          .mas-header { margin-bottom: 8px; }
        }
        .mas-btn {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 12px 14px;
          min-height: 44px;
          background: var(--ui-neutral);
          border: 1px solid var(--border);
          border-radius: var(--radius-md);
          color: var(--txt0);

          font-size: var(--fs-15);
          font-weight: 600;
          cursor: pointer;
          text-decoration: none;
          transition: background 0.15s, border-color 0.15s;
        }
        .mas-btn:hover { background: var(--ui-neutral-hover); border-color: var(--border2); }
        .mas-btn:active { background: var(--ui-neutral-active); border-color: var(--border2); }
        .mas-btn:disabled { opacity: 0.45; cursor: default; }
        .mas-btn.danger-btn {
          color: var(--ui-danger-subtle-text);
          background: var(--ui-danger-subtle-bg);
          border-color: var(--ui-danger-subtle-border);
        }
        .mas-btn.danger-btn:hover,
        .mas-btn.danger-btn:active {
          background: var(--ui-danger);
          color: #fff;
        }
        .mas-btn.share-btn.copied {
          color: var(--ui-primary-hover);
          border-color: var(--ui-primary);
        }

        @media ${MOBILE_MQ} {
          /* phone: logo and menu on the first row, the step track full width below (same
             interlocking steps as on desktop) */
          #topbar {
            display: grid !important;
            grid-template-columns: 1fr auto;
            grid-template-rows: 44px 44px;
            align-items: center;
            column-gap: 8px;
            row-gap: 6px;
            height: auto !important;
            min-height: 0 !important;
            padding: max(6px, env(safe-area-inset-top, 0px)) max(10px, env(safe-area-inset-right, 0px)) 8px max(10px, env(safe-area-inset-left, 0px)) !important;
            overflow: visible;
          }
          #topbar > .sep { display: none !important; }
          .topbar-row-1 { display: contents !important; }
          .logo {
            grid-column: 1; grid-row: 1;
            width: auto !important;
            flex-basis: auto !important;
            padding: 0 2px !important;
          }
          .logo-sep { display: none !important; }
          #topbar .workflow-track {
            grid-column: 1 / -1; grid-row: 2;
            margin: 0 !important;
            width: 100%;
            min-width: 0;
          }
          #topbar .workflow-track .flow-btn { flex: 1 1 0; min-width: 0; justify-content: center; }
          .topbar-actions { display: none !important; }
          .mobile-more-btn {
            grid-column: 2; grid-row: 1;
            display: flex !important;
            align-items: center;
            justify-content: center;
            width: 44px;
            height: 44px;
            min-width: 44px;
            background: var(--bg4);
            border: 1px solid var(--border);
            border-radius: 8px;
            color: var(--txt1);
            cursor: pointer;
            margin-left: 6px;
            flex-shrink: 0;
          }
          .mobile-more-btn:active {
            background: var(--bg3);
            color: var(--txt0);
          }
          /* steps: 44 px tap height (the chevron clip-path rules out an invisible hit area) */
          #topbar .workflow-track .flow-btn { min-height: 44px; }
        }
        /* phone held sideways: logo, steps and menu in one row, so the canvas keeps its height */
        @media ${LANDSCAPE_MQ} {
          #topbar {
            grid-template-columns: auto minmax(0, 1fr) auto;
            grid-template-rows: 44px;
            column-gap: 12px;
            padding: max(4px, env(safe-area-inset-top, 0px)) max(10px, env(safe-area-inset-right)) 4px max(10px, env(safe-area-inset-left)) !important;
          }
          #topbar .workflow-track { grid-column: 2; grid-row: 1; max-width: 460px; justify-self: center; }
          .mobile-more-btn { grid-column: 3; grid-row: 1; margin-left: 0; }
        }
        /* phone held upright: one slim row too (small wordmark, the steps without icons, menu), so
           the board gets the height */
        @media ${PORTRAIT_MQ} {
          #topbar {
            grid-template-columns: auto minmax(0, 1fr) auto;
            grid-template-rows: 34px;
            column-gap: 4px;
            padding: max(4px, env(safe-area-inset-top, 0px)) max(2px, env(safe-area-inset-right, 0px)) 4px max(6px, env(safe-area-inset-left, 0px)) !important;
          }
          #topbar .logo { font-size: 15px; padding: 0 !important; margin-right: 0; width: clamp(112px, 33vw, 140px) !important; }
          /* both pictures scale with the logo's width (as on the desktop) */
          #topbar .logo { gap: 1.5%; align-items: flex-end; }
          #topbar .logo .logo-board { width: 56.5%; height: auto; }
          #topbar .logo .logo-route { width: 42%; height: auto; margin-bottom: 4.8%; }
          #topbar .workflow-track { grid-column: 2; grid-row: 1; }
          #topbar .workflow-track .flow-btn { min-height: 31px; padding: 0 6px 0 16px; gap: 0; font-size: var(--fs-13); }
          #topbar .workflow-track .flow-btn:first-child { padding-left: 8px; }
          #topbar .workflow-track .flow-btn svg { display: none; }
          /* the menu: just its three dots, no box, so the steps get the room */
          /* the steps sit 3 px apart: a slanted gap along each chevron cuts the colour bar */
          #topbar .workflow-track .flow-btn:not(:first-child) { margin-left: -7px; }
          /* the menu: just its three dots, narrow and close to the steps; the room goes to the logo */
          #topbar .mobile-more-btn { grid-column: 3; grid-row: 1; margin: -4px 0; width: 40px; height: 42px; min-width: 40px; padding: 0; background: none; border: 0; }
          #topbar { column-gap: 4px; }
          #topbar .logo { width: clamp(104px, 30vw, 140px) !important; }
          #topbar .workflow-track .flow-btn { padding-right: 4px; }
          /* a locked step still hints at its own colour: a faint top bar and tint, the label
             readable but secondary (not the near-invisible grey of index.css) */
          #topbar .workflow-track .flow-btn:disabled:not(.processing):not(.completed) {
            opacity: 1; filter: none; color: var(--txt1);
            background-image: linear-gradient(color-mix(in srgb, var(--flow-color), transparent 93%), color-mix(in srgb, var(--flow-color), transparent 93%));
          }
          #topbar .workflow-track .flow-btn:disabled:not(.processing):not(.completed)::before {
            content: ''; position: absolute; top: 3px; left: 14px; right: 14px; height: 3px; border-radius: 2px;
            background: var(--flow-color); opacity: 0.3; pointer-events: none;
          }
          #topbar .workflow-track .flow-btn:disabled:not(.processing):not(.completed):last-child::before { right: 8px; }
        }

        /* "Link copied" after Share link in the menu (the menu closes at once) */
        .share-toast {
          position: fixed; left: 50%; bottom: calc(24px + env(safe-area-inset-bottom, 0px)); transform: translateX(-50%);
          z-index: 1100; display: flex; align-items: center; gap: 8px;
          padding: 10px 16px; border-radius: var(--radius-full, 999px);
          background: var(--bg3); border: 1px solid var(--border2); color: var(--txt0);
 font-weight: 600; font-size: var(--fs-15); white-space: nowrap;
          box-shadow: 0 8px 28px rgba(0,0,0,.55); animation: mas-fade 0.2s ease-out;
        }
        .share-toast.failed { color: var(--red); border-color: rgba(224,103,92,.5); }
      `}} />
      {hint && (
        <CoachMark
          key={hintKey}
          targetRef={hintKey === 'wire' ? wireRef : compactRef}
          watchRef={logoRef}
          color={hint.color}
          onDismiss={() => markHint(hintKey, HINT_RUNS)}
        >
          {hint.text}
        </CoachMark>
      )}
    </header>
  );
}

const HINTS_KEY = 'pcb_hints_seen';
const HINT_RUNS = 2; // show each hint until its step has been run this many times
const HINTS = {
  wire: { color: 'var(--step-wire)', text: <>Next: press <b>Wire</b> to connect everything</> },
  compact: { color: 'var(--step-compact)', text: <>Now press <b>Compact</b> to shrink the board</> },
};

function readHints() {
  try {
    const v = JSON.parse(localStorage.getItem(HINTS_KEY) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}
function writeHints(v) {
  try { localStorage.setItem(HINTS_KEY, JSON.stringify(v)); } catch { /* storage unavailable */ }
}

/**
 * Speech bubble under a top-bar button. Rendered into <body> with fixed coordinates: the top bar
 * clips overflow and its backdrop-filter would make it the containing block of a fixed child.
 * Positioned by writing styles directly (no state), re-measured on resize and when the logo
 * (whose width follows the left sidebar) changes size.
 */
function CoachMark({ targetRef, watchRef, color, onDismiss, children }) {
  const bubbleRef = React.useRef(null);

  React.useLayoutEffect(() => {
    const place = () => {
      const t = targetRef.current, b = bubbleRef.current;
      if (!t || !b) return;
      const r = t.getBoundingClientRect();
      const vw = document.documentElement.clientWidth;
      const w = b.offsetWidth;
      const cx = r.left + r.width / 2;
      const left = Math.max(8, Math.min(vw - w - 8, cx - w / 2));
      b.style.top = `${Math.round(r.bottom + 12)}px`;
      b.style.left = `${Math.round(left)}px`;
      b.style.setProperty('--arrow-x', `${Math.round(Math.max(14, Math.min(w - 14, cx - left)))}px`);
      b.style.visibility = r.width ? 'visible' : 'hidden';
    };
    place();
    window.addEventListener('resize', place);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null;
    if (ro) { if (watchRef.current) ro.observe(watchRef.current); if (bubbleRef.current) ro.observe(bubbleRef.current); }
    // hidden while a dialog or drawer is open: CSS in index.css (body:has(...) .coach-mark)
    return () => { window.removeEventListener('resize', place); ro?.disconnect(); };
  }, [targetRef, watchRef]);

  return createPortal(
    <>
      <div ref={bubbleRef} className="coach-mark" role="status" style={{ '--coach-color': color, visibility: 'hidden' }}>
        <span className="coach-text">{children}</span>
        <button type="button" className="coach-close" onClick={onDismiss} aria-label="Dismiss tip"><X size={13} /></button>
      </div>
      <style dangerouslySetInnerHTML={{
        __html: `
        .coach-mark {
          position: fixed;
          z-index: 200;
          display: flex;
          align-items: center;
          gap: 8px;
          max-width: min(340px, calc(100vw - 16px));
          padding: 8px 6px 8px 12px;
          background: var(--glass-bg);
          backdrop-filter: blur(12px);
          border: 1px solid color-mix(in srgb, var(--coach-color), transparent 40%);
          border-radius: 10px;
          box-shadow: 0 8px 28px rgba(0,0,0,0.5);
          font-size: var(--fs-sm);
          color: var(--txt0);
          line-height: 1.35;
          animation: coach-in 0.35s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .coach-mark::before {
          content: '';
          position: absolute;
          top: -6px;
          left: calc(var(--arrow-x, 50%) - 6px);
          width: 10px;
          height: 10px;
          background: var(--bg2);
          border-left: 1px solid color-mix(in srgb, var(--coach-color), transparent 40%);
          border-top: 1px solid color-mix(in srgb, var(--coach-color), transparent 40%);
          transform: rotate(45deg);
        }
        .coach-text b { color: var(--coach-color); font-weight: 600; }
        .coach-close {
          display: flex; align-items: center; justify-content: center;
          width: 22px; height: 22px; flex-shrink: 0;
          background: none; border: none; border-radius: 5px;
          color: var(--txt1); cursor: pointer;
        }
        .coach-close:hover { color: var(--txt0); background: var(--bg4); }
        @media ${MOBILE_MQ} {
          .coach-close { width: 40px; height: 40px; margin: -9px -6px -9px -8px; }
        }
        @keyframes coach-in { from { opacity: 0; translate: 0 -6px; } to { opacity: 1; translate: 0 0; } }
        @media (prefers-reduced-motion: reduce) { .coach-mark { animation: none; } }
      `}} />
    </>,
    document.body
  );
}
