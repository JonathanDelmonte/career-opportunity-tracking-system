import type { MetadataRoute } from "next";

/** Deixa o Farol ser instalado como aplicativo. No iPhone, é o que libera os avisos. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Farol",
    short_name: "Farol",
    description: "Vagas, candidaturas e eventos num só lugar.",
    lang: "pt-BR",
    start_url: "/painel",
    scope: "/",
    display: "standalone",
    background_color: "#07080a",
    theme_color: "#07080a",
    icons: [
      { src: "/icones/farol-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icones/farol-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icones/farol-recorte-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
