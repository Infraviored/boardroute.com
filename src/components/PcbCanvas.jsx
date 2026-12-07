import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from "react";
import { MOBILE_MQ, LANDSCAPE_MQ, PORTRAIT_MQ, isMobile, isPortraitPhone } from '../mobile.js';
import {
    SP,
    generateWiresSVG,
    generateRatsnestSVG,
    renderCompSVG,
    layoutPartLabels, activeNetPinsSVG,
    partTagsSVG,
    generateBoundingBoxSVG,
    layoutBounds,
    computeBoardFrame,
    generateCoordinatesSVG,
    coordGutters,
    hitComp,
    hitPin,
    hitWire,
    netColor,
    COLOR_OF
} from "../engine/render-utils.js";
import { CAMERA_CONFIG } from "../engine/config.js";

// One SVG layer from a markup string. Memoised: React 19 rewrites dangerouslySetInnerHTML on every
// render even when the string is the same, which replaced every part on each mouse move while
// drawing a wire (the selection flicker restarted each time).
const Layer = React.memo(function Layer({ html, className }) {
    return <g className={className} dangerouslySetInnerHTML={{ __html: html }} />;
});
import {
    Plus,
    Minus,
    Maximize,
    Crosshair,
    FlipHorizontal2,
    Hash
} from 'lucide-react';
const TRACKING_MODES = { NONE: 'none', SNAP: 'snap', LIVE: 'live' };
const clampZoom = (z) => Math.min(Math.max(z, 0.1), 10.0);

// How much of the canvas bottom the floating result card covers (plus a gap), at most half of it
function resultCardInset(svg) {
    const card = svg?.closest('#ca-col')?.querySelector('.result-card');
    if (!card) return 0;
    const s = svg.getBoundingClientRect(), c = card.getBoundingClientRect();
    return Math.min(Math.max(0, s.bottom - c.top + 8), s.height / 2);
}

// Phone upright: the Parts / Inspector tabs (App) and the floating board buttons lie over the
// bottom of the canvas; a fit keeps the board above whichever reaches highest
function dockInset(svg, withPill = true) {
    if (!svg || !isPortraitPhone()) return 0;
    const bottom = svg.getBoundingClientRect().bottom;
    let inset = 0;
    for (const el of document.querySelectorAll(withPill ? '.msheet-tab, .canvas-container .canvas-controls' : '.msheet-tab')) {
        const r = el.getBoundingClientRect();
        if (r.height) inset = Math.max(inset, bottom - r.top + 6);
    }
    return inset;
}

// Centre and zoom that fit bounds b into the viewport (snap: a one-off fit, not live following)
function fitView(b, viewport, snap = false) {
    const bbW = (b.maxCol - b.minCol + 1) * SP;
    const bbH = (b.maxRow - b.minRow + 1) * SP;
    // phones fill more of their small screen; sideways the height is what is short
    const mobile = isMobile();
    const portrait = viewport.height > viewport.width;
    // phone upright: the tabs and the button pill only cover the bottom strip, which the caller
    // already took off the viewport (dockInset), so the board may fill the rest. Sideways: keep
    // clear of the Parts / Inspector edge tabs (24 px + a gap each side)
    const upright = mobile && isPortraitPhone();
    const tabRoom = mobile && !upright && viewport.width > 0 ? (viewport.width - 64) / viewport.width : 1;
    const desk = snap ? CAMERA_CONFIG.SNAP_COVERAGE : CAMERA_CONFIG.TARGET_COVERAGE;
    const targetCoverageX = Math.min(upright ? 0.94 : mobile ? 0.88 : desk, tabRoom);
    const targetCoverageY = upright ? 0.94 : mobile ? (portrait ? 0.70 : 0.80) : desk;
    if (upright && b.core) {
        // phone upright: centre the board itself (parts and wires), not the picture with the part
        // tags that stick out on one side; the extent grows to the same distance on both sides, so
        // the tags still fit
        const cx = (b.core.minCol + b.core.maxCol) / 2, cy = (b.core.minRow + b.core.maxRow) / 2;
        const halfW = Math.max(cx - b.minCol, b.maxCol - cx) * SP;
        const halfH = Math.max(cy - b.minRow, b.maxRow - cy) * SP;
        return {
            targetCX: cx * SP,
            targetCY: cy * SP,
            fitZoom: Math.min((viewport.width * targetCoverageX) / (2 * halfW), (viewport.height * targetCoverageY) / (2 * halfH), CAMERA_CONFIG.MAX_ZOOM_FIT),
        };
    }
    return {
        targetCX: (b.minCol + b.maxCol + 1) / 2 * SP,
        targetCY: (b.minRow + b.maxRow + 1) / 2 * SP,
        fitZoom: Math.min((viewport.width * targetCoverageX) / bbW, (viewport.height * targetCoverageY) / bbH, CAMERA_CONFIG.MAX_ZOOM_FIT),
    };
}

// Coordinate text grows when zoomed out so it stays readable; quantised so zooming doesn't
// regenerate the layer on every frame.
// one step of a critically damped spring (exact for any dt): error e and velocity v towards 0
const critStep = (e0, v0, w, dt) => {
    const c = v0 + w * e0, d = Math.exp(-w * dt);
    return [(e0 + c * dt) * d, (v0 - w * c * dt) * d];
};
const coordScaleFor = (z) => Math.min(3, Math.max(1, Math.round(4 / (z || 1)) / 4));

export function PcbCanvas({
    components,
    partImages = null, // { [componentId]: photo record } drawn inside the parts
    wires,
    cols,
    rows,
    selectedId,
    onSelect,
    activeNets,
    keepNets,
    onMove,
    onRotate,
    onMoveEnd,
    tick,
    isProcessing,
    isInitialProcessing,
    workflowStep,
    snapCounter,
    onManualRoute,
    onPreviewRoute,
    previewPath,
    onSelectNet,
    activePin,
    boardView = null, // physical board outline + hole coordinates (see useBoardView)
    side = 'top',
    onToggleSide,
    onToggleCoords,     // 'bottom': solder side, mirrored left/right like the board turned over (view only)
    conflicts = null, // live search state: { cells: [{col,row}], parts: [id] } to draw in red
}) {
    const svgRef = useRef(null);
    const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
    const [camera, setCamera] = useState(() => {
        const saved = localStorage.getItem('pcb_camera_state');
        if (saved) {
            try {
                const s = JSON.parse(saved);
                s.z = clampZoom(s.z || 1);
                return s;
            } catch (e) {
                console.warn("Failed to parse camera state:", e);
            }
        }
        return { x: 0, y: 0, z: 1 };
    });
    // From the camera as painted (paintCamera), not the committed state: that one lags until the
    // camera has stood still, and a load animating in from far out kept the text 3x big all the way.
    const [coordScale, setCoordScale] = useState(() => coordScaleFor(camera.z));
    const [isPanning, setIsPanning] = useState(false);
    const lastPos = useRef({ x: 0, y: 0 });
    const activePointers = useRef(new Map());
    const pinchRef = useRef(null);
    const [draggingId, setDraggingId] = useState(null);
    const draggingRef = useRef(null);
    const dragMoved = useRef(false);
    const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
    const [routingPos, setRoutingPos] = useState(null); // Local mouse tracking for routing
    const [joinNet, setJoinNet] = useState(null); // net under the mouse while drawing (wire or pin)

    // every page load fits the board into the free canvas, centred: a camera saved before a resize,
    // a rotation or a changed board left it small and off-centre (top left)
    const hasInitializedFit = useRef(false);

    // Pan/zoom never re-render React: applyCamera writes the transform, the hole-grid background
    // and the vignette straight to the DOM, and commits the camera to React state only once the
    // view has been still for a moment (for zoom-dependent label sizes and persistence).
    const camRef = useRef(camera);
    const gRef = useRef(null);
    const holesRef = useRef(null);
    const vignetteRef = useRef(null);
    const holesLitRef = useRef(null);
    const footprintRef = useRef(null); // board outline in board px {x0,y0,x1,y1}; holes inside it are drawn bright
    const boundsRef = useRef(null);
    const prevLabelIndices = useRef({});
    const commitTimer = useRef(null);
    const paintCamera = useCallback(() => {
        const cam = camRef.current;
        setCoordScale(coordScaleFor(cam.z)); // re-renders only when the quantised step changes
        gRef.current?.setAttribute('transform', `translate(${cam.x}, ${cam.y}) scale(${cam.z})`);
        const holes = holesRef.current;
        if (holes) {
            holes.style.backgroundSize = `${SP * cam.z}px ${SP * cam.z}px`;
            holes.style.backgroundPosition = `${cam.x}px ${cam.y}px`;
        }
        const lit = holesLitRef.current, f = footprintRef.current;
        if (lit) {
            if (!f) lit.style.display = 'none';
            else {
                const X0 = cam.x + f.x0 * cam.z, X1 = cam.x + f.x1 * cam.z, Y0 = cam.y + f.y0 * cam.z, Y1 = cam.y + f.y1 * cam.z;
                lit.style.display = '';
                lit.style.backgroundSize = `${SP * cam.z}px ${SP * cam.z}px`;
                lit.style.backgroundPosition = `${cam.x}px ${cam.y}px`;
                lit.style.clipPath = `polygon(${X0}px ${Y0}px, ${X1}px ${Y0}px, ${X1}px ${Y1}px, ${X0}px ${Y1}px)`;
            }
        }
        const v = vignetteRef.current, b = boundsRef.current;
        if (v && b) {
            const cx = ((b.minCol + b.maxCol + 1) / 2) * SP, cy = ((b.minRow + b.maxRow + 1) / 2) * SP;
            const r = Math.max((b.maxCol - b.minCol + 10) * SP / 2, (b.maxRow - b.minRow + 10) * SP / 2, 300) * 3 * cam.z;
            v.style.background = `radial-gradient(circle ${r}px at ${cam.x + cx * cam.z}px ${cam.y + cy * cam.z}px, rgba(0,0,0,0) 40%, rgba(0,0,0,.2) 60%, rgba(0,0,0,.6) 80%, rgba(0,0,0,.9) 100%)`;
        }
    }, []);
    const applyCamera = useCallback((cam) => {
        camRef.current = cam;
        paintCamera();
        clearTimeout(commitTimer.current);
        commitTimer.current = setTimeout(() => setCamera(camRef.current), 150);
    }, [paintCamera]);
    useEffect(() => () => clearTimeout(commitTimer.current), []);

    // Persist camera
    useEffect(() => {
        const timer = setTimeout(() => {
            try {
                localStorage.setItem('pcb_camera_state', JSON.stringify(camera));
            } catch { /* storage unavailable */ }
        }, 500);
        return () => clearTimeout(timer);
    }, [camera]);

    const getMousePos = (e) => {
        if (!svgRef.current) return { x: 0, y: 0 };
        const rect = svgRef.current.getBoundingClientRect();
        return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const handlePointerDown = (e) => {
        // the toolbar sits inside the canvas: capturing the pointer here would steal its clicks
        if (e.target.closest?.('.canvas-controls')) return;
        const pos = getMousePos(e);
        activePointers.current.set(e.pointerId, pos);

        // Multi-touch pinch-to-zoom / 2-finger pan initialization
        if (activePointers.current.size === 2) {
            const pts = Array.from(activePointers.current.values());
            const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
            const cam = camRef.current;
            pinchRef.current = {
                dist: Math.max(dist, 1),
                mid,
                camStart: { ...cam },
                worldMid: { x: (mid.x - cam.x) / cam.z, y: (mid.y - cam.y) / cam.z }
            };
            cancelSnap();
            if ((draggingId || draggingRef.current) && dragMoved.current) onMoveEnd?.();
            dragMoved.current = false;
            draggingRef.current = null;
            setIsPanning(false);
            setDraggingId(null);
            e.currentTarget.setPointerCapture(e.pointerId);
            return;
        }

        if (side === 'bottom') {
            // The solder-side view is mirrored and view-only: every drag pans.
            setIsPanning(true);
            cancelSnap();
            lastPos.current = pos;
            e.currentTarget.setPointerCapture(e.pointerId);
            return;
        }
        const cam = camRef.current;
        const worldY = (pos.y - cam.y) / cam.z;
        const worldX = (pos.x - cam.x) / cam.z;
        const col = Math.floor(worldX / SP);
        const row = Math.floor(worldY / SP);

        const pinHit = hitPin(col, row, components);
        const wireHit = hitWire(col, row, wires);
        const compHit = hitComp(col, row, components);

        // 1. If in routing mode (activePin is set) and hit a pin OR a wire, commit the route
        if (activePin && (pinHit || wireHit)) {
            if (pinHit) {
                // Only commit if it's a DIFFERENT pin
                if (pinHit.compId !== activePin.compId || pinHit.pinIdx !== activePin.pinIdx) {
                    onManualRoute?.(activePin, pinHit, previewPath);
                    onPreviewRoute?.(null);
                }
            } else if (wireHit) {
                onManualRoute?.(activePin, wireHit.net, previewPath);
                onPreviewRoute?.(null);
            }
            return;
        }

        // 2. Clicked while NOT in routing mode
        if (pinHit && selectedId === pinHit.compId) {
            // Already selected and hitting a pin: start routing immediately
            setRoutingPos({ col, row });
            setDraggingId(null);
            onPreviewRoute?.(pinHit, { col, row });
        } else if (compHit) {
            // New component or body click: select only (allows drag)
            setDraggingId(compHit.id);
            draggingRef.current = compHit.id;
            dragMoved.current = false;
            setDragOffset({ x: worldX - compHit.ox * SP, y: worldY - compHit.oy * SP });
            onSelect?.(compHit.id);
            // If we were routing and clicked another component, cancel routing
            if (activePin) {
                onPreviewRoute?.(null);
            }
        } else {
            // Empty space: Pan and Reset ALL
            setIsPanning(true);
            cancelSnap();
            lastPos.current = pos;
            onSelect?.(null);
            onSelectNet?.(null);
            onPreviewRoute?.(null);
        }
        e.currentTarget.setPointerCapture(e.pointerId);
    };

    const handlePointerMove = (e) => {
        const pos = getMousePos(e);
        if (activePointers.current.has(e.pointerId)) {
            activePointers.current.set(e.pointerId, pos);
        }

        // Multi-touch pinch zoom & pan handling
        if (activePointers.current.size >= 2 && pinchRef.current) {
            const pts = Array.from(activePointers.current.values());
            const curDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            const curMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
            const { dist: startDist, camStart, worldMid } = pinchRef.current;
            const scale = curDist / startDist;
            const newZ = clampZoom(camStart.z * scale);
            const newX = curMid.x - worldMid.x * newZ;
            const newY = curMid.y - worldMid.y * newZ;
            applyCamera({ x: newX, y: newY, z: newZ });
            simPan.current = { x: newX, y: newY };
            simZoom.current = newZ;
            return;
        }

        const cam = camRef.current;
        const worldY = (pos.y - cam.y) / cam.z;
        const worldX = (pos.x - cam.x) / cam.z;
        const col = Math.floor(worldX / SP);
        const row = Math.floor(worldY / SP);

        if (activePin) {
            if (!routingPos || routingPos.col !== col || routingPos.row !== row) {
                setRoutingPos({ col, row });
                const targetWire = hitWire(col, row, wires);
                setJoinNet(targetWire?.net || hitPin(col, row, components)?.pin?.net || null);
                onPreviewRoute?.(activePin, { col, row }, targetWire?.net);
            }
        } else if (draggingId) {
            const nx = Math.round((worldX - dragOffset.x) / SP);
            const ny = Math.round((worldY - dragOffset.y) / SP);
            // only when the part actually lands on another hole: every move re-routes and re-renders the app
            const dc = components.find(c => c.id === draggingId);
            if (!dc || dc.ox !== nx || dc.oy !== ny) {
                dragMoved.current = true;
                onMove?.(draggingId, nx, ny);
            }
        } else if (isPanning) {
            const cam = camRef.current;
            const newP = {
                x: cam.x + (pos.x - lastPos.current.x),
                y: cam.y + (pos.y - lastPos.current.y)
            };
            applyCamera({ ...cam, x: newP.x, y: newP.y });
            lastPos.current = pos;
            simPan.current = { ...newP };
        }
    };

    const handlePointerUp = (e) => {
        activePointers.current.delete(e.pointerId);
        if (activePointers.current.size < 2) {
            pinchRef.current = null;
        }
        if (activePointers.current.size === 1) {
            const remaining = Array.from(activePointers.current.values())[0];
            lastPos.current = remaining;
        }
        if ((draggingId || draggingRef.current) && dragMoved.current) onMoveEnd?.();
        dragMoved.current = false;
        draggingRef.current = null;
        setDraggingId(null);
        setIsPanning(false);
        const target = e.currentTarget;
        if (target && target.hasPointerCapture && target.hasPointerCapture(e.pointerId)) {
            target.releasePointerCapture(e.pointerId);
        }
    };

// Keyboard ESC to cancel routing
    useEffect(() => {
        const handleEsc = (e) => {
            if (e.key === 'Escape' && activePin) {
                onPreviewRoute?.(null);
            }
        };
        window.addEventListener('keydown', handleEsc);
        return () => window.removeEventListener('keydown', handleEsc);
    }, [activePin, onPreviewRoute]);

    const handleMouseDown = (e) => {
        if (e.button === 2 && draggingId) {
            onRotate?.(draggingId);
            e.preventDefault();
            e.stopPropagation();
        }
    };

    const [trackingMode, setTrackingMode] = useState(TRACKING_MODES.NONE);
    const [isAutoTracking, setIsAutoTracking] = useState(true);

    useEffect(() => {
        if (!svgRef.current) return;
        const resizeObs = new ResizeObserver(entries => {
            const entry = entries[0];
            if (entry) {
                setViewportSize({
                    width: Math.round(entry.contentRect.width),
                    height: Math.round(entry.contentRect.height)
                });
            }
        });
        resizeObs.observe(svgRef.current);
        return () => resizeObs.disconnect();
    }, []);

    // Physical board frame (outline + hole coordinates). Only computed when the user opted in,
    // so the default canvas is unchanged.
    const showBoardLayer = !!(boardView && (boardView.showCoords || boardView.boardCols || boardView.boardRows));
    const boardFrame = useMemo(() => {
        void tick;
        return showBoardLayer ? computeBoardFrame(components, wires, boardView) : null;
    }, [showBoardLayer, components, wires, boardView, tick]);

    // `tick` is load-bearing: the engine mutates the components/wires arrays in place and only
    // bumps tick, so the array references alone don't change when the board does. Each memo
    // reads tick explicitly so the dependency is real (an exhaustive-deps suppression would
    // also switch off the React Compiler lint rules for this whole component).
    // Solder side: mirror every column about the layout's bounds (same convention as the export).
    const solder = side === 'bottom';
    const mCenter = useMemo(() => {
        void tick;
        let minC = Infinity, maxC = -Infinity;
        for (const c of components) {
            minC = Math.min(minC, c.ox);
            maxC = Math.max(maxC, c.ox + c.w);
        }
        for (const w of wires) {
            if (!w.path) continue;
            for (const p of w.path) {
                minC = Math.min(minC, p.col);
                maxC = Math.max(maxC, p.col + 1);
            }
        }
        if (boardFrame?.sized) {
            minC = Math.min(minC, boardFrame.c0);
            maxC = Math.max(maxC, boardFrame.c0 + boardFrame.cols);
        }
        return isFinite(minC) ? minC + maxC : cols;
    }, [components, wires, boardFrame, tick, cols]);
    // drawing a wire that would join another net: that net already shows in the colour it gets on
    // release (handleManualRoute renames it to the start net), its wires and pins alike, but stays
    // passive: only the net being drawn glows
    const startNet = activePin?.pin?.net || null;
    const joining = activePin && previewPath?.length && joinNet && joinNet !== startNet ? joinNet : null;
    const shown = useMemo(() => {
        void tick;
        if (!joining || !startNet) return { components, wires };
        return {
            components: components.map(c => c.pins.some(p => p.net === joining)
                ? { ...c, pins: c.pins.map(p => (p.net === joining ? { ...p, net: startNet + COLOR_OF } : p)) } : c),
            wires: wires.map(w => (w.net === joining ? { ...w, net: startNet + COLOR_OF } : w)),
        };
    }, [components, wires, joining, startNet, tick]);
    const view = useMemo(() => {
        void tick;
        if (!solder) return shown;
        const { components, wires } = shown;
        return {
            components: components.map(c => ({ ...c, ox: mCenter - c.ox - c.w, pins: c.pins.map(p => ({ ...p, col: mCenter - p.col - 1 })) })),
            wires: wires.map(w => ({ ...w, path: w.path?.map(pt => ({ ...pt, col: mCenter - pt.col - 1 })) })),
        };
    }, [solder, shown, mCenter, tick]);

    const bounds = useMemo(() => {
        void tick; // the engine moves parts in place (manual wires, a Compact that keeps its start)
        if (components.length === 0 && wires.length === 0) {
            return { minCol: 0, minRow: 0, maxCol: cols, maxRow: rows };
        }
        let minCol = Infinity, minRow = Infinity, maxCol = -Infinity, maxRow = -Infinity;
        for (const c of components) {
            minCol = Math.min(minCol, c.ox);
            minRow = Math.min(minRow, c.oy);
            maxCol = Math.max(maxCol, c.ox + c.w);
            maxRow = Math.max(maxRow, c.oy + c.h);
        }
        for (const w of wires) {
            if (!w.path) continue;
            for (const p of w.path) {
                minCol = Math.min(minCol, p.col);
                minRow = Math.min(minRow, p.row);
                maxCol = Math.max(maxCol, p.col + 1);
                maxRow = Math.max(maxRow, p.row + 1);
            }
        }
        const core = { minCol, minRow, maxCol, maxRow };
        // Part name tags outside their parts belong to the picture too (else Fit cuts them off).
        // Laid out on the drawn (possibly mirrored) parts; the layout's own extent is the same
        // both ways round, as the mirror axis is its centre.
        const tags = layoutPartLabels(view.components, { wires: view.wires });
        for (const id in tags) {
            const L = tags[id];
            if (L.mode !== 'out') continue;
            minCol = Math.min(minCol, Math.floor(L.x / SP));
            minRow = Math.min(minRow, Math.floor(L.y / SP));
            maxCol = Math.max(maxCol, Math.ceil((L.x + L.w) / SP));
            maxRow = Math.max(maxRow, Math.ceil((L.y + L.h) / SP));
        }
        if (boardFrame) {
            // Frame the whole physical board plus its label strips, not just the layout.
            const g = coordGutters(boardFrame, boardView, side);
            const ext = (px) => Math.ceil(px / SP);
            minCol = Math.min(minCol, boardFrame.c0 - ext(g.left));
            minRow = Math.min(minRow, boardFrame.r0 - ext(g.top));
            maxCol = Math.max(maxCol, boardFrame.c0 + boardFrame.cols + ext(g.right));
            maxRow = Math.max(maxRow, boardFrame.r0 + boardFrame.rows + ext(g.bottom));
        }
        if (minCol === maxCol) maxCol += 1;
        if (minRow === maxRow) maxRow += 1;
        return { minCol, minRow, maxCol, maxRow, core };
    }, [components, wires, cols, rows, boardFrame, boardView, side, tick, view]);

    const lastSnapStep = useRef(0);
    const lastSnapCounter = useRef(0);
    const wasProcessing = useRef(false);

    // the user's own zoom/pan wins over a running snap: it ends at once (the ref also stops the
    // frame that may still run before React re-renders with NONE)
    const snapCancelled = useRef(false);
    const startSnap = useCallback(() => {
        if (!bounds) return;
        if (viewportSize.width === 0) return; // Prevent infinity zoom on initial load
        snapCancelled.current = false;
        setTrackingMode(TRACKING_MODES.SNAP);
    }, [bounds, viewportSize]);
    const cancelSnap = useCallback(() => {
        snapCancelled.current = true;
        setTrackingMode(m => (m === TRACKING_MODES.SNAP ? TRACKING_MODES.NONE : m));
    }, []);

    useEffect(() => {
        const isMilestone = (workflowStep === 1 || workflowStep === 2) && workflowStep !== lastSnapStep.current;
        const isCounterJump = snapCounter !== lastSnapCounter.current;
        const justFinished = wasProcessing.current && !isProcessing;

        // Conditions for an automatic snap
        const shouldSnap = isMilestone || isCounterJump || justFinished || isInitialProcessing || (!hasInitializedFit.current && bounds);

        let snapStarted = false;
        if (shouldSnap && viewportSize.width > 0) {
            // with auto-tracking off the camera stays put (only the very first fit still frames the board)
            if (isAutoTracking || !hasInitializedFit.current) {
                startSnap();
                snapStarted = true;
            }
            hasInitializedFit.current = true;
            lastSnapStep.current = workflowStep;
            lastSnapCounter.current = snapCounter;
        }

        // Live Mode Detection
        const isAiphase = (workflowStep === 3 || workflowStep === 4) || (isProcessing && !isInitialProcessing);
        const shouldBeLive = isAiphase && isProcessing && isAutoTracking;

        if (shouldBeLive && trackingMode !== TRACKING_MODES.LIVE && !draggingId && trackingMode !== TRACKING_MODES.SNAP) {
            setTrackingMode(TRACKING_MODES.LIVE);
        } else if (!shouldBeLive && trackingMode === TRACKING_MODES.LIVE && !snapStarted) {
            // When processing ends, `trackingMode` here is still the stale LIVE value; switching
            // to NONE would override the SNAP that startSnap() just requested, leaving the camera
            // wherever live tracking happened to stop instead of framing the final layout.
            setTrackingMode(TRACKING_MODES.NONE);
        }

        wasProcessing.current = isProcessing;
        if (workflowStep === 0) {
            lastSnapStep.current = 0;
            lastSnapCounter.current = 0;
            hasInitializedFit.current = false;
            localStorage.removeItem('pcb_camera_state');
        }
    }, [workflowStep, snapCounter, isInitialProcessing, isProcessing, isAutoTracking, draggingId, bounds, viewportSize, startSnap, trackingMode]);

    const zoomVelRef = useRef(0);
    const snapPosVelRef = useRef({ x: 0, y: 0 }); // screen velocity of the board centre during a snap
    const panVelRef = useRef({ x: 0, y: 0 });
    const smoothCenterRef = useRef({ x: 0, y: 0 });
    const targetBoundsRef = useRef(null);
    const lastTimeRef = useRef(0);
    const simPan = useRef({ x: camera.x, y: camera.y });
    const simZoom = useRef(camera.z);

    const lastUpdateKeyRef = useRef("");
    const zoomCountRef = useRef(0);
    const panCountRef = useRef(0);

    useEffect(() => { targetBoundsRef.current = bounds; }, [bounds]);


    // Touch: holding a board button (~450 ms) shows its title in a bubble (there is no hover on a
    // phone); the press that showed it does not also trigger the button.
    const ctlHold = useRef({ timer: 0, hide: 0, x: 0, y: 0, fired: false, touch: false });
    const [ctlHint, setCtlHint] = useState(null);
    const ctlRelease = useCallback(() => {
        const h = ctlHold.current;
        clearTimeout(h.timer);
        if (h.fired) { clearTimeout(h.hide); h.hide = setTimeout(() => setCtlHint(null), 150); }
    }, []);
    const ctlPress = useCallback((e) => {
        const h = ctlHold.current;
        h.touch = e.pointerType === 'touch';
        h.fired = false;
        clearTimeout(h.timer); clearTimeout(h.hide);
        const btn = e.target.closest?.('.cbtn');
        if (!h.touch || !btn || !btn.title) return;
        h.x = e.clientX; h.y = e.clientY;
        h.timer = setTimeout(() => {
            h.fired = true;
            setCtlHint(btn.title);
            clearTimeout(h.hide); h.hide = setTimeout(() => setCtlHint(null), 1500);
        }, 450);
    }, []);
    const ctlMove = useCallback((e) => {
        const h = ctlHold.current;
        if (h.timer && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 10) { clearTimeout(h.timer); h.timer = 0; }
    }, []);
    useEffect(() => () => { clearTimeout(ctlHold.current.timer); clearTimeout(ctlHold.current.hide); }, []);

    const updatePhysics = useCallback((time) => {
        if (!svgRef.current) return;
        if (!lastTimeRef.current) lastTimeRef.current = time;
        const dt = Math.min((time - lastTimeRef.current) / 1000, 0.1);
        lastTimeRef.current = time;

        const viewport = viewportSize;
        if (viewport.width === 0) {
            return;
        }

        const isSnap = trackingMode === TRACKING_MODES.SNAP;
        if (isSnap && snapCancelled.current) return;
        const isLive = trackingMode === TRACKING_MODES.LIVE;
        // a snap runs whatever auto-tracking says (Center board must always work); only following a run needs it
        const shouldApplyPhysics = (isSnap || (isLive && isAutoTracking)) && !isPanning && !draggingId;

        if (shouldApplyPhysics) {
            let targetCX, targetCY, fitZoom;
            const b = targetBoundsRef.current;

            // always the current bounds: a snap requested while the engine's new board is still
            // arriving (load, end of a run) must fit the board that ends up there, not the old one
            // a snap frames the board in the part of the canvas the result card leaves free
            // (phones: the run's progress panel is as tall as its content, ProcessingBar writes it into --pb-h)
            const pbHeight = !isProcessing ? 0
                : (isMobile() && parseFloat(svgRef.current?.closest('#ca-col')?.style.getPropertyValue('--pb-h'))) || 240;
            // phone upright, live: zoom to the part of the canvas above the progress panel
            const upright = isPortraitPhone();
            let snapView;
            if (isSnap) {
                const card = resultCardInset(svgRef.current);
                let inset = Math.max(card, dockInset(svgRef.current));
                if (upright && b) {
                    // the button pill only matters when the board would reach it: otherwise the board
                    // is centred between the top bar and the tabs and the pill floats in free space
                    const tabsOnly = Math.max(card, dockInset(svgRef.current, false));
                    const v = { width: viewport.width, height: viewport.height - tabsOnly };
                    const z = fitView(b, v).fitZoom;
                    const bbH = b.core ? 2 * Math.max((b.core.minRow + b.core.maxRow) / 2 - b.minRow, b.maxRow - (b.core.minRow + b.core.maxRow) / 2) * SP : (b.maxRow - b.minRow + 1) * SP;
                    if (v.height / 2 + (bbH * z) / 2 < viewport.height - inset) inset = tabsOnly;
                }
                snapView = { width: viewport.width, height: viewport.height - inset };
            } else snapView = upright ? { width: viewport.width, height: viewport.height - pbHeight } : viewport;
            if (b) ({ targetCX, targetCY, fitZoom } = fitView(b, snapView, isSnap));
            else return;

            const curZ = simZoom.current;
            let nextZ = curZ;

            // 1. DERIVE NEXT ZOOM
            // a critically damped spring, stepped exactly (no overshoot, no bounce back):
            // z'' = k (fit - z) - 2 w z', w = sqrt(k)
            const w = Math.sqrt(CAMERA_CONFIG.ZOOM_STRENGTH), decay = Math.exp(-w * dt);
            if (isSnap || zoomCountRef.current > CAMERA_CONFIG.ZOOM_VIOLATION_THRESHOLD) {
                let e;
                [e, zoomVelRef.current] = critStep(curZ - fitZoom, zoomVelRef.current, w, dt);
                nextZ = fitZoom + e;
            } else {
                zoomVelRef.current *= decay * decay;
                nextZ = curZ + zoomVelRef.current * dt;
            }

            // 2. DERIVE NEXT PAN (Using nextZ for Snap to prevent wobble)
            if (isLive && upright) {
                // phone upright during a run: the desktop's chase (dead zones, thresholds) left the
                // moving board off centre on the narrow screen. Glide straight to the fit above the
                // progress panel instead (time constant ~0.3 s); the bounds already hold the part labels.
                const k = 1 - Math.exp(-dt * 3.5);
                nextZ = curZ + (fitZoom * 0.97 - curZ) * k;
                zoomVelRef.current = 0;
                smoothCenterRef.current.x += (targetCX - smoothCenterRef.current.x) * k;
                smoothCenterRef.current.y += (targetCY - smoothCenterRef.current.y) * k;
                simPan.current.x = viewport.width / 2 - smoothCenterRef.current.x * nextZ;
                simPan.current.y = snapView.height / 2 - smoothCenterRef.current.y * nextZ;
            } else if (isSnap) {
                // the board centre glides on screen to the middle of the free area with the same
                // spring as the zoom, so both arrive together (a pan away is animated back, not jumped)
                const sv = snapPosVelRef.current;
                const [ex, vx] = critStep(targetCX * curZ + simPan.current.x - viewport.width / 2, sv.x, w, dt);
                const [ey, vy] = critStep(targetCY * curZ + simPan.current.y - snapView.height / 2, sv.y, w, dt);
                snapPosVelRef.current = { x: vx, y: vy };
                simPan.current.x = viewport.width / 2 + ex - targetCX * nextZ;
                simPan.current.y = snapView.height / 2 + ey - targetCY * nextZ;
                smoothCenterRef.current = { x: targetCX, y: targetCY };
            } else {
                const worldCX = smoothCenterRef.current.x;
                const worldCY = smoothCenterRef.current.y;

                // Adaptive Viewport: Dodge the bottom bar if it's there
                const targetAvailableHeight = viewport.height - pbHeight;

                const targetViewportCX = viewport.width / 2;
                const targetViewportCY = targetAvailableHeight / 2;

                const bbW = (b.maxCol - b.minCol + 1) * SP;
                const bbH = (b.maxRow - b.minRow + 1) * SP;

                // Track against the current available area
                const currentCoverage = Math.max((bbW * curZ) / viewport.width, (bbH * curZ) / targetAvailableHeight);
                const errorX = targetViewportCX - (worldCX * curZ + simPan.current.x);
                const errorY = targetViewportCY - (worldCY * curZ + simPan.current.y);

                const deadzoneX = viewport.width * CAMERA_CONFIG.PAN_DEADZONE_X;
                const deadzoneY = targetAvailableHeight * CAMERA_CONFIG.PAN_DEADZONE_Y;

                const mobile = isMobile();
                const zoomOutThresh = mobile ? 0.95 : CAMERA_CONFIG.ZOOM_OUT_THRESHOLD;
                const zoomInThresh = mobile ? 0.65 : CAMERA_CONFIG.ZOOM_IN_THRESHOLD;
                const isZoomViolated = currentCoverage > zoomOutThresh || currentCoverage < zoomInThresh;
                const isPanViolated = Math.abs(errorX) > deadzoneX || Math.abs(errorY) > deadzoneY;

                const updateKey = `zV:${isZoomViolated}-pV:${isPanViolated}-b:${b.minCol},${b.minRow}`;
                if (updateKey !== lastUpdateKeyRef.current) {
                    zoomCountRef.current = isZoomViolated ? zoomCountRef.current + 1 : 0;
                    panCountRef.current = isPanViolated ? panCountRef.current + 1 : 0;
                    lastUpdateKeyRef.current = updateKey;
                }

                let panAccX = 0, panAccY = 0;
                if (panCountRef.current > CAMERA_CONFIG.PAN_VIOLATION_THRESHOLD) {
                    panAccX = errorX * CAMERA_CONFIG.PAN_STRENGTH;
                    panAccY = errorY * CAMERA_CONFIG.PAN_STRENGTH;
                }

                const panDamping = Math.exp(-2 * Math.sqrt(CAMERA_CONFIG.PAN_STRENGTH) * dt); // critical
                panVelRef.current.x = (panVelRef.current.x + panAccX * dt) * panDamping;
                panVelRef.current.y = (panVelRef.current.y + panAccY * dt) * panDamping;

                simPan.current.x += panVelRef.current.x * dt;
                simPan.current.y += panVelRef.current.y * dt;
                smoothCenterRef.current.x += (targetCX - smoothCenterRef.current.x) * CAMERA_CONFIG.CENTER_FOLLOW_STRENGTH * dt;
                smoothCenterRef.current.y += (targetCY - smoothCenterRef.current.y) * CAMERA_CONFIG.CENTER_FOLLOW_STRENGTH * dt;
            }

            // 3. COMMIT ATOMIC STATE
            simZoom.current = nextZ;
            applyCamera({ x: simPan.current.x, y: simPan.current.y, z: simZoom.current });

            const posErr = Math.hypot(targetCX * nextZ + simPan.current.x - viewport.width / 2, targetCY * nextZ + simPan.current.y - snapView.height / 2);
            if (isSnap && Math.abs(fitZoom - simZoom.current) < 0.002 * fitZoom && posErr < 0.5) {
                // the spring's tail is invisible: land exactly and stop (the camera is committed then)
                simZoom.current = fitZoom; zoomVelRef.current = 0; snapPosVelRef.current = { x: 0, y: 0 };
                simPan.current.x = viewport.width / 2 - targetCX * fitZoom;
                simPan.current.y = snapView.height / 2 - targetCY * fitZoom;
                applyCamera({ x: simPan.current.x, y: simPan.current.y, z: fitZoom });
                setTrackingMode(TRACKING_MODES.NONE);
            }
        }
    }, [trackingMode, isAutoTracking, isPanning, draggingId, viewportSize, isProcessing, applyCamera]);


    useEffect(() => {
        let rAF;
        const loop = (time) => {
            if (trackingMode !== TRACKING_MODES.NONE) {
                updatePhysics(time);
                rAF = requestAnimationFrame(loop);
            }
        };

        if (trackingMode !== TRACKING_MODES.NONE) {
            lastTimeRef.current = performance.now();
            rAF = requestAnimationFrame(loop);
        } else {
            zoomVelRef.current = 0;
            panVelRef.current = { x: 0, y: 0 };
            snapPosVelRef.current = { x: 0, y: 0 };
            lastTimeRef.current = 0;
        }
        return () => {
            if (rAF) cancelAnimationFrame(rAF);
        };
    }, [trackingMode, updatePhysics]);


    // Keep the vignette centred on the board; repaint whenever React renders (data changed).
    const footprint = useMemo(() => {
        void tick;
        const B = 50000;
        if (boardFrame?.sized) {
            const mirror = solder;
            const x0 = (mirror ? Math.min(...[boardFrame.c0, boardFrame.c0 + boardFrame.cols - 1].map(c => (mCenter - c - 1) * SP)) : boardFrame.c0 * SP);
            const y0 = boardFrame.r0 * SP, w = boardFrame.cols * SP, h = boardFrame.rows * SP;
            return {
                x0: boardFrame.sizedC ? x0 - 3 : -B, x1: boardFrame.sizedC ? x0 + w + 3 : B,
                y0: boardFrame.sizedR ? y0 - 3 : -B, y1: boardFrame.sizedR ? y0 + h + 3 : B,
            };
        }
        const b = layoutBounds(view.components, view.wires);
        if (!b) return null;
        return { x0: b.minC * SP - 3, y0: b.minR * SP - 3, x1: b.maxC * SP + 3, y1: b.maxR * SP + 3 };
    }, [boardFrame, solder, mCenter, view, tick]);
    useLayoutEffect(() => { boundsRef.current = bounds; footprintRef.current = footprint; paintCamera(); });
    // component side: the glowing nets lie above the part bodies (a body's shade dulled them), their
    // pins again on top; on the solder side all copper is above the outlines anyway
    const wiresSvg = useMemo(() => { void tick; return generateWiresSVG(view.wires, activeNets, { solderSide: solder, layer: solder ? undefined : 'rest', keepNets }); }, [view, activeNets, keepNets, solder, tick]);
    const activeWiresSvg = useMemo(() => {
        void tick;
        if (solder || !activeNets?.length) return '';
        return generateWiresSVG(view.wires, activeNets, { layer: 'active' }) + activeNetPinsSVG(shown.components, activeNets, activePin);
    }, [view, shown, activeNets, solder, tick, activePin]);
    const ratsnestSvg = useMemo(() => { void tick; return solder ? '' : generateRatsnestSVG(components, wires); }, [solder, components, wires, tick]);
    const labelKey = useMemo(() => {
        void tick;
        return `${solder ? 's' : 't'}:${mCenter}:` + view.components.map(c =>
            `${c.id}/${c.ox}/${c.oy}/${c.w}/${c.h}/${c.name || ''}/${c.value || ''}/` +
            (c.pins ? c.pins.map(p => `${p.col},${p.row}`).join(';') : '')
        ).join('|');
    }, [view.components, solder, mCenter, tick]);

    // the hole-coordinate strips around the board are drawn over the parts: tags keep off them
    const labelAvoid = useMemo(() => {
        if (!boardFrame) return [];
        const g = coordGutters(boardFrame, boardView, side, coordScale);
        const left = solder ? mCenter - boardFrame.c0 - boardFrame.cols : boardFrame.c0;
        const X0 = left * SP, X1 = X0 + boardFrame.cols * SP, Y0 = boardFrame.r0 * SP, Y1 = Y0 + boardFrame.rows * SP;
        return [
            { x: X0 - g.left, y: Y0 - g.top, w: X1 - X0 + g.left + g.right, h: g.top },
            { x: X0 - g.left, y: Y1, w: X1 - X0 + g.left + g.right, h: g.bottom },
            { x: X0 - g.left, y: Y0, w: g.left, h: Y1 - Y0 },
            { x: X1, y: Y0, w: g.right, h: Y1 - Y0 },
        ].filter(r => r.w > 0 && r.h > 0);
    }, [boardFrame, boardView, side, coordScale, solder, mCenter]);
    const partLabels = useMemo(() => {
        void labelKey;
        return layoutPartLabels(view.components, { prevIndices: prevLabelIndices.current, avoid: labelAvoid, wires: view.wires });
    }, [labelKey, view.components, view.wires, labelAvoid]);

    const compsSplit = useMemo(() => {
        void tick;
        // the outside tags in a layer of their own above every part: a neighbour drawn later covered them
        const tags = partTagsSVG(view.components, partLabels);
        if (!solder) {
            // labels apart, so a glowing net (drawn above the bodies) runs under them
            const parts = shown.components.map(c => renderCompSVG(c, c.id === selectedId, activePin, partImages?.[c.id], partLabels[c.id], { activeNets, keepNets, tagsApart: true, split: true, padsApart: true }));
            return { base: parts.map(r => r.base).join(''), pads: parts.map(r => r.pads).join(''), labels: parts.map(r => r.labels).join(''), tags };
        }
        // solder side: part outlines under the copper, labels on top
        const parts = view.components.map(c => renderCompSVG(c, 'split', null, null, partLabels[c.id], { activeNets, tagsApart: true }));
        return { base: parts.map(r => r.base).join(''), labels: parts.map(r => r.labels).join(''), tags };
    }, [solder, view.components, shown, selectedId, activePin, tick, partImages, partLabels, activeNets, keepNets]);
    const conflictsSvg = useMemo(() => {
        if (!conflicts || solder) return '';
        const ids = new Set(conflicts.parts);
        let out = '';
        for (const c of components) if (ids.has(c.id)) out += `<rect x="${c.ox * SP + 2}" y="${c.oy * SP + 2}" width="${c.w * SP - 4}" height="${c.h * SP - 4}" rx="6" fill="rgba(248,81,73,0.12)" stroke="#f85149" stroke-width="2" stroke-dasharray="5 4"/>`;
        for (const p of conflicts.cells) out += `<circle class="conflict-cell" cx="${p.col * SP + SP / 2}" cy="${p.row * SP + SP / 2}" r="${SP * 0.42}" fill="rgba(248,81,73,0.25)" stroke="#f85149" stroke-width="2"/>`;
        return out;
    }, [conflicts, components, solder]);
    const boundingBoxSvg = useMemo(() => { void tick; return generateBoundingBoxSVG(components, wires); }, [components, wires, tick]);
    const coordsSvg = useMemo(() => {
        void tick;
        return generateCoordinatesSVG({ frame: boardFrame, view: boardView, components, side, mCenter, scale: coordScale, dimOutside: true });
    }, [boardFrame, boardView, components, side, mCenter, coordScale, tick]);

    // Re-frame the camera when the board settings change the visible extent.
    const boardKey = boardFrame ? `${boardView.boardCols}x${boardView.boardRows}+${boardView.margin}:${boardView.showCoords}` : '';
    const lastBoardKey = useRef(boardKey);
    useEffect(() => {
        if (boardKey === lastBoardKey.current || viewportSize.width === 0) return;
        lastBoardKey.current = boardKey;
        startSnap();
    }, [boardKey, startSnap, viewportSize.width]);

    // Wheel zoom. Registered natively with { passive: false }: React attaches onWheel as a
    // passive listener, so preventDefault() there only logs an error and the page (or the
    // stacked phone layout) scrolls along while zooming.
    const containerRef = useRef(null);
    // zoom by `factor` keeping screen point `pos` fixed (default: the canvas centre)
    const zoomAt = useCallback((factor, pos) => {
        const rect = svgRef.current?.getBoundingClientRect();
        if (!rect) return;
        const { x, y } = pos || { x: rect.width / 2, y: rect.height / 2 };
        const curZ = simZoom.current || 1;
        const curP = simPan.current;
        const newZ = clampZoom(curZ * factor);
        cancelSnap();
        /* eslint-disable react-hooks/immutability */
        simPan.current = { x: x - (x - curP.x) * (newZ / curZ), y: y - (y - curP.y) * (newZ / curZ) };
        simZoom.current = newZ;
        /* eslint-enable react-hooks/immutability */
        applyCamera({ ...simPan.current, z: newZ });
    }, [applyCamera, cancelSnap]);
    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        const onWheel = (e) => {
            e.preventDefault();
            const rect = svgRef.current?.getBoundingClientRect();
            if (!rect) return;
            zoomAt(e.deltaY > 0 ? 0.9 : 1.1, { x: e.clientX - rect.left, y: e.clientY - rect.top });
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [zoomAt]);


    return (
        <div ref={containerRef} className={`canvas-container ${isProcessing ? 'pb-active' : ''}`} onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={handlePointerUp} onPointerLeave={handlePointerUp} onMouseDown={handleMouseDown} onContextMenu={(e) => e.preventDefault()} style={{ width: '100%', height: '100%', position: 'relative', overflow: 'hidden', cursor: activePin ? 'crosshair' : (isPanning || draggingId ? 'grabbing' : 'crosshair'), background: '#050706', touchAction: 'none', '--pb-height': '240px' }}>
            <div ref={holesRef} className="holes-layer dim" />
            <div ref={holesLitRef} className="holes-layer lit" />
            <div ref={vignetteRef} className="vignette-layer" />
            <svg ref={svgRef} width="100%" height="100%" style={{ display: 'block', position: 'relative', textRendering: 'geometricPrecision' }}>
                <g ref={gRef}>
                    <g id="main-content">
                        {coordsSvg.board && <Layer html={coordsSvg.board} />}
                        {solder ? <>
                            <Layer html={compsSplit.base} />
                            <Layer html={wiresSvg} />
                            <Layer html={compsSplit.labels} />
                        </> : <>
                            {/* part bodies, then every wire over them, then the pins, the glowing nets, the labels */}
                            <Layer html={compsSplit.base} />
                            <Layer html={wiresSvg} />
                            <Layer html={ratsnestSvg} />
                            <Layer html={compsSplit.pads} />
                            {activeWiresSvg && <Layer html={activeWiresSvg} />}
                            {activePin && (
                            <g className="routing-preview-layer">
                                {(() => {
                                    const segments = [];
                                    let current = [];
                                    let currentCrossing = false;

                                    // Start point
                                    if (previewPath && previewPath.length > 0) {
                                        current.push(previewPath[0]);
                                        currentCrossing = false; // Initial segment is from pin, usually clean
                                    }

                                    for (let i = 1; previewPath && i < previewPath.length; i++) {
                                        const pt = previewPath[i];
                                        const prev = previewPath[i - 1];
                                        const isCross = pt.isCrossing;

                                        if (isCross !== currentCrossing) {
                                            // Close current, start new
                                            segments.push({ path: current, isCrossing: currentCrossing });
                                            current = [prev, pt];
                                            currentCrossing = isCross;
                                        } else {
                                            current.push(pt);
                                        }
                                    }
                                    segments.push({ path: current, isCrossing: currentCrossing });

                                    return segments.map((seg, i) => (
                                        <polyline
                                            key={i}
                                            points={seg.path.map(pt => `${pt.col * SP + SP / 2},${pt.row * SP + SP / 2}`).join(' ')}
                                            fill="none"
                                            stroke={seg.isCrossing ? '#ff2222' : netColor(startNet || joining)}
                                            strokeWidth="5"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            strokeDasharray={seg.isCrossing ? "5 5" : ""}
                                            style={{
                                                pointerEvents: 'none',
                                                filter: `drop-shadow(0 0 8px ${seg.isCrossing ? '#ff2222' : netColor(startNet || joining)})`
                                            }}
                                        />
                                    ));
                                })()}
                            </g>
                        )}
                            <Layer html={compsSplit.labels} />
                            {conflictsSvg && <Layer className="conflicts-layer" html={conflictsSvg} />}
                        </>}
                        <Layer html={compsSplit.tags} />
                        <Layer html={boundingBoxSvg} />
                        {coordsSvg.labels && <Layer html={coordsSvg.labels} />}

                    </g>
                </g>
            </svg>

            {solder && <div className="side-badge">Solder side, mirrored like the board turned over, view only</div>}
            <div className="canvas-controls" onPointerDown={(e) => { e.stopPropagation(); ctlPress(e); }} onMouseDown={(e) => e.stopPropagation()} onPointerUp={(e) => { e.stopPropagation(); ctlRelease(); }}
                onPointerMove={ctlMove} onPointerCancel={ctlRelease} onPointerLeave={ctlRelease}
                onClickCapture={(e) => { if (ctlHold.current.fired) { e.preventDefault(); e.stopPropagation(); ctlHold.current.fired = false; } }}
                onContextMenu={(e) => { if (ctlHold.current.touch) e.preventDefault(); }}>
                {ctlHint && <div className="cbtn-hint" role="status">{ctlHint}</div>}
                <button className={`cbtn coords-btn ${boardView?.showCoords ? 'on' : ''}`} onClick={onToggleCoords} title={boardView?.showCoords ? 'Hide hole coordinates (H)' : 'Show hole coordinates (H); board size and numbering: Export'}>
                    <Hash size={18} />
                </button>
                <button className={`cbtn side-btn ${solder ? 'on' : ''}`} onClick={onToggleSide} title={solder ? 'Show the component side (B)' : 'Show the solder side, mirrored (B)'}>
                    <FlipHorizontal2 size={18} />
                </button>
                <button className="cbtn zoom-btn" onClick={() => zoomAt(1.15)} title="Zoom in">
                    <Plus size={18} />
                </button>
                <button className="cbtn zoom-btn" onClick={() => zoomAt(0.87)} title="Zoom out">
                    <Minus size={18} />
                </button>
                <button className="cbtn" onClick={() => { snapCancelled.current = false; setTrackingMode(TRACKING_MODES.SNAP); }} title="Center board">
                    <Maximize size={18} />
                </button>
                <button className="cbtn track-btn" onClick={() => {
                    const next = !isAutoTracking;
                    setIsAutoTracking(next);
                    if (!next) setTrackingMode(TRACKING_MODES.NONE);
                }} title={isAutoTracking ? "Disable auto-tracking" : "Enable auto-tracking"} style={{ color: isAutoTracking ? 'var(--grn-bright)' : 'inherit' }}>
                    <Crosshair size={18} />
                </button>
            </div>

            <style dangerouslySetInnerHTML={{
                __html: `
                .canvas-container { user-select: none; -webkit-user-select: none; }
                .holes-layer { position: absolute; inset: 0; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='28' height='28'%3E%3Crect width='28' height='28' fill='%231a1208'/%3E%3Ccircle cx='14' cy='14' r='6.16' fill='%23b87333'/%3E%3Ccircle cx='14' cy='14' r='2.52' fill='%230d0a06'/%3E%3C/svg%3E"); background-repeat: repeat; pointer-events: none; }
                .holes-layer.dim { opacity: .35; }
                .vignette-layer { position: absolute; inset: 0; pointer-events: none; }
                .cbtn-hint { position: absolute; right: 0; bottom: calc(100% + 8px); width: max-content; max-width: min(240px, calc(100vw - 16px)); padding: 7px 11px; border-radius: 9px; background: var(--bg4); color: var(--txt0); border: 1px solid var(--border2); box-shadow: 0 6px 20px rgba(0,0,0,.55); font-size: var(--fs-13); line-height: 1.3; pointer-events: none; animation: cbtn-hint-in .12s ease-out; z-index: 3; }
                @keyframes cbtn-hint-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
                .canvas-controls { position: absolute; right: 20px; bottom: 20px; display: flex; flex-direction: column; gap: 8px; z-index: 10; transition: bottom 0.4s cubic-bezier(0.16, 1, 0.3, 1); }
                .canvas-container.pb-active .canvas-controls { bottom: calc(20px + var(--pb-height)); }
                .cbtn.coords-btn.on { color: var(--ui-accent-hover); border-color: rgba(208, 138, 62,.6); }
                .cbtn.side-btn.on { color: var(--org); border-color: rgba(210,153,34,.6); }
                .side-badge { position: absolute; top: 12px; left: 50%; transform: translateX(-50%); z-index: 10; padding: 6px 14px; border-radius: var(--radius-full); background: rgba(13,17,23,.85); border: 1px solid rgba(210,153,34,.5); color: var(--org); font-size: var(--fs-xs); font-weight: 600; white-space: nowrap; pointer-events: none; max-width: calc(100% - 24px); overflow: hidden; text-overflow: ellipsis; }
                .canvas-container .conflict-cell { animation: none; }
                .cbtn { 
                  width: 38px; 
                  height: 38px; 
                  background: var(--glass-bg); 
                  backdrop-filter: blur(8px); 
                  border: 1px solid var(--border); 
                  border-radius: var(--radius-md); 
                  color: var(--txt1); 
                  cursor: pointer; 
                  display: flex; 
                  align-items: center; 
                  justify-content: center; 
                  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease, opacity 0.14s ease, box-shadow 0.14s ease, transform 0.14s ease; 
                  box-shadow: var(--shadow-premium);
                }
                .cbtn:hover { 
                  background: var(--ui-neutral-hover); 
                  color: var(--txt0);
                  transform: scale(1.05);
                  border-color: var(--border2);
                }
                .cbtn:active { transform: scale(0.95); background: var(--ui-neutral-active); }
                .pcb-comp { transition: filter 0.2s ease; }
                .pcb-comp:hover { filter: brightness(1.2); }

                @media ${MOBILE_MQ} {
                  /* one fixed place, top right under the top bar: it no longer moves when the
                     result card, the processing bar or the part actions appear at the bottom */
                  .canvas-controls, .canvas-container.pb-active .canvas-controls {
                    right: max(12px, env(safe-area-inset-right, 0px));
                    top: 56px;
                    bottom: auto;
                    display: grid;
                    grid-template-columns: repeat(2, 44px);
                    gap: 6px;
                    transition: none;
                  }
                  .cbtn {
                    width: 44px;
                    height: 44px;
                    border-radius: var(--radius-md);
                  }
                  .cbtn svg {
                    width: 18px;
                    height: 18px;
                  }
                }
                /* phone sideways: clear of the Inspector edge tab, which sits at mid height */
                @media ${LANDSCAPE_MQ} {
                  .canvas-controls, .canvas-container.pb-active .canvas-controls { right: max(40px, calc(14px + env(safe-area-inset-right))); grid-template-columns: repeat(2, 44px); }
                }
                /* phone upright: coordinates, solder side and fit float as one horizontal pill
                   at the right, just above the Inspector tab (App);
                   zooming is a pinch. Absolute in the canvas, never fixed (a transformed ancestor
                   made fixed elements drift on Android Chrome). */
                @media ${PORTRAIT_MQ} {
                  .canvas-controls, .canvas-container.pb-active .canvas-controls {
                    top: auto; left: auto; right: 6px; bottom: calc(var(--bottom-nav-height) + 2px);
                    display: flex; flex-direction: row; gap: 2px; padding: 3px;
                    background: color-mix(in srgb, var(--bg2), transparent 6%);
                    border: 1px solid var(--border2); border-radius: 13px;
                    box-shadow: 0 4px 16px rgba(0,0,0,.5);
                  }
                  .canvas-controls .cbtn { width: 38px; height: 38px; border: 0; border-radius: 10px; background: transparent; box-shadow: none; backdrop-filter: none; }
                  .canvas-controls .cbtn:active { background: var(--bg4); }
                  .canvas-controls .cbtn.on { background: var(--bg4); }
                  .canvas-controls .zoom-btn, .canvas-controls .track-btn { display: none; }
                  /* while a run is going the pill is hidden (the progress panel rests on the tabs);
                     a panel still shown afterwards gets the pill floating above it */
                  #ca-col:has(#proc-bar.shown) .canvas-controls { bottom: calc(var(--pb-h, 0px) + 8px); }
                  .canvas-container.pb-active .canvas-controls { display: none; }
                  /* a result card over the bottom: the pill sits at the right just above it */
                  #ca-col:has(.result-card) .canvas-controls { bottom: calc(var(--bottom-nav-height, 0px) + 8px + var(--rc-h, 136px) + 8px); }
                }
            `}} />
        </div>
    );
}
