import { NextResponse, type NextRequest } from "next/server";

// Proxy (antigo middleware): CSP com nonce por requisição e redirecionamento otimista de
// autenticação. A verificação real da sessão acontece no servidor (src/modules/auth/dal.ts).

const PUBLIC_PATHS = ["/entrar", "/cadastro", "/privacidade"];
const SESSION_COOKIES = ["__Host-farol_session", "farol_session"];

function buildCsp(nonce: string, isDev: boolean, https: boolean): string {
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' ${isDev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    // atributos style (React) — necessários para alguns componentes; não permitem <style> injetado
    `style-src-attr 'unsafe-inline'`,
    `img-src 'self' blob: data:`,
    `font-src 'self'`,
    `connect-src 'self'`,
    `frame-src 'self'`,
    `worker-src 'self'`,
    `manifest-src 'self'`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'self'`,
    ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hasSession = SESSION_COOKIES.some((c) => request.cookies.has(c));
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (pathname === "/") {
    return NextResponse.redirect(new URL(hasSession ? "/painel" : "/entrar", request.url));
  }
  if (!isPublic && !hasSession) {
    const url = new URL("/entrar", request.url);
    url.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(url);
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV === "development";
  // Na Vercel o acesso é sempre por HTTPS, mesmo sem APP_URL definido.
  const https = (process.env.APP_URL ?? "").startsWith("https://") || Boolean(process.env.VERCEL);
  const csp = buildCsp(nonce, isDev, https);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  // Para voltar a esta página depois de aceitar uma versão nova da política (src/app/(app)/layout.tsx).
  requestHeaders.set("x-farol-path", `${pathname}${search}`);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|flags/|icones/|favicon.ico|icon.svg|apple-icon|manifest.webmanifest|sw.js|robots.txt).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
