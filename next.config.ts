import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isProd ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] : []),
];

// Fontes lidas do disco para gerar PDFs. O rastreamento já as encontra; isto garante que continuem no
// pacote de cada função (Vercel e saída standalone) se o código mudar.
const FONTS = ["./assets/fonts/**/*"];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Bibliotecas Node-only usadas em geração/leitura de documentos.
  serverExternalPackages: ["@react-pdf/renderer", "@node-rs/argon2", "mammoth", "unpdf", "pino"],
  outputFileTracingIncludes: {
    "/api/v1/resumes/*/export": FONTS,
    "/api/v1/letters/*/export": FONTS,
    "/api/v1/extensao/*": FONTS,
    "/api/v1/extensao/pacote": ["./extension/**/*"],
    // Quem aprova ou registra uma candidatura guarda o PDF do que foi enviado.
    "/api/v1/tarefas/busca": FONTS,
    "/candidaturas": FONTS,
    "/candidaturas/*": FONTS,
    "/oportunidades/*": FONTS,
  },
  experimental: {
    serverActions: {
      // Importação de currículos e documentos (validado também no servidor).
      bodySizeLimit: "12mb",
    },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Bandeiras dos seletores de país: mudam raramente e aparecem em dezenas de itens por tela.
      { source: "/flags/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=2592000" }] },
      // O serviço de avisos precisa ser sempre o desta versão, e só pode carregar arquivos do próprio Farol.
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'" },
        ],
      },
    ];
  },
};

export default nextConfig;
