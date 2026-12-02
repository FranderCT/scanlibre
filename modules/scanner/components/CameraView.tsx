"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ImagePlus, IdCard, FileText, SwitchCamera, X, Zap } from "lucide-react";
import { toast } from "sonner";
import { busy } from "../hooks/useBusy";
import { useBlobUrl } from "../hooks/useThumbUrl";
import { loadCV, processToCanvas } from "../services/cv";
import { addPages } from "../services/library";
import { composeIdCard, newPage } from "../services/pages";
import { blobToCanvas, videoToCanvas } from "../utils/images";

type Mode = "doc" | "id";

/**
 * Cámara a pantalla completa con captura continua: cada foto se recorta y mejora
 * sola y se agrega al documento. El modo "Tarjeta ID" junta frente y reverso en una hoja.
 */
export function CameraView({ docId, onClose }: { docId: string | null; onClose: (docId: string | null) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const idShots = useRef<HTMLCanvasElement[]>([]);
  const idTaken = useRef(0);
  const currentDoc = useRef<string | null>(docId);
  const fileInput = useRef<HTMLInputElement>(null);

  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [mode, setMode] = useState<Mode>("doc");
  const [count, setCount] = useState(0);
  const [idStep, setIdStep] = useState(0);
  const [torch, setTorch] = useState(false);
  const [canTorch, setCanTorch] = useState(false);
  const [last, setLast] = useState<Blob | null>(null);
  const [flash, setFlash] = useState(false);
  const [pending, setPending] = useState(0);
  const [denied, setDenied] = useState(false);
  const unsupported = typeof navigator !== "undefined" && !navigator.mediaDevices?.getUserMedia;
  const noCamera = unsupported || denied;
  const lastUrl = useBlobUrl(last);

  useEffect(() => {
    loadCV().catch(() => toast.error("No se pudo cargar el motor de imagen"));
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (unsupported) return;
    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: { ideal: facing }, width: { ideal: 3840 }, height: { ideal: 2160 } },
        audio: false,
      })
      .then(async (stream) => {
        if (cancelled) return stream.getTracks().forEach((t) => t.stop());
        streamRef.current = stream;
        const v = videoRef.current;
        if (v) {
          v.srcObject = stream;
          await v.play().catch(() => undefined);
        }
        const caps = stream.getVideoTracks()[0]?.getCapabilities?.() as { torch?: boolean } | undefined;
        setCanTorch(Boolean(caps?.torch));
        setTorch(false);
        setDenied(false);
      })
      .catch(() => {
        if (!cancelled) setDenied(true);
      });
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [facing, unsupported]);

  const handleShot = useCallback(async (canvas: HTMLCanvasElement, asId: boolean) => {
    const page = await newPage(canvas);
    if (!asId) {
      currentDoc.current = await addPages(currentDoc.current, [page]);
      setCount((c) => c + 1);
      setLast(page.thumb);
      return;
    }
    idShots.current.push(processToCanvas(canvas, page, 1800));
    if (idShots.current.length < 2) return;
    const sheet = composeIdCard(idShots.current[0], idShots.current[1]);
    idShots.current = [];
    const composed = await newPage(sheet, { fixed: true, filter: "original" });
    currentDoc.current = await addPages(currentDoc.current, [composed]);
    setCount((c) => c + 1);
    setLast(composed.thumb);
  }, []);

  const enqueue = useCallback(
    (canvas: HTMLCanvasElement, asId: boolean) => {
      setPending((p) => p + 1);
      queue.current = queue.current
        .then(() => handleShot(canvas, asId))
        .catch((e) => {
          toast.error(`No se pudo procesar la foto: ${e instanceof Error ? e.message : "error"}`);
        })
        .finally(() => setPending((p) => p - 1));
    },
    [handleShot],
  );

  const shoot = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    setFlash(true);
    setTimeout(() => setFlash(false), 120);
    navigator.vibrate?.(30);
    const asId = mode === "id";
    if (asId) {
      idTaken.current += 1;
      setIdStep(idTaken.current % 2);
    }
    enqueue(videoToCanvas(v), asId);
  };

  const changeMode = (m: Mode) => {
    setMode(m);
    idShots.current = [];
    idTaken.current = 0;
    setIdStep(0);
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch {
      toast.error("Este dispositivo no permite controlar el flash");
    }
  };

  const finish = async () => {
    await busy.run("Guardando…", () => queue.current);
    onClose(currentDoc.current);
  };

  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    for (const f of files) enqueue(await blobToCanvas(f), mode === "id");
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white">
      <div className="relative min-h-0 flex-1">
        <video ref={videoRef} playsInline muted className="h-full w-full object-contain" />
        {flash && <div className="absolute inset-0 bg-white/80" />}

        {noCamera && (
          <div className="absolute inset-0 grid place-items-center p-8 text-center">
            <div className="max-w-sm space-y-4">
              <p className="text-sm">
                No se pudo abrir la cámara. Revisa el permiso del navegador, o usa la cámara del sistema para tomar la foto.
              </p>
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                className="rounded-lg bg-white px-4 py-2 text-sm font-medium text-black"
              >
                Tomar o elegir foto
              </button>
            </div>
          </div>
        )}

        <div className="absolute inset-x-0 top-0 flex items-center justify-between p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <button
            type="button"
            aria-label="Cerrar cámara"
            onClick={finish}
            className="grid size-11 place-items-center rounded-full bg-black/50"
          >
            <X className="size-5" />
          </button>
          {mode === "id" && (
            <p className="rounded-full bg-black/60 px-3 py-1 text-sm">
              {idStep === 0 ? "Foto 1 de 2: frente" : "Foto 2 de 2: reverso"}
            </p>
          )}
          <div className="flex gap-2">
            {canTorch && (
              <button
                type="button"
                aria-label="Flash"
                onClick={toggleTorch}
                className={`grid size-11 place-items-center rounded-full ${torch ? "bg-yellow-400 text-black" : "bg-black/50"}`}
              >
                <Zap className="size-5" />
              </button>
            )}
            <button
              type="button"
              aria-label="Cambiar cámara"
              onClick={() => setFacing(facing === "environment" ? "user" : "environment")}
              className="grid size-11 place-items-center rounded-full bg-black/50"
            >
              <SwitchCamera className="size-5" />
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-3 bg-black p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="flex justify-center gap-2">
          {(
            [
              ["doc", "Documento", FileText],
              ["id", "Tarjeta ID", IdCard],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => changeMode(id)}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm ${
                mode === id ? "bg-white text-black" : "bg-white/10"
              }`}
            >
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-3 items-center">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Elegir de la galería"
              onClick={() => fileInput.current?.click()}
              className="grid size-12 place-items-center rounded-xl bg-white/10"
            >
              <ImagePlus className="size-5" />
            </button>
            {lastUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={lastUrl} alt="Última página" className="size-12 rounded-lg object-cover" />
            )}
          </div>

          <button
            type="button"
            aria-label="Tomar foto"
            onClick={shoot}
            disabled={noCamera}
            className="mx-auto grid size-[72px] place-items-center rounded-full border-4 border-white disabled:opacity-40"
          >
            <span className="size-14 rounded-full bg-white" />
          </button>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={finish}
              className="flex h-12 items-center gap-2 rounded-xl bg-white px-4 text-sm font-medium text-black"
            >
              <Check className="size-4" />
              Listo{count > 0 && ` (${count})`}
            </button>
          </div>
        </div>

        {pending > 0 && <p className="text-center text-xs text-white/70">Procesando {pending}…</p>}
      </div>

      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        capture="environment"
        multiple
        className="hidden"
        onChange={(e) => {
          void onFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}
