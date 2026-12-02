"use client";

import { useEffect, useState } from "react";

/** URL temporal para mostrar un Blob; se libera al desmontar o al cambiar el blob. */
export function useBlobUrl(blob: Blob | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob || !blob.size) {
      // Sincroniza con un recurso externo (URL de objeto del navegador): el setState es intencional.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}
