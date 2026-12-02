"use client";

import { useEffect, useState } from "react";

/**
 * Tamaño en píxeles de un elemento, actualizado con ResizeObserver.
 * Devuelve una ref con callback: funciona aunque el elemento se monte más tarde.
 */
export function useElementSize<T extends HTMLElement>() {
  const [el, setEl] = useState<T | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      setSize({ w: entry.contentRect.width, h: entry.contentRect.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, size] as const;
}

/** Ajusta una imagen (iw × ih) dentro de una caja, sin deformarla. */
export function fitInside(iw: number, ih: number, box: { w: number; h: number }) {
  if (!iw || !ih || !box.w || !box.h) return { w: 0, h: 0 };
  const s = Math.min(box.w / iw, box.h / ih);
  return { w: Math.floor(iw * s), h: Math.floor(ih * s) };
}
