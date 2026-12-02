export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function toBlob(canvas: HTMLCanvasElement, quality = 0.9, type = "image/jpeg"): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("No se pudo codificar la imagen"))), type, quality),
  );
}

export function scaleCanvas(src: HTMLCanvasElement, maxSide: number): HTMLCanvasElement {
  const s = Math.min(1, maxSide / Math.max(src.width, src.height));
  if (s === 1) return src;
  const c = makeCanvas(src.width * s, src.height * s);
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** Decodifica un archivo/blob respetando la orientación EXIF y limita el tamaño. */
export async function blobToCanvas(blob: Blob, maxSide = 2800): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = makeCanvas(bmp.width * s, bmp.height * s);
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c;
}

export function videoToCanvas(video: HTMLVideoElement, maxSide = 2800): HTMLCanvasElement {
  const s = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
  const c = makeCanvas(video.videoWidth * s, video.videoHeight * s);
  c.getContext("2d")!.drawImage(video, 0, 0, c.width, c.height);
  return c;
}

export function blobToDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export function downloadFile(file: File | Blob, name: string) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function safeName(name: string): string {
  return (name.trim() || "documento").replace(/[\\/:*?"<>|]+/g, "-").slice(0, 80);
}

export function defaultDocName(): string {
  const d = new Date();
  const fecha = d.toLocaleDateString("es-CR", { day: "numeric", month: "short", year: "numeric" });
  const hora = d.toLocaleTimeString("es-CR", { hour: "2-digit", minute: "2-digit" });
  return `Escaneo ${fecha} ${hora}`;
}
