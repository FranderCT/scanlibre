<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# ScanLibre

Escáner de documentos 100 % en el navegador (sin backend). Lee `README.md` para funciones y estructura.

- Todo el código vive en `modules/scanner/`; `app/page.tsx` solo monta `ScannerApp`.
- Acceso a datos solo por `services/db.ts`. El motor de imagen está aislado en `services/cv.ts`.
- `public/vendor/` son binarios de terceros (OpenCV, Tesseract): no editar ni pasar por lint.
- Rutas por hash, sin `useSearchParams`/`useParams`, a propósito: con `cacheComponents` evitan exigir `<Suspense>`.
- Interfaz en español. Acciones principales junto al título, sin botones flotantes.
- Verificar con `npx tsc --noEmit`, `npx eslint .` y `pnpm build`. Si hay un `pnpm dev` abierto, pararlo (por su PID, no con `pkill`) antes del build.
