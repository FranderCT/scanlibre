/* eslint-disable @typescript-eslint/no-explicit-any */
import type { PageEdits, Point } from "../models/Doc";
import { FULL_CORNERS } from "../models/Doc";
import { makeCanvas } from "../utils/images";

/**
 * Procesamiento de imagen con OpenCV.js (se carga una sola vez, bajo demanda).
 * Detección de bordes, corrección de perspectiva y filtros de documento.
 */

let ready: Promise<void> | null = null;

export function loadCV(): Promise<void> {
  if (ready) return ready;
  ready = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/vendor/opencv.js";
    script.async = true;
    script.onload = () => {
      const c = (window as any).cv;
      if (!c) return reject(new Error("OpenCV no cargó"));
      if (c.Mat) return resolve();
      if (typeof c.then === "function") {
        // Algunas compilaciones exponen cv como promesa. Se resuelve con undefined
        // para no devolver el módulo (que sería "thenable").
        c.then((m: any) => {
          (window as any).cv = m;
          resolve();
        });
        return;
      }
      c.onRuntimeInitialized = () => resolve();
    };
    script.onerror = () => {
      ready = null;
      reject(new Error("No se pudo cargar OpenCV"));
    };
    document.head.appendChild(script);
  });
  return ready;
}

const cv = () => (window as any).cv;

/** Ejecuta `fn` y libera todas las Mat registradas, pase lo que pase. */
function withMats<T>(fn: (own: <M extends { delete(): void }>(m: M) => M) => T): T {
  const mats: { delete(): void }[] = [];
  const own = <M extends { delete(): void }>(m: M): M => {
    mats.push(m);
    return m;
  };
  try {
    return fn(own);
  } finally {
    mats.forEach((m) => {
      try {
        m.delete();
      } catch {
        /* ya liberada */
      }
    });
  }
}

export function isFullFrame(corners: Point[]): boolean {
  return corners.every((p, i) => Math.abs(p.x - FULL_CORNERS[i].x) < 0.003 && Math.abs(p.y - FULL_CORNERS[i].y) < 0.003);
}

function orderPoints(pts: [number, number][]): [number, number][] {
  const sum = pts.map(([x, y]) => x + y);
  const diff = pts.map(([x, y]) => y - x);
  const tl = pts[sum.indexOf(Math.min(...sum))];
  const br = pts[sum.indexOf(Math.max(...sum))];
  const tr = pts[diff.indexOf(Math.min(...diff))];
  const bl = pts[diff.indexOf(Math.max(...diff))];
  return [tl, tr, br, bl];
}

const INSET: Point[] = [
  { x: 0.06, y: 0.06 },
  { x: 0.94, y: 0.06 },
  { x: 0.94, y: 0.94 },
  { x: 0.06, y: 0.94 },
];

/** Detecta el contorno cuadrilátero más grande (el documento). Coordenadas 0–1. */
export function detectCorners(canvas: HTMLCanvasElement): Point[] {
  return withMats((own) => {
    const src = own(cv().imread(canvas));
    const sc = Math.min(1, 640 / Math.max(src.cols, src.rows));
    const small = own(new (cv().Mat)());
    cv().resize(src, small, new (cv().Size)(Math.round(src.cols * sc), Math.round(src.rows * sc)), 0, 0, cv().INTER_AREA);
    const gray = own(new (cv().Mat)());
    cv().cvtColor(small, gray, cv().COLOR_RGBA2GRAY);
    cv().GaussianBlur(gray, gray, new (cv().Size)(5, 5), 0);

    const area = small.cols * small.rows;
    let best: [number, number][] | null = null;
    let bestArea = 0;

    const scan = (bin: any) => {
      const contours = own(new (cv().MatVector)());
      const hier = own(new (cv().Mat)());
      cv().findContours(bin, contours, hier, cv().RETR_LIST, cv().CHAIN_APPROX_SIMPLE);
      for (let i = 0; i < contours.size(); i++) {
        const c = contours.get(i);
        const a = cv().contourArea(c);
        if (a > area * 0.12 && a < area * 0.97 && a > bestArea) {
          const ap = new (cv().Mat)();
          cv().approxPolyDP(c, ap, 0.02 * cv().arcLength(c, true), true);
          if (ap.rows === 4 && cv().isContourConvex(ap)) {
            const d = ap.data32S;
            best = [
              [d[0], d[1]],
              [d[2], d[3]],
              [d[4], d[5]],
              [d[6], d[7]],
            ];
            bestArea = a;
          }
          ap.delete();
        }
        c.delete();
      }
    };

    const edges = own(new (cv().Mat)());
    cv().Canny(gray, edges, 50, 150);
    const kernel = own(cv().getStructuringElement(cv().MORPH_RECT, new (cv().Size)(3, 3)));
    cv().dilate(edges, edges, kernel, new (cv().Point)(-1, -1), 2);
    scan(edges);

    const bin = own(new (cv().Mat)());
    cv().threshold(gray, bin, 0, 255, cv().THRESH_BINARY + cv().THRESH_OTSU);
    scan(bin);

    if (!best) return INSET;
    const ordered = orderPoints(best);
    const cx = ordered.reduce((s, p) => s + p[0], 0) / 4;
    const cy = ordered.reduce((s, p) => s + p[1], 0) / 4;
    // Se acerca cada esquina un 2 % al centro: el borde detectado suele quedar justo afuera del papel.
    return ordered.map(([x, y]) => ({
      x: Math.min(1, Math.max(0, (x + (cx - x) * 0.02) / small.cols)),
      y: Math.min(1, Math.max(0, (y + (cy - y) * 0.02) / small.rows)),
    }));
  });
}

/** Corrige la perspectiva llevando el cuadrilátero a un rectángulo. */
function warp(src: any, corners: Point[], maxSide: number, own: <M extends { delete(): void }>(m: M) => M) {
  const P = corners.map((c) => [c.x * src.cols, c.y * src.rows]);
  const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let W = Math.max(dist(P[0], P[1]), dist(P[3], P[2]));
  let H = Math.max(dist(P[0], P[3]), dist(P[1], P[2]));
  const s = Math.min(1, maxSide / Math.max(W, H));
  W = Math.max(8, Math.round(W * s));
  H = Math.max(8, Math.round(H * s));
  const a = own(cv().matFromArray(4, 1, cv().CV_32FC2, P.flat()));
  const b = own(cv().matFromArray(4, 1, cv().CV_32FC2, [0, 0, W, 0, W, H, 0, H]));
  const M = own(cv().getPerspectiveTransform(a, b));
  const dst = own(new (cv().Mat)());
  cv().warpPerspective(src, dst, M, new (cv().Size)(W, H), cv().INTER_LINEAR, cv().BORDER_REPLICATE, new (cv().Scalar)());
  return dst;
}

/** Divide la imagen entre su fondo estimado: quita sombras y deja el papel blanco. */
function normalizeBackground(src: any, own: <M extends { delete(): void }>(m: M) => M) {
  const small = own(new (cv().Mat)());
  cv().resize(src, small, new (cv().Size)(Math.max(1, Math.round(src.cols / 4)), Math.max(1, Math.round(src.rows / 4))), 0, 0, cv().INTER_AREA);
  const k = own(cv().getStructuringElement(cv().MORPH_ELLIPSE, new (cv().Size)(9, 9)));
  cv().dilate(small, small, k);
  cv().GaussianBlur(small, small, new (cv().Size)(0, 0), 6);
  const bg = own(new (cv().Mat)());
  cv().resize(small, bg, new (cv().Size)(src.cols, src.rows), 0, 0, cv().INTER_LINEAR);
  const out = own(new (cv().Mat)());
  cv().divide(src, bg, out, 255, -1);
  return out;
}

function levels(m: any, black: number, white: number) {
  const alpha = 255 / (white - black);
  m.convertTo(m, -1, alpha, -black * alpha);
}

/**
 * Pipeline completo: recorte con perspectiva → rotación → filtro → brillo/contraste.
 * `maxSide` limita el tamaño del resultado (vista previa rápida vs. guardado final).
 */
export function processToCanvas(source: HTMLCanvasElement, edits: PageEdits, maxSide: number): HTMLCanvasElement {
  return withMats((own) => {
    const rgba = own(cv().imread(source));
    const rgb = own(new (cv().Mat)());
    cv().cvtColor(rgba, rgb, cv().COLOR_RGBA2RGB);

    let cur: any = rgb;
    if (!isFullFrame(edits.corners)) {
      cur = warp(rgb, edits.corners, maxSide, own);
    } else if (Math.max(rgb.cols, rgb.rows) > maxSide) {
      const s = maxSide / Math.max(rgb.cols, rgb.rows);
      cur = own(new (cv().Mat)());
      cv().resize(rgb, cur, new (cv().Size)(Math.round(rgb.cols * s), Math.round(rgb.rows * s)), 0, 0, cv().INTER_AREA);
    }

    if (edits.rot) {
      const code = { 90: cv().ROTATE_90_CLOCKWISE, 180: cv().ROTATE_180, 270: cv().ROTATE_90_COUNTERCLOCKWISE }[edits.rot];
      const rotated = own(new (cv().Mat)());
      cv().rotate(cur, rotated, code);
      cur = rotated;
    }

    if (edits.filter === "magic") {
      cur = normalizeBackground(cur, own);
      levels(cur, 35, 235);
    } else if (edits.filter === "gray" || edits.filter === "bw") {
      const norm = normalizeBackground(cur, own);
      const gray = own(new (cv().Mat)());
      cv().cvtColor(norm, gray, cv().COLOR_RGB2GRAY);
      if (edits.filter === "gray") {
        levels(gray, 40, 235);
        cur = gray;
      } else {
        const tmp = own(new (cv().Mat)());
        const otsu = cv().threshold(gray, tmp, 0, 255, cv().THRESH_BINARY + cv().THRESH_OTSU) as number;
        const t = Math.min(190, Math.max(130, otsu)) - edits.bright * 0.8;
        const bw = own(new (cv().Mat)());
        cv().threshold(gray, bw, t, 255, cv().THRESH_BINARY);
        cur = bw;
      }
    }

    if (edits.filter !== "bw" && (edits.bright || edits.contrast)) {
      const adj = own(new (cv().Mat)());
      const alpha = 1 + edits.contrast / 100;
      cur.convertTo(adj, -1, alpha, 128 * (1 - alpha) + edits.bright * 1.5);
      cur = adj;
    }

    const out = makeCanvas(cur.cols, cur.rows);
    cv().imshow(out, cur);
    return out;
  });
}
