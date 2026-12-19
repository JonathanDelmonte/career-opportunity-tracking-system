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

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Bibliotecas Node-only usadas em geração/leitura de documentos.
  serverExternalPackages: ["@react-pdf/renderer", "@node-rs/argon2", "mammoth", "unpdf", "pino"],
  // Fontes lidas do disco na geração do PDF. O rastreamento já as encontra; isto garante que
  // continuem no pacote da função (Vercel e saída standalone) se o código mudar.
  outputFileTracingIncludes: {
    "/api/v1/resumes/*/export": ["./assets/fonts/**/*"],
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
    ];
  },
};

export default nextConfig;
