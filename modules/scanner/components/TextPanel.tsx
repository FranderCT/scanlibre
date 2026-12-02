"use client";

import { Copy, ScanText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";

export function TextPanel({
  text,
  hasOcr,
  onRun,
  onChange,
  onBlur,
}: {
  text: string;
  hasOcr: boolean;
  onRun: () => void;
  onChange: (text: string) => void;
  onBlur: () => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" onClick={onRun}>
          <ScanText className="size-4" /> {hasOcr ? "Volver a extraer texto" : "Extraer texto"}
        </Button>
        <Button
          size="sm"
          disabled={!text}
          onClick={async () => {
            await navigator.clipboard.writeText(text);
            toast.success("Texto copiado");
          }}
        >
          <Copy className="size-4" /> Copiar
        </Button>
      </div>
      <textarea
        value={text}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder="Aquí aparece el texto reconocido. Puedes corregirlo a mano."
        className="h-40 w-full resize-none rounded-lg border border-border bg-background p-3 text-sm outline-none focus:border-primary"
      />
    </div>
  );
}
