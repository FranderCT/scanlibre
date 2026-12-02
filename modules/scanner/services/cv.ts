/* eslint-disable @typescript-eslint/no-explicit-any */
import type { PageEdits, Point } from "../models/Doc";
import { FULL_CORNERS } from "../models/Doc";
import { makeCanvas } from "../utils/images";

/**
 * Procesamiento de imagen con OpenCV.js (se carga una sola vez, bajo demanda).
 * Detección del documento, corrección de perspectiva y filtros tipo escáner.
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

/** Indica si OpenCV ya está listo para usarse (sin esperar). */
export function cvReady(): boolean {
  return typeof window !== "undefined" && Boolean((window as any).cv?.Mat);
}

const cv = () => (window as any).cv;

type Own = <M extends { delete(): void }>(m: M) => M;

/** Ejecuta `fn` y libera todas las Mat registradas, pase lo que pase. */
function withMats<T>(fn: (own: Own) => T): T {
  const mats: { delete(): void }[] = [];
  const own: Own = (m) => {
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

const odd = (n: number) => Math.max(3, Math.round(n) | 1);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function isFullFrame(corners: Point[]): boolean {
  return corners.every((p, i) => Math.abs(p.x - FULL_CORNERS[i].x) < 0.003 && Math.abs(p.y - FULL_CORNERS[i].y) < 0.003);
}

/* ───────────────────────── Detección del documento ───────────────────────── */

type Pt = [number, number];

export interface Detection {
  /** Esquinas en coordenadas 0–1: sup-izq, sup-der, inf-der, inf-izq. */
  corners: Point[];
  /** Confianza 0–1: contraste de los cuatro bordes × forma × aspecto de papel. */
  score: number;
}

/** Confianza mínima para aceptar una detección. */
export const MIN_SCORE = 0.06;

/** Ordena 4 puntos en sentido horario empezando por el de arriba a la izquierda. */
function orderQuad(pts: Pt[]): Pt[] {
  const cx = pts.reduce((s, p) => s + p[0], 0) / 4;
  const cy = pts.reduce((s, p) => s + p[1], 0) / 4;
  const sorted = [...pts].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let start = 0;
  sorted.forEach((p, i) => {
    if (p[0] + p[1] < sorted[start][0] + sorted[start][1]) start = i;
  });
  return [0, 1, 2, 3].map((i) => sorted[(start + i) % 4]);
}

interface Features {
  w: number;
  h: number;
  gray: Uint8Array;
  sat: Uint8Array;
  val: Uint8Array;
}

/**
 * Contraste de un lado del cuadrilátero: compara muestras justo adentro y justo afuera
 * del borde (luminosidad y saturación). Un borde real del papel contrasta en todo su largo.
 */
function sideContrast(f: Features, p: Pt, q: Pt, c: Pt): number {
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const len = Math.hypot(dx, dy) || 1;
  let nx = -dy / len;
  let ny = dx / len;
  // La normal debe apuntar hacia afuera (lejos del centro).
  if ((p[0] + dx / 2 - c[0]) * nx + (p[1] + dy / 2 - c[1]) * ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  const d = Math.max(3, Math.round(Math.max(f.w, f.h) * 0.012));
  const N = 24;
  const vals: number[] = [];
  for (let i = 0; i < N; i++) {
    const t = 0.08 + (0.84 * i) / (N - 1);
    const x = p[0] + dx * t;
    const y = p[1] + dy * t;
    const xi = Math.round(x - nx * d);
    const yi = Math.round(y - ny * d);
    const xo = Math.round(x + nx * d);
    const yo = Math.round(y + ny * d);
    if (xo < 0 || yo < 0 || xo >= f.w || yo >= f.h || xi < 0 || yi < 0 || xi >= f.w || yi >= f.h) {
      vals.push(0);
      continue;
    }
    const a = yi * f.w + xi;
    const b = yo * f.w + xo;
    vals.push(Math.abs(f.gray[a] - f.gray[b]) + 0.8 * Math.abs(f.sat[a] - f.sat[b]));
  }
  vals.sort((a, b) => a - b);
  // Percentil 35: tolera dedos o sombras sobre una parte del borde.
  return vals[Math.floor(N * 0.35)];
}

/** Fracción del interior que es color intenso (madera, mesa, tela): el papel casi no tiene. */
function colorFraction(f: Features, quad: Pt[]): number {
  const xs = quad.map((p) => p[0]);
  const ys = quad.map((p) => p[1]);
  const step = Math.max(2, Math.round(Math.max(f.w, f.h) / 90));
  let inside = 0;
  let colored = 0;
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(f.h - 1, Math.max(...ys)); y += step) {
    for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(f.w - 1, Math.max(...xs)); x += step) {
      let inQuad = true;
      for (let i = 0; i < 4 && inQuad; i++) {
        const a = quad[i];
        const b = quad[(i + 1) % 4];
        if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) inQuad = false;
      }
      if (!inQuad) continue;
      inside++;
      const k = y * f.w + Math.round(x);
      if (f.sat[k] > 85 && f.val[k] > 50) colored++;
    }
  }
  return inside ? colored / inside : 1;
}

/** Confianza del cuadrilátero (0 = descartado) y prioridad para elegir entre candidatos. */
function scoreQuad(f: Features, raw: Pt[], paper: boolean): { score: number; rank: number } {
  const none = { score: 0, rank: 0 };
  const quad = orderQuad(raw);
  const area = Math.abs(
    quad.reduce((s, p, i) => {
      const q = quad[(i + 1) % 4];
      return s + p[0] * q[1] - q[0] * p[1];
    }, 0) / 2,
  );
  const areaFrac = area / (f.w * f.h);
  if (areaFrac < 0.08 || areaFrac > 0.995) return none;

  // Forma: lados no demasiado cortos y ángulos razonables (perspectiva moderada).
  const minDim = Math.min(f.w, f.h);
  let angleDev = 0;
  for (let i = 0; i < 4; i++) {
    const p = quad[(i + 3) % 4];
    const c = quad[i];
    const n = quad[(i + 1) % 4];
    const a = [p[0] - c[0], p[1] - c[1]];
    const b = [n[0] - c[0], n[1] - c[1]];
    const la = Math.hypot(a[0], a[1]);
    const lb = Math.hypot(b[0], b[1]);
    if (la < minDim * 0.12 || lb < minDim * 0.12) return none;
    const ang = (Math.acos(clamp((a[0] * b[0] + a[1] * b[1]) / (la * lb), -1, 1)) * 180) / Math.PI;
    if (ang < 45 || ang > 135) return none;
    angleDev += Math.abs(ang - 90);
  }
  const shape = clamp(1 - angleDev / 4 / 60, 0.3, 1);

  const c: Pt = [quad.reduce((s, p) => s + p[0], 0) / 4, quad.reduce((s, p) => s + p[1], 0) / 4];
  const sides = quad.map((p, i) => sideContrast(f, p, quad[(i + 1) % 4], c));
  const contrast = (0.6 * Math.min(...sides) + 0.4 * (sides.reduce((s, v) => s + v, 0) / 4)) / 255;

  const color = paper ? clamp(1 - 2.2 * colorFraction(f, quad), 0.15, 1) : 1;
  const score = contrast * shape * color;
  // Entre candidatos válidos se prefiere el más grande: el documento suele ser lo principal de la foto.
  return { score, rank: score * Math.sqrt(areaFrac) };
}

/** Convierte un contorno en cuadrilátero convexo, si se puede. */
function toQuad(contour: any, own: Own): Pt[] | null {
  const peri = cv().arcLength(contour, true);
  const tryApprox = (c: any): Pt[] | null => {
    for (const eps of [0.02, 0.03, 0.045]) {
      const ap = own(new (cv().Mat)());
      cv().approxPolyDP(c, ap, eps * peri, true);
      if (ap.rows === 4 && cv().isContourConvex(ap)) {
        const d = ap.data32S;
        return [
          [d[0], d[1]],
          [d[2], d[3]],
          [d[4], d[5]],
          [d[6], d[7]],
        ];
      }
    }
    return null;
  };
  const direct = tryApprox(contour);
  if (direct) return direct;
  // Con un dedo o una esquina doblada el contorno no cierra en 4 vértices: se prueba su envolvente.
  const hull = own(new (cv().Mat)());
  cv().convexHull(contour, hull, false, true);
  return tryApprox(hull);
}

function binarizations(f: { gray: any; white: any }, own: Own): any[] {
  const maps: any[] = [];
  const k3 = own(cv().getStructuringElement(cv().MORPH_RECT, new (cv().Size)(3, 3)));
  const k5 = own(cv().getStructuringElement(cv().MORPH_RECT, new (cv().Size)(5, 5)));
  const canny = (src: any, lo: number, hi: number) => {
    const e = own(new (cv().Mat)());
    cv().Canny(src, e, lo, hi);
    cv().dilate(e, e, k3, new (cv().Point)(-1, -1), 2);
    maps.push(e);
  };
  const otsu = (src: any) => {
    const b = own(new (cv().Mat)());
    cv().threshold(src, b, 0, 255, cv().THRESH_BINARY + cv().THRESH_OTSU);
    cv().morphologyEx(b, b, cv().MORPH_OPEN, k5);
    maps.push(b);
  };
  canny(f.gray, 30, 90);
  canny(f.gray, 60, 160);
  canny(f.white, 30, 90);
  otsu(f.gray);
  otsu(f.white);
  return maps;
}

/**
 * Busca el documento en la imagen. Devuelve `null` si no hay ninguno convincente.
 * `paper`: favorece regiones claras y sin color (hojas); apagarlo para tarjetas a color.
 */
export function findDocument(source: HTMLCanvasElement, opts: { maxSide?: number; paper?: boolean } = {}): Detection | null {
  const maxSide = opts.maxSide ?? 800;
  const paper = opts.paper ?? true;
  return withMats((own) => {
    const src = own(cv().imread(source));
    const sc = Math.min(1, maxSide / Math.max(src.cols, src.rows));
    const small = own(new (cv().Mat)());
    cv().resize(src, small, new (cv().Size)(Math.round(src.cols * sc), Math.round(src.rows * sc)), 0, 0, cv().INTER_AREA);
    const rgb = own(new (cv().Mat)());
    cv().cvtColor(small, rgb, cv().COLOR_RGBA2RGB);

    const gray = own(new (cv().Mat)());
    cv().cvtColor(rgb, gray, cv().COLOR_RGB2GRAY);
    cv().GaussianBlur(gray, gray, new (cv().Size)(5, 5), 0);
    const hsv = own(new (cv().Mat)());
    cv().cvtColor(rgb, hsv, cv().COLOR_RGB2HSV);
    const ch = own(new (cv().MatVector)());
    cv().split(hsv, ch);
    const sat = own(ch.get(1));
    const val = own(ch.get(2));
    cv().GaussianBlur(sat, sat, new (cv().Size)(5, 5), 0);
    // "Blancura": claro y sin color. Separa el papel de mesas de madera o telas.
    const white = own(new (cv().Mat)());
    cv().addWeighted(val, 1, sat, -1.5, 0, white);
    cv().GaussianBlur(white, white, new (cv().Size)(5, 5), 0);

    const f: Features = {
      w: gray.cols,
      h: gray.rows,
      gray: gray.data.slice(),
      sat: sat.data.slice(),
      val: val.data.slice(),
    };

    let best: Pt[] | null = null;
    let bestScore = 0;
    let bestRank = 0;
    const area = f.w * f.h;
    for (const bin of binarizations({ gray, white }, own)) {
      const contours = own(new (cv().MatVector)());
      const hier = own(new (cv().Mat)());
      cv().findContours(bin, contours, hier, cv().RETR_LIST, cv().CHAIN_APPROX_SIMPLE);
      for (let i = 0; i < contours.size(); i++) {
        const c = own(contours.get(i));
        const a = cv().contourArea(c);
        if (a < area * 0.08 || a > area * 0.995) continue;
        const quad = toQuad(c, own);
        if (!quad) continue;
        const s = scoreQuad(f, quad, paper);
        if (s.score >= MIN_SCORE && s.rank > bestRank) {
          bestRank = s.rank;
          bestScore = s.score;
          best = quad;
        }
      }
    }

    if (!best) return null;
    const ordered = orderQuad(best);
    const cx = ordered.reduce((s, p) => s + p[0], 0) / 4;
    const cy = ordered.reduce((s, p) => s + p[1], 0) / 4;
    // Se acerca cada esquina un 1,5 % al centro: el contorno queda justo sobre el borde del papel.
    return {
      score: bestScore,
      corners: ordered.map(([x, y]) => ({
        x: clamp((x + (cx - x) * 0.015) / f.w, 0, 1),
        y: clamp((y + (cy - y) * 0.015) / f.h, 0, 1),
      })),
    };
  });
}

/* ───────────────────────── Perspectiva ───────────────────────── */

type V3 = [number, number, number];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Proporciones de hojas comunes (ancho/alto): A4, Carta, Oficio y tarjeta ID. */
const PAPER_RATIOS = [1 / Math.SQRT2, 8.5 / 11, 8.5 / 14, 85.6 / 53.98];

/**
 * Proporción real (ancho/alto) del rectángulo fotografiado en perspectiva.
 * Método de Zhang y He (2007): estima la distancia focal a partir del propio cuadrilátero.
 * P = [sup-izq, sup-der, inf-der, inf-izq] en píxeles.
 */
export function rectAspect(P: number[][], cols: number, rows: number): number {
  const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const naive = Math.max(dist(P[0], P[1]), dist(P[3], P[2])) / Math.max(dist(P[0], P[3]), dist(P[1], P[2]));
  const u0 = cols / 2;
  const v0 = rows / 2;
  const m = (p: number[]): V3 => [p[0] - u0, p[1] - v0, 1];
  const [m1, m2, m4, m3] = [m(P[0]), m(P[1]), m(P[2]), m(P[3])];
  let ratio = naive;
  const k2 = dot(cross(m1, m4), m3) / dot(cross(m2, m4), m3);
  const k3 = dot(cross(m1, m4), m2) / dot(cross(m3, m4), m2);
  const n2: V3 = [k2 * m2[0] - m1[0], k2 * m2[1] - m1[1], k2 * m2[2] - m1[2]];
  const n3: V3 = [k3 * m3[0] - m1[0], k3 * m3[1] - m1[1], k3 * m3[2] - m1[2]];
  // Si los lados opuestos son casi paralelos no hay perspectiva que corregir: vale la medida directa.
  if (Math.abs(n2[2]) > 1e-3 && Math.abs(n3[2]) > 1e-3) {
    const f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
    const long = Math.max(cols, rows);
    if (f2 > (0.3 * long) ** 2 && f2 < (6 * long) ** 2) {
      const r = Math.sqrt((n2[0] ** 2 + n2[1] ** 2) / f2 + n2[2] ** 2) / Math.sqrt((n3[0] ** 2 + n3[1] ** 2) / f2 + n3[2] ** 2);
      if (Number.isFinite(r) && Math.abs(r / naive - 1) < 0.4) ratio = r;
    }
  }
  // Si queda muy cerca de un tamaño de hoja conocido, se ajusta exacto.
  for (const t of PAPER_RATIOS.flatMap((r) => [r, 1 / r])) {
    if (Math.abs(ratio / t - 1) < 0.035) return t;
  }
  return ratio;
}

/** Corrige la perspectiva llevando el cuadrilátero a un rectángulo con su proporción real. */
function warp(src: any, corners: Point[], maxSide: number, own: Own) {
  const P = corners.map((c) => [c.x * src.cols, c.y * src.rows]);
  const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const ratio = rectAspect(P, src.cols, src.rows);
  // Se conserva la resolución del lado más largo detectado.
  const long = Math.max(dist(P[0], P[1]), dist(P[3], P[2]), dist(P[0], P[3]), dist(P[1], P[2]));
  let W = ratio >= 1 ? long : long * ratio;
  let H = ratio >= 1 ? long / ratio : long;
  const s = Math.min(1, maxSide / Math.max(W, H));
  W = Math.max(8, Math.round(W * s));
  H = Math.max(8, Math.round(H * s));
  const a = own(cv().matFromArray(4, 1, cv().CV_32FC2, P.flat()));
  const b = own(cv().matFromArray(4, 1, cv().CV_32FC2, [0, 0, W, 0, W, H, 0, H]));
  const M = own(cv().getPerspectiveTransform(a, b));
  const dst = own(new (cv().Mat)());
  cv().warpPerspective(src, dst, M, new (cv().Size)(W, H), cv().INTER_CUBIC, cv().BORDER_REPLICATE, new (cv().Scalar)());
  return dst;
}

/* ───────────────────────── Filtros ───────────────────────── */

/**
 * Estima la iluminación del papel (sin el texto) y divide la imagen entre ella:
 * quita sombras, deja el papel blanco y corrige el tono de la luz.
 */
function normalizeBackground(src: any, own: Own) {
  const s = Math.min(1, 720 / Math.max(src.cols, src.rows));
  const small = own(new (cv().Mat)());
  cv().resize(src, small, new (cv().Size)(Math.max(1, Math.round(src.cols * s)), Math.max(1, Math.round(src.rows * s))), 0, 0, cv().INTER_AREA);
  // El cierre (máximo y luego mínimo) borra texto y logos, pero conserva el contorno de las sombras.
  const k = odd(Math.max(small.cols, small.rows) / 13);
  const kernel = own(cv().getStructuringElement(cv().MORPH_RECT, new (cv().Size)(k, k)));
  cv().morphologyEx(small, small, cv().MORPH_CLOSE, kernel);
  cv().medianBlur(small, small, 5);
  cv().GaussianBlur(small, small, new (cv().Size)(0, 0), 2);
  // Piso: una foto o un bloque oscuro grande no se toma como "papel en sombra" y no se lava.
  const m = cv().mean(small);
  const floor = own(new (cv().Mat)(small.rows, small.cols, small.type(), new (cv().Scalar)(m[0] * 0.45, m[1] * 0.45, m[2] * 0.45, 255)));
  cv().max(small, floor, small);
  const bg = own(new (cv().Mat)());
  cv().resize(small, bg, new (cv().Size)(src.cols, src.rows), 0, 0, cv().INTER_LINEAR);
  const out = own(new (cv().Mat)());
  cv().divide(src, bg, out, 255, -1);
  return out;
}

/** Curva de tonos: negro y blanco de corte más gamma (>1 oscurece medios tonos). */
function curve(src: any, black: number, white: number, gamma: number, own: Own) {
  const lut = Array.from({ length: 256 }, (_, x) => Math.round(255 * clamp((x - black) / (white - black), 0, 1) ** gamma));
  const l = own(cv().matFromArray(1, 256, cv().CV_8UC1, lut));
  const out = own(new (cv().Mat)());
  cv().LUT(src, l, out);
  return out;
}

/** Máscara de enfoque: realza el borde de las letras. */
function sharpen(src: any, amount: number, own: Own) {
  const sigma = Math.max(1, Math.max(src.cols, src.rows) / 1800);
  const blur = own(new (cv().Mat)());
  cv().GaussianBlur(src, blur, new (cv().Size)(0, 0), sigma);
  const out = own(new (cv().Mat)());
  cv().addWeighted(src, 1 + amount, blur, -amount, 0, out);
  return out;
}

/** Blanco y negro con umbral local: texto nítido aunque la luz no sea pareja. */
function binarize(gray: any, bright: number, own: Own) {
  const block = odd(Math.max(15, Math.max(gray.cols, gray.rows) / 45));
  const bw = own(new (cv().Mat)());
  cv().adaptiveThreshold(gray, bw, 255, cv().ADAPTIVE_THRESH_GAUSSIAN_C, cv().THRESH_BINARY, block, 14 + bright * 0.12);
  // Lo muy claro siempre es papel (evita puntos y el texto del reverso)...
  const light = own(new (cv().Mat)());
  cv().threshold(gray, light, 205 - bright * 0.3, 255, cv().THRESH_BINARY);
  cv().bitwise_or(bw, light, bw);
  // ...y lo muy oscuro siempre es tinta (rellena bloques y letras gruesas).
  const notDark = own(new (cv().Mat)());
  cv().threshold(gray, notDark, 85 - bright * 0.3, 255, cv().THRESH_BINARY);
  cv().bitwise_and(bw, notDark, bw);
  return bw;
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
      // Papel blanco parejo, texto oscuro y colores vivos; lo muy claro (texto del reverso) se va.
      cur = curve(sharpen(normalizeBackground(cur, own), 0.6, own), 18, 222, 1.25, own);
    } else if (edits.filter === "gray" || edits.filter === "bw") {
      const norm = normalizeBackground(cur, own);
      const gray = own(new (cv().Mat)());
      cv().cvtColor(norm, gray, cv().COLOR_RGB2GRAY);
      cur = edits.filter === "gray" ? curve(sharpen(gray, 0.6, own), 18, 226, 1.2, own) : binarize(gray, edits.bright, own);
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
