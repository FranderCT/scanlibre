import type { OcrWord, ScanDoc, ScanPage } from "../models/Doc";
import { putDoc } from "./db";

/** OCR con Tesseract.js, todo local (español + inglés), sin enviar nada a internet. */

type Worker = Awaited<ReturnType<(typeof import("tesseract.js"))["createWorker"]>>;

let workerPromise: Promise<Worker> | null = null;
let onProgress: ((pct: number, status: string) => void) | null = null;

function getWorker(): Promise<Worker> {
  workerPromise ??= import("tesseract.js").then(({ createWorker }) =>
    createWorker(["spa", "eng"], 1, {
      workerPath: `${location.origin}/vendor/tess/worker.min.js`,
      corePath: `${location.origin}/vendor/tess/core`,
      langPath: `${location.origin}/vendor/tess/lang`,
      workerBlobURL: false,
      gzip: true,
      logger: (m: { status: string; progress: number }) => onProgress?.(m.progress, m.status),
    }),
  );
  workerPromise.catch(() => (workerPromise = null));
  return workerPromise;
}

interface RawWord {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}
interface RawData {
  text: string;
  words?: RawWord[];
  blocks?: { paragraphs: { lines: { words: RawWord[] }[] }[] }[];
}

export async function ocrPage(page: ScanPage, progress?: (pct: number, status: string) => void): Promise<void> {
  onProgress = progress ?? null;
  try {
    const worker = await getWorker();
    const res = await worker.recognize(page.out, {}, { blocks: true } as never);
    const data = res.data as unknown as RawData;
    const raw: RawWord[] =
      data.words ?? data.blocks?.flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words))) ?? [];
    const words: OcrWord[] = raw
      .filter((w) => w.text.trim())
      .map((w) => ({ t: w.text, x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 }));
    page.text = data.text.trim();
    page.words = words;
  } finally {
    onProgress = null;
  }
}

/** Reconoce solo las páginas que aún no tienen texto. */
export async function ensureOcr(doc: ScanDoc, progress?: (pct: number, status: string) => void): Promise<void> {
  const todo = doc.pages.filter((p) => !p.words);
  for (let i = 0; i < todo.length; i++) {
    await ocrPage(todo[i], (pct, status) =>
      progress?.((i + pct) / todo.length, `Página ${i + 1} de ${todo.length}: ${status}`),
    );
  }
  if (todo.length) await putDoc(doc);
}
