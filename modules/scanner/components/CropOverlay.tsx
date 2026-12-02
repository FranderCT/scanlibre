"use client";

import { useRef } from "react";
import type { Point } from "../models/Doc";

/** Cuadrilátero con 4 puntos arrastrables sobre la foto original. `w`/`h` = tamaño en pantalla. */
export function CropOverlay({
  corners,
  w,
  h,
  onChange,
}: {
  corners: Point[];
  w: number;
  h: number;
  onChange: (corners: Point[]) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<number | null>(null);

  const pts = corners.map((c) => ({ x: c.x * w, y: c.y * h }));
  const quad = pts.map((p) => `${p.x},${p.y}`).join(" ");

  const move = (e: React.PointerEvent) => {
    if (drag.current === null || !svg.current) return;
    const r = svg.current.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    onChange(corners.map((c, i) => (i === drag.current ? { x, y } : c)));
  };

  return (
    <svg
      ref={svg}
      viewBox={`0 0 ${w} ${h}`}
      width={w}
      height={h}
      className="touch-none absolute inset-0"
      onPointerMove={move}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      <path
        fillRule="evenodd"
        fill="rgb(0 0 0 / 0.45)"
        d={`M0 0H${w}V${h}H0Z M${pts.map((p) => `${p.x} ${p.y}`).join(" L")}Z`}
      />
      <polygon points={quad} fill="none" stroke="white" strokeWidth={2} />
      {pts.map((p, i) => (
        <g
          key={i}
          className="cursor-grab"
          onPointerDown={(e) => {
            drag.current = i;
            (e.target as Element).setPointerCapture?.(e.pointerId);
          }}
        >
          <circle cx={p.x} cy={p.y} r={28} fill="transparent" />
          <circle cx={p.x} cy={p.y} r={11} fill="white" stroke="#2a2603" strokeWidth={3} />
        </g>
      ))}
    </svg>
  );
}
