"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Toaster, toast } from "sonner";
import { busy } from "../hooks/useBusy";
import { go, useHashRoute } from "../hooks/useHashRoute";
import { importFiles, pickImages } from "../services/library";
import { BusyOverlay } from "./BusyOverlay";
import { CameraView } from "./CameraView";
import { DocView } from "./DocView";
import { EditorView } from "./EditorView";
import { HomeView } from "./HomeView";

export function ScannerApp() {
  const route = useHashRoute();
  const [camera, setCamera] = useState<{ docId: string | null } | null>(null);
  // Cambia cada vez que se agregan páginas, para que las vistas vuelvan a leer de la base.
  const [version, setVersion] = useState(0);
  const routeRef = useRef(route);
  useEffect(() => {
    routeRef.current = route;
  }, [route]);

  const importInto = useCallback(async (files: File[], docId: string | null) => {
    if (!files.length) return;
    try {
      const id = await busy.run("Importando…", (set) =>
        importFiles(files, docId, (done, total) =>
          set(`Procesando imagen ${Math.min(done + 1, total)} de ${total}`, done / total),
        ),
      );
      setVersion((v) => v + 1);
      if (id) go.doc(id);
    } catch (e) {
      toast.error(`No se pudo importar: ${e instanceof Error ? e.message : "error desconocido"}`);
    }
  }, []);

  const onImport = useCallback(async (docId: string | null) => importInto(await pickImages(), docId), [importInto]);

  // Arrastrar y soltar imágenes sobre la ventana (escritorio)
  useEffect(() => {
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      const files = [...(e.dataTransfer?.files ?? [])];
      const r = routeRef.current;
      void importInto(files, r.view === "home" ? null : r.id);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [importInto]);

  // Al cambiar de pantalla, vuelve arriba
  const routeKey = route.view === "home" ? "home" : `${route.view}:${route.id}`;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [routeKey]);

  // PWA: funciona sin conexión después de la primera visita
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);

  return (
    <>
      <main className="flex min-h-dvh flex-col">
        {route.view === "home" && (
          <HomeView key={version} onScan={() => setCamera({ docId: null })} onImport={() => onImport(null)} />
        )}
        {route.view === "doc" && (
          <DocView
            key={`${route.id}:${version}`}
            id={route.id}
            onScan={(docId) => setCamera({ docId })}
            onImport={(docId) => onImport(docId)}
          />
        )}
        {route.view === "edit" && <EditorView key={`${route.id}:${route.n}:${version}`} id={route.id} n={route.n} />}
      </main>

      {camera && (
        <CameraView
          docId={camera.docId}
          onClose={(docId) => {
            setCamera(null);
            setVersion((v) => v + 1);
            if (docId) go.doc(docId);
          }}
        />
      )}

      <BusyOverlay />
      <Toaster position="top-center" richColors />
    </>
  );
}
