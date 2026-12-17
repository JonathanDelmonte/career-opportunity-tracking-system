import "server-only";
import { headers } from "next/headers";
import type { RequestMeta } from "./audit";

/**
 * IP e user-agent da requisição atual.
 * Observação: x-forwarded-for só é confiável atrás de um proxy reverso que o sobrescreva.
 */
export async function requestMeta(): Promise<RequestMeta> {
  const h = await headers();
  const xff = h.get("x-forwarded-for");
  const ip = (xff ? xff.split(",")[0]?.trim() : null) ?? h.get("x-real-ip") ?? null;
  return { ipAddress: ip, userAgent: h.get("user-agent") };
}
