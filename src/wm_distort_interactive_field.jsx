import React, { useMemo, useRef, useState, useEffect } from "react";
import { motion } from "framer-motion";

export default function WMDistortInteractiveField() {
  const svgRef = useRef(null);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;

    const preventScroll = (e) => {
      e.preventDefault();
    };

    svg.addEventListener("touchstart", preventScroll, { passive: false });
    svg.addEventListener("touchmove", preventScroll, { passive: false });

    return () => {
      svg.removeEventListener("touchstart", preventScroll);
      svg.removeEventListener("touchmove", preventScroll);
    };
  }, []);
  const [shape, setShape] = useState("wide");
  const [target, setTarget] = useState({ x: 0, y: 0 });
  const [strength, setStrength] = useState(1.0);
  const [showField, setShowField] = useState(true);
  const [showGrid, setShowGrid] = useState(true);

  const W = 760;
  const H = 560;
  const cx = W / 2;
  const cy = H / 2;
  const scale = 14;

  const screenHeightDeg = 30;
  const phi = 0.618;
  const diameterLength = (screenHeightDeg + screenHeightDeg * phi) / 2;

  const dims = useMemo(() => {
    if (shape === "circle") return { type: "circle", r: diameterLength / 2 };
    if (shape === "square") return { type: "rect", w: diameterLength, h: diameterLength };
    if (shape === "tall") return { type: "rect", w: screenHeightDeg * phi, h: screenHeightDeg };
    return { type: "rect", w: screenHeightDeg, h: screenHeightDeg * phi };
  }, [shape]);

  const px = (x) => cx + x * scale;
  const py = (y) => cy - y * scale;
  const degX = (pxVal) => (pxVal - cx) / scale;
  const degY = (pyVal) => -(pyVal - cy) / scale;

  function insideAperture(x, y) {
    if (dims.type === "circle") return Math.sqrt(x * x + y * y) <= dims.r;
    return Math.abs(x) <= dims.w / 2 && Math.abs(y) <= dims.h / 2;
  }

  function clampToAperture(x, y) {
    if (dims.type === "circle") {
      const r = Math.sqrt(x * x + y * y);
      if (r <= dims.r) return { x, y };
      return { x: (x / r) * dims.r, y: (y / r) * dims.r };
    }
    return {
      x: Math.max(-dims.w / 2, Math.min(dims.w / 2, x)),
      y: Math.max(-dims.h / 2, Math.min(dims.h / 2, y)),
    };
  }

  function axisWeights() {
    if (shape === "wide") return { wx: 0.45, wy: 1.45 };
    if (shape === "tall") return { wx: 1.45, wy: 0.45 };
    return { wx: 1.0, wy: 1.0 };
  }

  function localBoundaryGain(x, y) {
    // Spatially varying gain: stronger near constrained boundaries.
    // This is conceptual, not fit to data.
    if (dims.type === "circle") {
      const r = Math.sqrt(x * x + y * y);
      return 0.45 + 1.25 * Math.pow(r / dims.r, 1.8);
    }

    const dx = dims.w / 2 - Math.abs(x);
    const dy = dims.h / 2 - Math.abs(y);
    const nx = 1 - dx / (dims.w / 2);
    const ny = 1 - dy / (dims.h / 2);

    const { wx, wy } = axisWeights();
    const proximity = wx * Math.pow(nx, 1.8) + wy * Math.pow(ny, 1.8);
    return 0.35 + 0.75 * proximity;
  }

  function vectorAt(x, y, targetX = target.x, targetY = target.y) {
    // Retinotopic reference/fixation is the center.
    // Vector points from target toward remembered response bias.
    const r = Math.sqrt(targetX * targetX + targetY * targetY) + 1e-6;
    const radialX = -targetX / r;
    const radialY = -targetY / r;

    const { wx, wy } = axisWeights();
    const gain = localBoundaryGain(targetX, targetY) * strength;

    // Field around the selected target: nearby samples inherit the target-centered drift,
    // with a mild falloff so the local field looks like a local distortion basin.
    const distToTarget = Math.sqrt((x - targetX) ** 2 + (y - targetY) ** 2);
    const falloff = Math.exp(-(distToTarget ** 2) / 70);

    return {
      u: radialX * wx * gain * falloff,
      v: radialY * wy * gain * falloff,
      mag: gain * falloff,
    };
  }

  const fieldPoints = useMemo(() => {
    const pts = [];
    const step = 2.2;
    const maxDim = screenHeightDeg / 2 + 1;
    for (let x = -maxDim; x <= maxDim; x += step) {
      for (let y = -maxDim; y <= maxDim; y += step) {
        if (insideAperture(x, y)) {
          const vec = vectorAt(x, y);
          pts.push({ x, y, ...vec });
        }
      }
    }
    return pts;
  }, [target, shape, strength, dims]);

  const gridLines = useMemo(() => {
    const lines = [];
    const maxDim = screenHeightDeg / 2;
    for (let t = -maxDim; t <= maxDim; t += 3) {
      const vertical = [];
      const horizontal = [];
      for (let s = -maxDim; s <= maxDim; s += 0.5) {
        if (insideAperture(t, s)) {
          const g = localBoundaryGain(t, s);
          const { wx, wy } = axisWeights();
          vertical.push({ x: t * (1 - 0.025 * wx * g), y: s * (1 - 0.025 * wy * g) });
        }
        if (insideAperture(s, t)) {
          const g = localBoundaryGain(s, t);
          const { wx, wy } = axisWeights();
          horizontal.push({ x: s * (1 - 0.025 * wx * g), y: t * (1 - 0.025 * wy * g) });
        }
      }
      lines.push(vertical, horizontal);
    }
    return lines.filter((l) => l.length > 2);
  }, [shape, dims]);

  function updateTargetFromEvent(e) {
    const svg = svgRef.current;
    if (!svg) return;

    e.preventDefault();

    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;

    const svgP = pt.matrixTransform(svg.getScreenCTM().inverse());

    const rawX = degX(svgP.x);
    const rawY = degY(svgP.y);

    const p = clampToAperture(rawX, rawY);
    setTarget(p);
  }

  function handlePointerDown(e) {
    e.currentTarget.setPointerCapture(e.pointerId);
    updateTargetFromEvent(e);
  }

  function handlePointerMove(e) {
    if (e.buttons === 0 && e.pointerType === "mouse") return;
    updateTargetFromEvent(e);
  }

  function apertureElement() {
    if (dims.type === "circle") {
      return <circle cx={cx} cy={cy} r={dims.r * scale} fill="rgba(255,255,255,0.8)" stroke="currentColor" strokeWidth="2" />;
    }
    return (
      <rect
        x={px(-dims.w / 2)}
        y={py(dims.h / 2)}
        width={dims.w * scale}
        height={dims.h * scale}
        rx="14"
        fill="rgba(255,255,255,0.8)"
        stroke="currentColor"
        strokeWidth="2"
      />
    );
  }

  const targetVec = vectorAt(target.x, target.y, target.x, target.y);
  const response = {
    x: target.x + targetVec.u * 2.7,
    y: target.y + targetVec.v * 2.7,
  };

  return (
    <div className="min-h-screen w-full bg-slate-50 text-slate-900 p-6">
      <div className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">wmDistort: Interactive Distortion Field</h1>
            <p className="text-sm text-slate-600 max-w-3xl mt-1">
              Move the mouse inside the aperture. The cursor is the remembered target location. The center is fixation / retinotopic reference. Arrows show predicted local mnemonic drift.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {[
              ["circle", "Circle"],
              ["square", "Square"],
              ["tall", "Tall rectangle"],
              ["wide", "Wide rectangle"],
            ].map(([key, label]) => (
              <button
                key={key}
                onClick={() => setShape(key)}
                className={`rounded-2xl px-4 py-2 text-sm shadow-sm border ${shape === key ? "bg-slate-900 text-white" : "bg-white hover:bg-slate-100"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-5">
          <div className="rounded-3xl bg-white shadow-sm border p-4 overflow-hidden">
            <svg
              ref={svgRef}
              width="100%"
              viewBox={`0 0 ${W} ${H}`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={(e) => e.currentTarget.releasePointerCapture(e.pointerId)}
              onPointerCancel={(e) => e.currentTarget.releasePointerCapture(e.pointerId)}
              style={{
                touchAction: "none",
                overscrollBehavior: "none",
                userSelect: "none",
                WebkitUserSelect: "none",
                WebkitTouchCallout: "none",
              }}
              className="rounded-2xl bg-gradient-to-br from-slate-50 to-slate-100 cursor-crosshair"
            >
              <defs>
                <marker id="arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto" markerUnits="strokeWidth">
                  <path d="M0,0 L0,6 L6,3 z" fill="currentColor" />
                </marker>
              </defs>

              <g className="text-slate-900">{apertureElement()}</g>

              {showGrid && (
                <g opacity="0.28">
                  {gridLines.map((line, i) => (
                    <polyline
                      key={i}
                      points={line.map((p) => `${px(p.x)},${py(p.y)}`).join(" ")}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1"
                    />
                  ))}
                </g>
              )}

              <line x1={cx - 10} y1={cy} x2={cx + 10} y2={cy} stroke="currentColor" strokeWidth="2" opacity="0.55" />
              <line x1={cx} y1={cy - 10} x2={cx} y2={cy + 10} stroke="currentColor" strokeWidth="2" opacity="0.55" />
              <text x={cx + 12} y={cy - 12} fontSize="12" opacity="0.65">fixation / reference</text>

              {showField && (
                <g opacity="0.75">
                  {fieldPoints.map((p, i) => {
                    const len = 17 * Math.min(1.6, Math.sqrt(p.u * p.u + p.v * p.v));
                    const norm = Math.sqrt(p.u * p.u + p.v * p.v) + 1e-6;
                    const x1 = px(p.x);
                    const y1 = py(p.y);
                    const x2 = x1 + (p.u / norm) * len;
                    const y2 = y1 - (p.v / norm) * len;
                    return (
                      <line
                        key={i}
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke="currentColor"
                        strokeWidth={1.2 + 1.6 * Math.min(1, p.mag)}
                        markerEnd="url(#arrow)"
                      />
                    );
                  })}
                </g>
              )}

              <motion.circle
                cx={px(target.x)}
                cy={py(target.y)}
                r="7"
                fill="currentColor"
                className="text-blue-600"
                animate={{ cx: px(target.x), cy: py(target.y) }}
                transition={{ type: "spring", stiffness: 260, damping: 25 }}
              />
              <text x={px(target.x) + 10} y={py(target.y) - 10} fontSize="13" className="fill-blue-700">target</text>

              <motion.circle
                cx={px(response.x)}
                cy={py(response.y)}
                r="6"
                fill="currentColor"
                className="text-red-500"
                animate={{ cx: px(response.x), cy: py(response.y) }}
                transition={{ type: "spring", stiffness: 220, damping: 26 }}
              />
              <line
                x1={px(target.x)}
                y1={py(target.y)}
                x2={px(response.x)}
                y2={py(response.y)}
                stroke="currentColor"
                strokeWidth="2"
                opacity="0.7"
                markerEnd="url(#arrow)"
              />
              <text x={px(response.x) + 10} y={py(response.y) + 18} fontSize="13" className="fill-red-600">predicted remembered location</text>
            </svg>
          </div>

          <div className="rounded-3xl bg-white shadow-sm border p-5 space-y-5">
            <div>
              <h2 className="font-semibold text-lg">Controls</h2>
              <p className="text-sm text-slate-600 mt-1">This is a conceptual model for figure-making, not a fitted model.</p>
            </div>

            <label className="block space-y-2">
              <span className="text-sm font-medium">Distortion strength: {strength.toFixed(2)}</span>
              <input
                type="range"
                min="0"
                max="2.5"
                step="0.05"
                value={strength}
                onChange={(e) => setStrength(parseFloat(e.target.value))}
                className="w-full"
              />
            </label>

            <label className="flex items-center gap-3 text-sm">
              <input type="checkbox" checked={showField} onChange={(e) => setShowField(e.target.checked)} />
              Show local vector field
            </label>

            <label className="flex items-center gap-3 text-sm">
              <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />
              Show warped metric grid
            </label>

            <div className="rounded-2xl bg-slate-50 p-4 text-sm space-y-2">
              <div><span className="font-medium">Target x:</span> {target.x.toFixed(2)} dva</div>
              <div><span className="font-medium">Target y:</span> {target.y.toFixed(2)} dva</div>
              <div><span className="font-medium">Local gain:</span> {localBoundaryGain(target.x, target.y).toFixed(2)}</div>
            </div>

            <div className="text-sm text-slate-700 leading-relaxed space-y-2">
              <p><strong>Interpretation:</strong></p>
              <p>Wide rectangle: vertical constraint produces stronger vertical compression.</p>
              <p>Tall rectangle: horizontal constraint produces stronger horizontal compression.</p>
              <p>Moving the target changes the local weight because boundary proximity changes across the aperture.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
