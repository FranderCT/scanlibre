export type FilterId = "original" | "magic" | "gray" | "bw";

export type Rotation = 0 | 90 | 180 | 270;

export interface Point {
  x: number;
  y: number;
}

export interface OcrWord {
  t: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Ajustes editables de una página; el resultado se re-genera desde `orig`. */
export interface PageEdits {
  corners: Point[];
  filter: FilterId;
  bright: number;
  contrast: number;
  rot: Rotation;
}

export interface ScanPage extends PageEdits {
  id: string;
  /** Foto original (ya normalizada a máx. 2800 px). */
  orig: Blob;
  /** Resultado procesado (recorte + filtro) en JPEG. */
  out: Blob;
  thumb: Blob;
  w: number;
  h: number;
  /** Se incrementa en cada render para invalidar miniaturas. */
  rev: number;
  /** Página compuesta (tarjeta ID): no se recorta. */
  fixed?: boolean;
  text: string;
  words: OcrWord[] | null;
}

export interface ScanDoc {
  id: string;
  name: string;
  created: number;
  updated: number;
  pages: ScanPage[];
}

export const FILTERS: { id: FilterId; label: string }[] = [
  { id: "magic", label: "Color mágico" },
  { id: "bw", label: "Blanco y negro" },
  { id: "gray", label: "Grises" },
  { id: "original", label: "Original" },
];

export const FULL_CORNERS: Point[] = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];
