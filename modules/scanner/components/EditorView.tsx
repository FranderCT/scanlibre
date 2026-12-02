"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Crop, Maximize, SlidersHorizontal, Type, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import type { PageEdits, ScanDoc, ScanPage } from "../models/Doc";
import { FULL_CORNERS } from "../models/Doc";
import { getDoc, putDoc, putDocRaw, trackWrite } from "../services/db";
import { findDocument, loadCV, processToCanvas } from "../services/cv";
import { ocrPage } from "../services/ocr";
import { renderPage } from "../services/pages";
import { blobToCanvas } from "../utils/images";
import { busy } from "../hooks/useBusy";
import { fitInside, useElementSize } from "../hooks/useElementSize";
import { go } from "../hooks/useHashRoute";
import { useBlobUrl } from "../hooks/useThumbUrl";
import { CropOverlay } from "./CropOverlay";
import { FilterPanel } from "./FilterPanel";
import { TextPanel } from "./TextPanel";

type Tab = "crop" | "filter" | "text";

const TABS: { id: Tab; label: string; icon: typeof Crop }[] = [
  { id: "crop", label: "Recortar", icon: Crop },
  { id: "filter", label: "Filtros", icon: SlidersHorizontal },
  { id: "text", label: "Texto", icon: Type },
];

export function EditorView({ id, n }: { id: string; n: number }) {
  const [doc, setDoc] = useState<ScanDoc | null | undefined>(undefined);
  const [edits, setEdits] = useState<PageEdits | null>(null);
  const [tab, setTab] = useState<Tab>("crop");
  const [src, setSrc] = useState({ w: 0, h: 0 });
  const [preview, setPreview] = useState({ w: 0, h: 0 });
  const [, rerender] = useState(0);

  const srcRef = useRef<HTMLCanvasElement | null>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const docRef = useRef<ScanDoc | null>(null);
  const pageRef = useRef<ScanPage | null>(null);
  const editsRef = useRef<PageEdits | null>(null);
  const dirty = useRef(false);
  const [stageRef, stage] = useElementSize<HTMLDivElement>();

  const page = doc?.pages[n];
  const origUrl = useBlobUrl(page?.orig);

  /** Re-genera la página con los ajustes actuales y la guarda (solo si hubo cambios). */
  const save = useCallback((): Promise<void> => {
    const d = docRef.current;
    const e = editsRef.current;
    const source = srcRef.current;
    const p = pageRef.current;
    if (!d || !e || !source || !p || !dirty.current) return Promise.resolve();
    dirty.current = false;
    const job = (async () => {
      Object.assign(p, e);
      p.text = "";
      p.words = null;
      await renderPage(p, source);
      await putDocRaw(d);
    })();
    return trackWrite(job);
  }, []);

  useEffect(() => {
    let alive = true;
    dirty.current = false;
    getDoc(id).then(async (d) => {
      const p = d?.pages[n];
      if (!alive) return;
      if (!d || !p) return setDoc(null);
      const canvas = await blobToCanvas(p.orig);
      if (!alive) return;
      srcRef.current = canvas;
      docRef.current = d;
      pageRef.current = p;
      const e: PageEdits = { corners: p.corners, filter: p.filter, bright: p.bright, contrast: p.contrast, rot: p.rot };
      editsRef.current = e;
      setSrc({ w: canvas.width, h: canvas.height });
      setEdits(e);
      setTab(p.fixed ? "filter" : "crop");
      setDoc(d);
    });
    return () => {
      alive = false;
      void save();
    };
  }, [id, n, save]);

  const change = (partial: Partial<PageEdits>) => {
    const next = { ...editsRef.current!, ...partial };
    editsRef.current = next;
    dirty.current = true;
    setEdits(next);
  };

  // Vista previa del resultado (más pequeña que la final, para que los controles respondan rápido)
  useEffect(() => {
    if (tab === "crop" || !edits || !srcRef.current) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      await loadCV();
      const canvas = previewRef.current;
      if (cancelled || !canvas || !srcRef.current) return;
      const out = processToCanvas(srcRef.current, edits, 1300);
      canvas.width = out.width;
      canvas.height = out.height;
      canvas.getContext("2d")!.drawImage(out, 0, 0);
      setPreview({ w: out.width, h: out.height });
    }, 60);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [tab, edits, doc]);

  if (doc === undefined || !edits) return <p className="p-8 text-center text-sm text-muted-foreground">Cargando…</p>;
  if (doc === null || !page)
    return (
      <div className="space-y-3 p-8 text-center">
        <p className="text-sm">No se encontró la página.</p>
        <Button onClick={go.home}>Volver</Button>
      </div>
    );

  const total = doc.pages.length;
  const box = { w: stage.w - 24, h: stage.h - 24 };
  const cropFit = fitInside(src.w, src.h, box);
  const previewFit = fitInside(preview.w, preview.h, box);

  const navigate = async (to: () => void) => {
    await save();
    to();
  };

  const autoDetect = async () => {
    await loadCV();
    const det = findDocument(srcRef.current!);
    if (det) change({ corners: det.corners });
    else toast.info("No se encontraron los bordes. Arrastra los puntos a mano.");
  };

  const runOcr = async () => {
    await save();
    try {
      await busy.run("Reconociendo texto…", (set) => ocrPage(page, (pct, s) => set(s, pct)));
      await putDoc(doc);
      rerender((x) => x + 1);
    } catch (e) {
      toast.error(`No se pudo extraer el texto: ${e instanceof Error ? e.message : "error desconocido"}`);
    }
  };

  return (
    <div className="flex h-dvh flex-col bg-muted">
      <header className="flex items-center justify-between gap-2 border-b border-border bg-background px-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
        <Button variant="ghost" size="icon" aria-label="Volver al documento" onClick={() => navigate(() => go.doc(id))}>
          <ArrowLeft className="size-5" />
        </Button>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Página anterior" disabled={n === 0} onClick={() => navigate(() => go.edit(id, n - 1))}>
            <ChevronLeft className="size-5" />
          </Button>
          <span className="min-w-24 text-center text-sm font-medium">
            Página {n + 1} de {total}
          </span>
          <Button variant="ghost" size="icon" aria-label="Página siguiente" disabled={n >= total - 1} onClick={() => navigate(() => go.edit(id, n + 1))}>
            <ChevronRight className="size-5" />
          </Button>
        </div>
        <Button variant="primary" size="sm" onClick={() => navigate(() => go.doc(id))}>
          Listo
        </Button>
      </header>

      <div ref={stageRef} className="relative grid min-h-0 flex-1 place-items-center">
        {tab === "crop" ? (
          <div className="relative" style={{ width: cropFit.w, height: cropFit.h }}>
            {origUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={origUrl} alt="Foto original" draggable={false} className="size-full select-none" />
            )}
            {cropFit.w > 0 && <CropOverlay corners={edits.corners} w={cropFit.w} h={cropFit.h} onChange={(corners) => change({ corners })} />}
          </div>
        ) : (
          <canvas
            ref={previewRef}
            className="bg-white shadow-md"
            style={{ width: previewFit.w || undefined, height: previewFit.h || undefined }}
          />
        )}
      </div>

      <section className="max-h-[42dvh] overflow-auto border-t border-border bg-background p-4">
        {tab === "crop" && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={autoDetect}>
              <Wand2 className="size-4" /> Detectar bordes
            </Button>
            <Button size="sm" onClick={() => change({ corners: FULL_CORNERS })}>
              <Maximize className="size-4" /> Toda la imagen
            </Button>
            <p className="text-xs text-muted-foreground">Arrastra los puntos hasta las esquinas del documento.</p>
          </div>
        )}
        {tab === "filter" && <FilterPanel edits={edits} onChange={change} />}
        {tab === "text" && (
          <TextPanel
            text={page.text}
            hasOcr={Boolean(page.words)}
            onRun={runOcr}
            onChange={(text) => {
              if (pageRef.current) pageRef.current.text = text;
              rerender((x) => x + 1);
            }}
            onBlur={() => void putDoc(doc)}
          />
        )}
      </section>

      <nav className="grid grid-cols-3 border-t border-border bg-background pb-[env(safe-area-inset-bottom)]">
        {TABS.map(({ id: t, label, icon: Icon }) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`flex flex-col items-center gap-1 py-2.5 text-xs ${
              tab === t ? "font-semibold text-foreground" : "text-muted-foreground"
            }`}
          >
            <Icon className="size-5" />
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
