"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ImagePlus, IdCard, FileText, ScanLine, SwitchCamera, X, Zap } from "lucide-react";
import { toast } from "sonner";
import type { Point } from "../models/Doc";
import { busy } from "../hooks/useBusy";
import { fitInside, useElementSize } from "../hooks/useElementSize";
import { useBlobUrl } from "../hooks/useThumbUrl";
import { cvReady, findDocument, loadCV, processToCanvas } from "../services/cv";
import { addPages } from "../services/library";
import { composeIdCard, documentCorners, newPage, quadDistance } from "../services/pages";
import { getAutoCapture, setAutoCapture } from "../services/settings";
import { blobToCanvas, videoToCanvas } from "../utils/images";

type Mode = "doc" | "id";

/** Cada cuánto se busca el documento en el video (ms). */
const TRACK_MS = 140;
/** Tiempo que el documento debe quedar quieto antes del disparo automático (ms). */
const HOLD_MS = 900;
/** Confianza mínima de la detección para disparar solo. */
const AUTO_MIN_SCORE = 0.1;

type ImageCaptureLike = { takePhoto(): Promise<Blob> };

/**
 * Foto a resolución completa del sensor (ImageCapture), que sale mucho más nítida que un
 * cuadro del video. Si el navegador no lo permite o tarda, se usa el cuadro del video.
 */
async function grabPhoto(video: HTMLVideoElement, stream: MediaStream | null, torch: boolean): Promise<HTMLCanvasElement> {
  const IC = (globalThis as unknown as { ImageCapture?: new (t: MediaStreamTrack) => ImageCaptureLike }).ImageCapture;
  const track = stream?.getVideoTracks()[0];
  // Con la linterna encendida algunos teléfonos la apagan al tomar la foto: se usa el video.
  if (IC && track && !torch) {
    let timer = 0;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error("timeout")), 2500);
      });
      const blob = await Promise.race([new IC(track).takePhoto(), timeout]);
      return await blobToCanvas(blob);
    } catch {
      /* se usa el cuadro del video */
    } finally {
      clearTimeout(timer);
    }
  }
  return videoToCanvas(video);
}

/**
 * Cámara a pantalla completa con captura continua. Detecta el documento en vivo, dibuja su
 * contorno y dispara solo cuando queda quieto; cada foto se recorta al documento, se mejora
 * y se agrega. El modo "Tarjeta ID" junta frente y reverso en una hoja.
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
  const [auto, setAuto] = useState(getAutoCapture);
  const [quad, setQuad] = useState<Point[] | null>(null);
  const [hold, setHold] = useState(0);
  const [capturing, setCapturing] = useState(false);
  /** Ya se fotografió esta hoja: espera a que cambie antes de volver a disparar solo. */
  const [waiting, setWaiting] = useState(false);
  const [videoSize, setVideoSize] = useState({ w: 0, h: 0 });
  const [stageRef, stage] = useElementSize<HTMLDivElement>();
  const live = useRef({ quad: null as Point[] | null, misses: 0, stableSince: 0, armed: true, lastShot: 0, shotQuad: null as Point[] | null });
  const busyShot = useRef(false);
  const shootRef = useRef<() => void>(() => undefined);
  const autoRef = useRef(auto);
  const modeRef = useRef(mode);
  const unsupported = typeof navigator !== "undefined" && !navigator.mediaDevices?.getUserMedia;
  const noCamera = unsupported || denied;
  const lastUrl = useBlobUrl(last);
  const view = fitInside(videoSize.w, videoSize.h, stage);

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

  useEffect(() => {
    autoRef.current = auto;
    modeRef.current = mode;
  }, [auto, mode]);

  // Seguimiento en vivo: busca el documento en el video y dispara cuando queda quieto.
  useEffect(() => {
    if (noCamera) return;
    let stop = false;
    let timer = 0;
    const frame = document.createElement("canvas");
    const ctx = frame.getContext("2d", { willReadFrequently: true });

    const reset = () => {
      const L = live.current;
      L.quad = null;
      L.armed = true;
      setWaiting(false);
      setQuad(null);
      setHold(0);
    };

    const tick = () => {
      if (stop) return;
      const v = videoRef.current;
      if (v && ctx && v.videoWidth && cvReady() && !busyShot.current && document.visibilityState === "visible") {
        const s = Math.min(1, 400 / Math.max(v.videoWidth, v.videoHeight));
        frame.width = Math.round(v.videoWidth * s);
        frame.height = Math.round(v.videoHeight * s);
        ctx.drawImage(v, 0, 0, frame.width, frame.height);
        let det = null;
        try {
          det = findDocument(frame, { maxSide: 400, paper: modeRef.current === "doc" });
        } catch {
          /* cuadro inválido: se ignora */
        }
        const L = live.current;
        const now = performance.now();
        if (!det) {
          // Unos cuadros sin documento (p. ej. la mano cambiando la hoja) rearman el disparo.
          if (++L.misses >= 3) reset();
        } else {
          L.misses = 0;
          const moved = L.quad ? quadDistance(L.quad, det.corners) : 1;
          if (moved > 0.02) L.stableSince = now;
          const prev = L.quad;
          L.quad =
            prev && moved < 0.06
              ? prev.map((p, i) => ({ x: (p.x + det.corners[i].x) / 2, y: (p.y + det.corners[i].y) / 2 }))
              : det.corners;
          if (!L.armed && L.shotQuad && quadDistance(L.shotQuad, L.quad) > 0.15) {
            L.armed = true;
            setWaiting(false);
          }
          const progress = Math.min(1, (now - L.stableSince) / HOLD_MS);
          setQuad(L.quad);
          setHold(progress);
          if (autoRef.current && L.armed && progress >= 1 && det.score >= AUTO_MIN_SCORE && now - L.lastShot > 1500) {
            shootRef.current();
          }
        }
      }
      timer = window.setTimeout(tick, TRACK_MS);
    };
    tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [noCamera]);

  const handleShot = useCallback(async (canvas: HTMLCanvasElement, asId: boolean, hint: Point[] | null) => {
    if (!asId) {
      const page = await newPage(canvas, { hint });
      currentDoc.current = await addPages(currentDoc.current, [page]);
      setCount((c) => c + 1);
      setLast(page.thumb);
      return;
    }
    // Tarjetas: recorte sin "Color mágico", que lavaría los fondos de color.
    await loadCV();
    const corners = documentCorners(canvas, hint, false);
    idShots.current.push(processToCanvas(canvas, { corners, filter: "original", bright: 0, contrast: 0, rot: 0 }, 1800));
    if (idShots.current.length < 2) return;
    const sheet = composeIdCard(idShots.current[0], idShots.current[1]);
    idShots.current = [];
    const composed = await newPage(sheet, { fixed: true, filter: "original" });
    currentDoc.current = await addPages(currentDoc.current, [composed]);
    setCount((c) => c + 1);
    setLast(composed.thumb);
  }, []);

  const enqueue = useCallback(
    (canvas: HTMLCanvasElement, asId: boolean, hint: Point[] | null = null) => {
      setPending((p) => p + 1);
      queue.current = queue.current
        .then(() => handleShot(canvas, asId, hint))
        .catch((e) => {
          toast.error(`No se pudo procesar la foto: ${e instanceof Error ? e.message : "error"}`);
        })
        .finally(() => setPending((p) => p - 1));
    },
    [handleShot],
  );

  const shoot = async () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth || busyShot.current) return;
    busyShot.current = true;
    setCapturing(true);
    const L = live.current;
    const hint = L.quad;
    L.armed = false;
    setWaiting(true);
    L.lastShot = performance.now();
    L.shotQuad = hint;
    setFlash(true);
    setTimeout(() => setFlash(false), 120);
    navigator.vibrate?.(30);
    const asId = mode === "id";
    if (asId) {
      idTaken.current += 1;
      setIdStep(idTaken.current % 2);
    }
    try {
      const canvas = await grabPhoto(v, streamRef.current, torch);
      // El contorno en vivo solo sirve si la foto tiene el mismo encuadre que el video.
      const same = Math.abs(canvas.width / canvas.height / (v.videoWidth / v.videoHeight) - 1) < 0.02;
      enqueue(canvas, asId, same ? hint : null);
    } finally {
      busyShot.current = false;
      setCapturing(false);
    }
  };

  useEffect(() => {
    shootRef.current = () => void shoot();
  });

  const toggleAuto = () => {
    setAuto(!auto);
    setAutoCapture(!auto);
    live.current.armed = true;
    setWaiting(false);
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

  const message = capturing
    ? "Capturando…"
    : !quad
      ? mode === "id"
        ? "Apunta a la tarjeta"
        : "Apunta al documento"
      : waiting
        ? mode === "id" && idStep === 1
          ? "Listo. Voltea la tarjeta"
          : "Listo. Pon la siguiente página"
        : auto
          ? "No te muevas…"
          : "Documento detectado";

  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    for (const f of files) enqueue(await blobToCanvas(f), mode === "id");
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white">
      <div ref={stageRef} className="relative min-h-0 flex-1">
        <video
          ref={videoRef}
          playsInline
          muted
          onLoadedMetadata={(e) => setVideoSize({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })}
          onResize={(e) => setVideoSize({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })}
          className="h-full w-full object-contain"
        />
        {!noCamera && quad && view.w > 0 && (
          <svg
            viewBox={`0 0 ${view.w} ${view.h}`}
            width={view.w}
            height={view.h}
            className="pointer-events-none absolute"
            style={{ left: (stage.w - view.w) / 2, top: (stage.h - view.h) / 2 }}
          >
            <polygon
              points={quad.map((p) => `${p.x * view.w},${p.y * view.h}`).join(" ")}
              fill={`rgb(34 197 94 / ${0.06 + hold * 0.12})`}
              stroke={hold >= 1 || !auto ? "#22c55e" : "white"}
              strokeWidth={3}
              strokeLinejoin="round"
            />
          </svg>
        )}
        {!noCamera && (
          <p className="pointer-events-none absolute inset-x-0 bottom-3 mx-auto w-fit rounded-full bg-black/60 px-3 py-1 text-sm">
            {message}
          </p>
        )}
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
            <button
              type="button"
              aria-label="Disparo automático"
              aria-pressed={auto}
              onClick={toggleAuto}
              className={`flex h-11 items-center gap-1.5 rounded-full px-3 text-sm font-medium ${auto ? "bg-white text-black" : "bg-black/50"}`}
            >
              <ScanLine className="size-4" /> Auto
            </button>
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
            onClick={() => void shoot()}
            disabled={noCamera || capturing}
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
