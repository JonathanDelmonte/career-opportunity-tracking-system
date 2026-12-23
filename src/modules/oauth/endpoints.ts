import "server-only";
import { env } from "@/lib/env";
import type { OAuthProvider } from "./catalog";

/**
 * Endereços oficiais do login e das APIs:
 * https://developers.google.com/identity/protocols/oauth2/web-server e
 * https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow.
 */
export function endpoints(provider: OAuthProvider): { authorize: string; token: string; revoke: string | null; api: string } {
  const test = (provider === "google" ? env().GOOGLE_API_URL : env().MICROSOFT_API_URL)?.replace(/\/+$/, "");
  if (provider === "google")
    return {
      authorize: `${test ?? "https://accounts.google.com"}/o/oauth2/v2/auth`,
      token: `${test ?? "https://oauth2.googleapis.com"}/token`,
      revoke: `${test ?? "https://oauth2.googleapis.com"}/revoke`,
      api: test ?? "https://www.googleapis.com",
    };
  // "common" aceita contas pessoais (Outlook.com) e de empresas e escolas.
  const login = `${test ?? "https://login.microsoftonline.com"}/common/oauth2/v2.0`;
  return { authorize: `${login}/authorize`, token: `${login}/token`, revoke: null, api: test ?? "https://graph.microsoft.com" };
}
