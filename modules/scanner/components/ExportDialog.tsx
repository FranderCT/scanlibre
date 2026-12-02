"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import type { ScanDoc } from "../models/Doc";
import { buildPdf, buildTxt, buildZip, type PageSize, type Quality } from "../services/export";
import { ensureOcr } from "../services/ocr";
import { downloadFile, safeName } from "../utils/images";
import { busy } from "../hooks/useBusy";

type Format = "pdf" | "jpg" | "txt";

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">{label}</p>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => onChange(o.id)}
            className={`rounded-lg border px-3 py-1.5 text-sm ${
              value === o.id ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ExportDialog({ doc, onClose }: { doc: ScanDoc; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [format, setFormat] = useState<Format>("pdf");
  const [size, setSize] = useState<PageSize>("a4");
  const [quality, setQuality] = useState<Quality>("medium");
  const [searchable, setSearchable] = useState(true);
  const canShare = typeof navigator !== "undefined" && "share" in navigator;

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const run = async (share: boolean) => {
    const base = safeName(doc.name);
    try {
      const file = await busy.run("Preparando…", async (set) => {
        if (format === "pdf") {
          if (searchable) {
            set("Reconociendo texto…", 0);
            await ensureOcr(doc, (p, s) => set(s, p));
          }
          const blob = await buildPdf(doc, { size, quality, searchable }, (p) => set("Creando PDF…", p));
          return new File([blob], `${base}.pdf`, { type: "application/pdf" });
        }
        if (format === "jpg") {
          if (doc.pages.length === 1) return new File([doc.pages[0].out], `${base}.jpg`, { type: "image/jpeg" });
          set("Comprimiendo imágenes…");
          return new File([await buildZip(doc)], `${base}.zip`, { type: "application/zip" });
        }
        set("Reconociendo texto…", 0);
        await ensureOcr(doc, (p, s) => set(s, p));
        return new File([buildTxt(doc)], `${base}.txt`, { type: "text/plain" });
      });

      if (share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: doc.name });
      } else {
        downloadFile(file, file.name);
        toast.success(`Listo: ${file.name}`);
      }
      ref.current?.close();
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      toast.error(`No se pudo exportar: ${e instanceof Error ? e.message : "error desconocido"}`);
    }
  };

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="m-auto w-[min(92vw,28rem)] rounded-2xl bg-background p-0 text-foreground shadow-xl"
    >
      <div className="space-y-5 p-5">
        <h2 className="text-lg font-semibold">Exportar “{doc.name}”</h2>

        <Choice
          label="Formato"
          value={format}
          onChange={setFormat}
          options={[
            { id: "pdf", label: "PDF" },
            { id: "jpg", label: doc.pages.length > 1 ? "Imágenes (ZIP)" : "Imagen JPG" },
            { id: "txt", label: "Texto (OCR)" },
          ]}
        />

        {format === "pdf" && (
          <>
            <Choice
              label="Tamaño de página"
              value={size}
              onChange={setSize}
              options={[
                { id: "a4", label: "A4" },
                { id: "letter", label: "Carta" },
                { id: "fit", label: "Ajustar a la imagen" },
              ]}
            />
            <Choice
              label="Calidad"
              value={quality}
              onChange={setQuality}
              options={[
                { id: "high", label: "Alta" },
                { id: "medium", label: "Media" },
                { id: "low", label: "Baja (pesa menos)" },
              ]}
            />
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={searchable}
                onChange={(e) => setSearchable(e.target.checked)}
                className="mt-0.5 size-4"
              />
              <span>
                PDF con texto buscable y copiable
                <span className="block text-xs text-muted-foreground">Tarda un poco más: reconoce el texto primero.</span>
              </span>
            </label>
          </>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={() => ref.current?.close()}>Cancelar</Button>
          {canShare && (
            <Button onClick={() => run(true)}>
              <Share2 className="size-4" /> Compartir
            </Button>
          )}
          <Button variant="primary" onClick={() => run(false)}>
            <Download className="size-4" /> Descargar
          </Button>
        </div>
      </div>
    </dialog>
  );
}
