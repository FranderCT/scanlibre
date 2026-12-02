import type { OcrWord, ScanDoc, ScanPage } from "../models/Doc";
import { blobToCanvas, blobToDataURL, safeName, scaleCanvas, toBlob } from "../utils/images";

export type PageSize = "fit" | "a4" | "letter";
export type Quality = "high" | "medium" | "low";

export interface PdfOptions {
  size: PageSize;
  quality: Quality;
  /** Incluye capa de texto invisible (requiere OCR previo). */
  searchable: boolean;
}

const QUALITY: Record<Quality, { maxSide: number; jpeg: number } | null> = {
  high: null,
  medium: { maxSide: 1800, jpeg: 0.8 },
  low: { maxSide: 1200, jpeg: 0.62 },
};

const SIZES = { a4: [595.28, 841.89], letter: [612, 792] } as const;

async function imageFor(page: ScanPage, quality: Quality): Promise<Blob> {
  const q = QUALITY[quality];
  if (!q) return page.out;
  const canvas = scaleCanvas(await blobToCanvas(page.out, 4000), q.maxSide);
  return toBlob(canvas, q.jpeg);
}

function pageDims(page: ScanPage, size: PageSize): { pw: number; ph: number } {
  if (size === "fit") {
    // 150 dpi → puntos PDF
    return { pw: (page.w * 72) / 150, ph: (page.h * 72) / 150 };
  }
  const [w, h] = SIZES[size];
  return page.w > page.h ? { pw: h, ph: w } : { pw: w, ph: h };
}

interface Line {
  words: OcrWord[];
  height: number;
  baseline: number;
}

/**
 * Agrupa las palabras en renglones (mismo tamaño y línea base) para que la capa de texto
 * invisible se lea y se copie en el orden correcto.
 */
function groupLines(words: OcrWord[]): Line[] {
  const sorted = [...words].sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2);
  const lines: OcrWord[][] = [];
  let center = -Infinity;
  for (const w of sorted) {
    const c = (w.y0 + w.y1) / 2;
    const last = lines[lines.length - 1];
    if (last && Math.abs(c - center) < (w.y1 - w.y0) * 0.5) {
      last.push(w);
      center = (center * (last.length - 1) + c) / last.length;
    } else {
      lines.push([w]);
      center = c;
    }
  }
  const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
  return lines.map((ws) => ({
    words: ws.sort((a, b) => a.x0 - b.x0),
    height: median(ws.map((w) => w.y1 - w.y0)),
    baseline: median(ws.map((w) => w.y1)),
  }));
}

export async function buildPdf(doc: ScanDoc, opts: PdfOptions, onProgress?: (pct: number) => void): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  let pdf: InstanceType<typeof jsPDF> | null = null;

  for (let i = 0; i < doc.pages.length; i++) {
    onProgress?.(i / doc.pages.length);
    const page = doc.pages[i];
    const { pw, ph } = pageDims(page, opts.size);
    const orientation = pw > ph ? "l" : "p";
    if (!pdf) pdf = new jsPDF({ unit: "pt", format: [pw, ph], orientation, compress: true });
    else pdf.addPage([pw, ph], orientation);

    const scale = Math.min(pw / page.w, ph / page.h);
    const dw = page.w * scale;
    const dh = page.h * scale;
    const ox = (pw - dw) / 2;
    const oy = (ph - dh) / 2;

    const data = await blobToDataURL(await imageFor(page, opts.quality));
    pdf.addImage(data, "JPEG", ox, oy, dw, dh, undefined, "FAST");

    if (opts.searchable && page.words?.length) {
      pdf.setFont("helvetica", "normal");
      for (const line of groupLines(page.words)) {
        const hPt = line.height * scale;
        if (hPt < 1) continue;
        pdf.setFontSize(hPt * 0.85);
        const y = oy + line.baseline * scale - hPt * 0.2;
        for (const w of line.words) {
          pdf.text(w.t, ox + w.x0 * scale, y, { renderingMode: "invisible" });
        }
      }
    }
  }
  onProgress?.(1);
  return pdf!.output("blob");
}

export async function buildZip(doc: ScanDoc): Promise<Blob> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const base = safeName(doc.name);
  doc.pages.forEach((p, i) => zip.file(`${base}-${String(i + 1).padStart(2, "0")}.jpg`, p.out));
  return zip.generateAsync({ type: "blob" });
}

export function buildTxt(doc: ScanDoc): Blob {
  const text = doc.pages
    .map((p, i) => `--- Página ${i + 1} ---\n${p.text}`)
    .join("\n\n");
  return new Blob([text], { type: "text/plain;charset=utf-8" });
}
