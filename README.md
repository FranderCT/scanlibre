# ScanLibre

Escáner de documentos gratis, tipo CamScanner, sin cuenta, sin marca de agua y sin enviar nada a internet.
Next.js 16 + Tailwind 4. **No tiene backend**: todo corre en el navegador y los documentos se guardan en IndexedDB.

## Funciones

- Escanear con la cámara (captura continua, contorno del documento en vivo y disparo automático al quedar quieto) o importar fotos (botón o arrastrar y soltar).
- Detección automática del documento (puntúa cada contorno por contraste de sus 4 bordes y descarta mesas o fondos de color) y corrección de perspectiva con la proporción real de la hoja; ajuste manual arrastrando las 4 esquinas.
- Filtros: Color mágico (quita sombras, corrige el tono de la luz y borra el texto que se transparenta del reverso), Blanco y negro (umbral local), Grises, Original; brillo, contraste y giro.
- Modo **Tarjeta ID**: frente y reverso en una sola hoja A4.
- Documentos de varias páginas: reordenar, eliminar, renombrar y buscar por nombre o por texto.
- OCR en español e inglés (Tesseract, local) con texto editable y copiable.
- Exportar a PDF (A4, Carta o ajustado; calidad alta/media/baja; **texto buscable** opcional), ZIP de imágenes o TXT. Compartir con el menú del sistema si el navegador lo permite.
- PWA instalable y funcional sin conexión después de la primera visita.

## Desarrollo

```bash
pnpm install
pnpm dev        # http://localhost:3000
pnpm build && pnpm start
```

La cámara (`getUserMedia`) exige HTTPS o `localhost`. En una red local sin HTTPS, la app ofrece la cámara del sistema como alternativa.

## Estructura

```
app/                       layout, página (delgada), manifest
modules/scanner/
  models/Doc.ts            tipos: documento, página, ajustes
  services/
    db.ts                  IndexedDB (único punto de acceso a datos)
    cv.ts                  OpenCV: detección del documento, perspectiva, filtros
    pages.ts               crear/re-renderizar páginas, composición de tarjeta ID
    ocr.ts                 Tesseract.js
    export.ts              PDF (jsPDF), ZIP (JSZip), TXT
    library.ts             alta de documentos e importación
  hooks/                   rutas por hash, overlay de progreso, medidas
  components/              vistas: Home, Doc, Editor, Cámara, diálogos
public/vendor/             OpenCV.js y archivos de OCR (worker, core wasm, idiomas)
public/sw.js               service worker (modo sin conexión)
```

## Notas

- `public/vendor/` pesa ~30 MB (OpenCV 13 MB + OCR). Se carga bajo demanda y el service worker lo guarda en caché.
- El motor de imagen está aislado en `services/cv.ts` (`findDocument` y `processToCanvas`): se puede reemplazar por una versión en Rust/WebAssembly sin tocar la interfaz.
- Las rutas usan hash (`#/doc/ID`, `#/edit/ID/N`), por lo que se puede desplegar como sitio estático en cualquier hosting.
- Para agregar sincronización o cuentas en el futuro, el lugar es `services/db.ts`.
