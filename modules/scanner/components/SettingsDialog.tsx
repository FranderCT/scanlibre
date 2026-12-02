"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { FILTERS, type FilterId } from "../models/Doc";
import { requestPersistence } from "../services/db";
import { getDefaultFilter, setDefaultFilter } from "../services/settings";

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [filter, setFilter] = useState<FilterId>(getDefaultFilter);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="m-auto w-[min(92vw,26rem)] rounded-2xl bg-background p-0 text-foreground shadow-xl"
    >
      <div className="space-y-5 p-5">
        <h2 className="text-lg font-semibold">Ajustes</h2>

        <div className="space-y-2">
          <p className="text-sm font-medium">Filtro por defecto al escanear</p>
          <div className="grid grid-cols-2 gap-2">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setFilter(f.id);
                  setDefaultFilter(f.id);
                }}
                className={`rounded-lg border px-3 py-2 text-sm ${
                  filter === f.id ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">Almacenamiento</p>
          <p className="text-sm text-muted-foreground">
            Tus documentos se guardan solo en este dispositivo. Pide al navegador que no los borre si hace falta espacio.
          </p>
          <Button
            size="sm"
            onClick={async () =>
              toast[(await requestPersistence()) ? "success" : "info"](
                (await requestPersistence())
                  ? "Almacenamiento protegido"
                  : "El navegador decidirá cuándo liberar espacio",
              )
            }
          >
            Proteger mis documentos
          </Button>
        </div>

        <div className="flex justify-end">
          <Button variant="primary" onClick={() => ref.current?.close()}>
            Listo
          </Button>
        </div>
      </div>
    </dialog>
  );
}
