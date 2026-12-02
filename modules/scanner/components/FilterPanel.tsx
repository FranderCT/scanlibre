"use client";

import { RotateCcw, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { FILTERS, type PageEdits, type Rotation } from "../models/Doc";

function Slider({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex items-center gap-3 text-sm">
      <span className="w-20 shrink-0">{label}</span>
      <input
        type="range"
        min={-100}
        max={100}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="flex-1 accent-[#2a2603]"
      />
      <span className="w-8 text-right tabular-nums text-muted-foreground">{value}</span>
    </label>
  );
}

export function FilterPanel({ edits, onChange }: { edits: PageEdits; onChange: (e: Partial<PageEdits>) => void }) {
  const rotate = (delta: 90 | -90) => onChange({ rot: ((edits.rot + delta + 360) % 360) as Rotation });
  return (
    <div className="space-y-4">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => onChange({ filter: f.id })}
            className={`shrink-0 rounded-full border px-4 py-2 text-sm ${
              edits.filter === f.id ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        <Slider label="Brillo" value={edits.bright} onChange={(bright) => onChange({ bright })} />
        {edits.filter !== "bw" && (
          <Slider label="Contraste" value={edits.contrast} onChange={(contrast) => onChange({ contrast })} />
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => rotate(-90)}>
          <RotateCcw className="size-4" /> Girar izquierda
        </Button>
        <Button size="sm" onClick={() => rotate(90)}>
          <RotateCw className="size-4" /> Girar derecha
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onChange({ bright: 0, contrast: 0 })}>
          Restablecer ajustes
        </Button>
      </div>
    </div>
  );
}
