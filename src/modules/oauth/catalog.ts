/** Contas externas que uma pessoa liga ao Farol por OAuth. Sem acesso ao banco: a tela também usa. */

export const OAUTH_PROVIDERS = ["google", "microsoft"] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];
export const isOAuthProvider = (v: unknown): v is OAuthProvider => typeof v === "string" && (OAUTH_PROVIDERS as readonly string[]).includes(v);

/** Nome e as formas que entram nas frases. */
export const PROVIDERS: Record<OAuthProvider, { name: string; The: string; at: string; of: string }> = {
  google: { name: "Google", The: "O Google", at: "no Google", of: "do Google" },
  microsoft: { name: "Microsoft", The: "A Microsoft", at: "na Microsoft", of: "da Microsoft" },
};

/** Cada autorização serve a um uso só, com a menor permissão que ele exige. */
export const OAUTH_PURPOSES = ["calendar", "mailbox"] as const;
export type OAuthPurpose = (typeof OAUTH_PURPOSES)[number];

/** Endereço para onde a conta devolve a pessoa. Precisa estar igual no cadastro do aplicativo. */
export const returnPath = (provider: OAuthProvider) => `/api/v1/integracoes/${provider}/retorno`;
