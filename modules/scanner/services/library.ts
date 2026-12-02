import type { ScanDoc, ScanPage } from "../models/Doc";
import { blobToCanvas, defaultDocName, uid } from "../utils/images";
import { getDoc, putDoc, requestPersistence } from "./db";
import { newPage } from "./pages";

/** Agrega páginas a un documento existente, o crea uno nuevo si `docId` es null. */
export async function addPages(docId: string | null, pages: ScanPage[]): Promise<string> {
  let doc = docId ? await getDoc(docId) : null;
  if (!doc) {
    const now = Date.now();
    doc = { id: docId ?? uid(), name: defaultDocName(), created: now, updated: now, pages: [] };
  }
  doc.pages.push(...pages);
  await putDoc(doc);
  void requestPersistence();
  return doc.id;
}

export async function createEmptyDoc(): Promise<ScanDoc> {
  const now = Date.now();
  const doc: ScanDoc = { id: uid(), name: defaultDocName(), created: now, updated: now, pages: [] };
  await putDoc(doc);
  return doc;
}

/** Importa imágenes (galería, arrastrar y soltar) como páginas con recorte automático. */
export async function importFiles(
  files: File[],
  docId: string | null,
  onProgress?: (done: number, total: number) => void,
): Promise<string | null> {
  const images = files.filter((f) => f.type.startsWith("image/"));
  if (!images.length) return docId;
  const pages: ScanPage[] = [];
  for (let i = 0; i < images.length; i++) {
    onProgress?.(i, images.length);
    pages.push(await newPage(await blobToCanvas(images[i])));
  }
  onProgress?.(images.length, images.length);
  return addPages(docId, pages);
}

/** Abre el selector de archivos de imagen (debe llamarse desde un gesto del usuario). */
export function pickImages(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.multiple = true;
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.oncancel = () => resolve([]);
    input.click();
  });
}
