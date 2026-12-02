"use client";

import { useEffect, useMemo, useState } from "react";
import { Camera, FileText, ImagePlus, Lock, ScanLine, ScanText, Search, Settings, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { ScanDoc } from "../models/Doc";
import { allDocs } from "../services/db";
import { go } from "../hooks/useHashRoute";
import { useBlobUrl } from "../hooks/useThumbUrl";
import { PageHeader } from "./PageHeader";
import { SettingsDialog } from "./SettingsDialog";

function DocCard({ doc }: { doc: ScanDoc }) {
  const url = useBlobUrl(doc.pages[0]?.thumb);
  return (
    <button
      type="button"
      onClick={() => go.doc(doc.id)}
      className="group overflow-hidden rounded-xl border border-border bg-background text-left transition hover:shadow-md"
    >
      <div className="grid aspect-[3/4] place-items-center bg-muted">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" className="h-full w-full object-cover object-top" />
        ) : (
          <FileText className="size-8 text-muted-foreground" />
        )}
      </div>
      <div className="p-3">
        <p className="truncate text-sm font-medium">{doc.name}</p>
        <p className="text-xs text-muted-foreground">
          {doc.pages.length} {doc.pages.length === 1 ? "página" : "páginas"} ·{" "}
          {new Date(doc.updated).toLocaleDateString("es-CR", { day: "numeric", month: "short" })}
        </p>
      </div>
    </button>
  );
}

const FEATURES = [
  { icon: Lock, title: "Privado", text: "Tus documentos nunca salen del dispositivo." },
  { icon: ScanText, title: "OCR en español", text: "Extrae el texto y crea PDF con búsqueda." },
  { icon: WifiOff, title: "Sin internet", text: "Instálala y úsala sin conexión." },
];

export function HomeView({
  onScan,
  onImport,
}: {
  onScan: () => void;
  onImport: () => void;
}) {
  const [docs, setDocs] = useState<ScanDoc[] | null>(null);
  const [query, setQuery] = useState("");
  const [settings, setSettings] = useState(false);

  useEffect(() => {
    let alive = true;
    allDocs().then((d) => alive && setDocs(d));
    return () => {
      alive = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!docs || !q) return docs;
    return docs.filter((d) => d.name.toLowerCase().includes(q) || d.pages.some((p) => p.text.toLowerCase().includes(q)));
  }, [docs, query]);

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 space-y-6 px-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))]">
      <header className="flex items-center justify-between py-2">
        <div className="flex items-center gap-2">
          <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground">
            <ScanLine className="size-5" />
          </span>
          <span className="text-lg font-semibold tracking-tight">ScanLibre</span>
        </div>
        <Button variant="ghost" size="icon" aria-label="Ajustes" onClick={() => setSettings(true)}>
          <Settings className="size-5" />
        </Button>
      </header>

      <PageHeader
        title="Mis documentos"
        subtitle={docs ? `${docs.length} ${docs.length === 1 ? "registrado" : "registrados"}` : "Cargando…"}
        actions={
          <>
            <Button onClick={onImport}>
              <ImagePlus className="size-4" /> Importar
            </Button>
            <Button variant="primary" onClick={onScan}>
              <Camera className="size-4" /> Escanear
            </Button>
          </>
        }
      />

      {docs && docs.length > 0 && (
        <label className="flex h-11 items-center gap-2 rounded-lg border border-border px-3">
          <Search className="size-4 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por nombre o por texto dentro del documento"
            className="h-full flex-1 bg-transparent text-sm outline-none"
          />
        </label>
      )}

      {filtered && filtered.length > 0 && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
          {filtered.map((d) => (
            <DocCard key={d.id} doc={d} />
          ))}
        </div>
      )}

      {docs && docs.length === 0 && (
        <div className="space-y-6 rounded-2xl border border-dashed border-border p-8 text-center">
          <div>
            <p className="text-lg font-semibold">Escanea tu primer documento</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
              Usa la cámara o importa fotos. Se recortan solas, se limpian y las exportas a PDF. Gratis y sin límites.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <div key={title} className="space-y-1">
                <Icon className="mx-auto size-5" />
                <p className="text-sm font-medium">{title}</p>
                <p className="text-xs text-muted-foreground">{text}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {filtered && docs && docs.length > 0 && filtered.length === 0 && (
        <p className="py-10 text-center text-sm text-muted-foreground">No hay documentos que coincidan con la búsqueda.</p>
      )}

      {settings && <SettingsDialog onClose={() => setSettings(false)} />}
    </div>
  );
}
