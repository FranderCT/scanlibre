import type { FilterId, PageEdits, Point, ScanPage } from "../models/Doc";
import { FULL_CORNERS } from "../models/Doc";
import { blobToCanvas, makeCanvas, scaleCanvas, toBlob, uid } from "../utils/images";
import { findDocument, loadCV, processToCanvas } from "./cv";
import { getDefaultFilter } from "./settings";

const OUT_MAX = 2600;
const THUMB_MAX = 360;

/** Regenera `out` y `thumb` de la página a partir de la foto original. */
export async function renderPage(page: ScanPage, source: HTMLCanvasElement): Promise<void> {
  await loadCV();
  const out = processToCanvas(source, page, OUT_MAX);
  page.w = out.width;
  page.h = out.height;
  page.out = await toBlob(out, 0.9);
  page.thumb = await toBlob(scaleCanvas(out, THUMB_MAX), 0.75);
  page.rev += 1;
}

/** Distancia máxima entre esquinas correspondientes (coordenadas 0–1). */
export function quadDistance(a: Point[], b: Point[]): number {
  return Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)));
}

/**
 * Esquinas del documento en la foto. `hint` es el contorno que se veía en vivo en la cámara:
 * si la detección a resolución completa coincide se usa esta (más precisa); si no, se respeta
 * lo que el usuario vio al disparar.
 */
export function documentCorners(source: HTMLCanvasElement, hint?: Point[] | null, paper = true): Point[] {
  const det = findDocument(source, { maxSide: 800, paper });
  if (hint) return det && quadDistance(det.corners, hint) < 0.04 ? det.corners : hint;
  return det?.corners ?? FULL_CORNERS;
}

/** Crea una página nueva desde un canvas ya normalizado, con recorte automático. */
export async function newPage(
  source: HTMLCanvasElement,
  opts: { fixed?: boolean; filter?: FilterId; hint?: Point[] | null } = {},
): Promise<ScanPage> {
  await loadCV();
  const edits: PageEdits = {
    corners: opts.fixed ? FULL_CORNERS : documentCorners(source, opts.hint),
    filter: opts.filter ?? getDefaultFilter(),
    bright: 0,
    contrast: 0,
    rot: 0,
  };
  const page: ScanPage = {
    ...edits,
    id: uid(),
    orig: await toBlob(source, 0.92),
    out: new Blob(),
    thumb: new Blob(),
    w: 0,
    h: 0,
    rev: 0,
    fixed: opts.fixed,
    text: "",
    words: null,
  };
  await renderPage(page, source);
  return page;
}

export async function newPageFromBlob(blob: Blob): Promise<ScanPage> {
  return newPage(await blobToCanvas(blob));
}

/** Compone frente y reverso de una tarjeta en una sola hoja A4 (150 dpi). */
export function composeIdCard(front: HTMLCanvasElement, back: HTMLCanvasElement): HTMLCanvasElement {
  const sheet = makeCanvas(1240, 1754);
  const ctx = sheet.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  ctx.imageSmoothingQuality = "high";
  const place = (img: HTMLCanvasElement, y: number) => {
    const s = Math.min(900 / img.width, 640 / img.height);
    const w = img.width * s;
    const h = img.height * s;
    ctx.drawImage(img, (sheet.width - w) / 2, y, w, h);
    return h;
  };
  const h1 = place(front, 260);
  place(back, 260 + h1 + 140);
  return sheet;
}
