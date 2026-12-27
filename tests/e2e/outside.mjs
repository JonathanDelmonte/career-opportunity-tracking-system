import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";

/**
 * Carregado antes do servidor de teste (NODE_OPTIONS). Tudo que o Farol pediria à internet vai para os serviços
 * de mentira (services.ts), que respondem com dados gravados. O que escapar disso não encontra o endereço.
 */

const SERVICES = process.env.E2E_SERVICES;
const LOCAL = /^(localhost|127\.0\.0\.1|\[?::1\]?)$/;
const detour = (url) => `${SERVICES}/outside?url=${encodeURIComponent(url)}`;

const { fetch } = globalThis;
globalThis.fetch = (input, init) => {
  const request = input instanceof Request ? input : null;
  const url = new URL(request ? request.url : input);
  if (LOCAL.test(url.hostname)) return fetch(input, init);
  return fetch(request ? new Request(detour(url), request) : detour(url), init);
};

const { request } = http;
for (const lib of [http, https]) {
  const real = lib.request;
  lib.request = (target, options, callback) => {
    if (!(target instanceof URL) || LOCAL.test(target.hostname)) return real(target, options, callback);
    return request(detour(target), { ...options, lookup: undefined }, callback);
  };
}

const { lookup } = dns;
const database = new URL(process.env.DATABASE_URL).hostname;
dns.lookup = (host, ...rest) => {
  if (host === database || LOCAL.test(host)) return lookup(host, ...rest);
  console.error(`Teste sem internet: o servidor tentou falar com ${host}.`);
  process.nextTick(rest.at(-1), Object.assign(new Error(`Sem internet no teste: ${host}`), { code: "ENOTFOUND" }));
};
syncBuiltinESMExports();
