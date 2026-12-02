import type { Metadata, Viewport } from "next";
import { Google_Sans } from "next/font/google";
import "./globals.css";

const googleSans = Google_Sans({
  subsets: ["latin", "latin-ext"],
  variable: "--font-google-sans",
  display: "swap",
  axes: ["opsz"],
  adjustFontFallback: false,
  fallback: ["ui-sans-serif", "system-ui", "Segoe UI", "Arial", "sans-serif"],
});

export const metadata: Metadata = {
  title: "ScanLibre · Escáner de documentos gratis",
  description:
    "Escanea documentos con la cámara, recorta, mejora, extrae texto (OCR) y exporta a PDF. Gratis, sin cuenta y sin salir de tu dispositivo.",
  applicationName: "ScanLibre",
  appleWebApp: { capable: true, title: "ScanLibre", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#2a2603",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" data-scroll-behavior="smooth" className={`${googleSans.variable} h-full`}>
      <body className={`${googleSans.className} flex min-h-full flex-col antialiased`}>{children}</body>
    </html>
  );
}
