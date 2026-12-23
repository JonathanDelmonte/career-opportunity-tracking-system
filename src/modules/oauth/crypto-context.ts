/** Contextos de criptografia das contas externas (usados também na rotação da MASTER_KEY). */
export const oauthAppContext = (profileId: string, provider: string) => `OAuthApp:${profileId}:${provider}`;
export const oauthTokenContext = (g: { profileId: string; provider: string; purpose: string }, token: "refresh" | "access") => `OAuthGrant:${g.profileId}:${g.provider}:${g.purpose}:${token}`;
