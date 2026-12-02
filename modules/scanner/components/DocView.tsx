"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Camera, ChevronLeft, ChevronRight, Download, ImagePlus, ScanText, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import type { ScanDoc, ScanPage } from "../models/Doc";
import { deleteDoc, getDoc, putDoc } from "../services/db";
import { ensureOcr } from "../services/ocr";
import { busy } from "../hooks/useBusy";
import { go } from "../hooks/useHashRoute";
import { useBlobUrl } from "../hooks/useThumbUrl";
import { ExportDialog } from "./ExportDialog";
import { PageHeader } from "./PageHeader";

function PageTile({
  page,
  index,
  total,
  onOpen,
  onMove,
  onDelete,
}: {
  page: ScanPage;
  index: number;
  total: number;
  onOpen: () => void;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
}) {
  const url = useBlobUrl(page.thumb);
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-background">
      <button type="button" onClick={onOpen} className="relative block aspect-[3/4] w-full bg-muted">
        {url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt={`Página ${index + 1}`} className="h-full w-full object-contain" />
        )}
        <span className="absolute left-2 top-2 rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">
          {index + 1}
        </span>
        {page.words && (
          <span className="absolute right-2 top-2 rounded-full bg-background/90 px-2 py-0.5 text-xs">OCR</span>
        )}
      </button>
      <div className="flex items-center justify-between p-1">
        <Button variant="ghost" size="icon" aria-label="Mover antes" disabled={index === 0} onClick={() => onMove(-1)}>
          <ChevronLeft className="size-4" />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Eliminar página" onClick={onDelete}>
          <Trash2 className="size-4" />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Mover después" disabled={index === total - 1} onClick={() => onMove(1)}>
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}

export function DocView({
  id,
  onScan,
  onImport,
}: {
  id: string;
  onScan: (docId: string) => void;
  onImport: (docId: string) => void;
}) {
  const [doc, setDoc] = useState<ScanDoc | null | undefined>(undefined);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let alive = true;
    getDoc(id).then((d) => alive && setDoc(d));
    return () => {
      alive = false;
    };
  }, [id]);

  if (doc === undefined) return <p className="p-8 text-center text-sm text-muted-foreground">Cargando…</p>;
  if (doc === null)
    return (
      <div className="space-y-3 p-8 text-center">
        <p className="text-sm">Este documento ya no existe.</p>
        <Button onClick={go.home}>Volver</Button>
      </div>
    );

  const update = (next: ScanDoc) => {
    setDoc({ ...next });
    void putDoc(next);
  };

  const move = (i: number, dir: -1 | 1) => {
    const pages = [...doc.pages];
    [pages[i], pages[i + dir]] = [pages[i + dir], pages[i]];
    update({ ...doc, pages });
  };

  const removePage = (i: number) => {
    if (!confirm(`¿Eliminar la página ${i + 1}?`)) return;
    update({ ...doc, pages: doc.pages.filter((_, k) => k !== i) });
  };

  const removeDoc = async () => {
    if (!confirm(`¿Eliminar "${doc.name}" y todas sus páginas? No se puede deshacer.`)) return;
    await deleteDoc(doc.id);
    go.home();
  };

  const runOcr = async () => {
    try {
      await busy.run("Reconociendo texto…", (set) => ensureOcr(doc, (p, s) => set(s, p)));
      setDoc({ ...doc });
      toast.success("Texto extraído. Ya puedes buscarlo desde el inicio.");
    } catch (e) {
      toast.error(`No se pudo extraer el texto: ${e instanceof Error ? e.message : "error desconocido"}`);
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 space-y-5 px-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))]">
      <nav className="flex items-center gap-1 py-2 text-sm text-muted-foreground">
        <Button variant="ghost" size="sm" onClick={go.home}>
          <ArrowLeft className="size-4" /> Documentos
        </Button>
      </nav>

      <PageHeader
        title={
          <input
            aria-label="Nombre del documento"
            value={doc.name}
            onChange={(e) => setDoc({ ...doc, name: e.target.value })}
            onBlur={() => update(doc)}
            className="w-full rounded-md bg-transparent outline-none focus:bg-muted"
          />
        }
        subtitle={`${doc.pages.length} ${doc.pages.length === 1 ? "página" : "páginas"}`}
        actions={
          <Button variant="primary" disabled={!doc.pages.length} onClick={() => setExporting(true)}>
            <Download className="size-4" /> Exportar
          </Button>
        }
      />

      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => onScan(doc.id)}>
          <Camera className="size-4" /> Escanear más
        </Button>
        <Button size="sm" onClick={() => onImport(doc.id)}>
          <ImagePlus className="size-4" /> Importar
        </Button>
        <Button size="sm" disabled={!doc.pages.length} onClick={runOcr}>
          <ScanText className="size-4" /> Extraer texto
        </Button>
        <Button size="sm" className="text-red-600" onClick={removeDoc}>
          <Trash2 className="size-4" /> Eliminar
        </Button>
      </div>

      {doc.pages.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          Este documento no tiene páginas todavía.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
          {doc.pages.map((p, i) => (
            <PageTile
              key={p.id}
              page={p}
              index={i}
              total={doc.pages.length}
              onOpen={() => go.edit(doc.id, i)}
              onMove={(d) => move(i, d)}
              onDelete={() => removePage(i)}
            />
          ))}
        </div>
      )}

      {exporting && <ExportDialog doc={doc} onClose={() => setExporting(false)} />}
    </div>
  );
}
