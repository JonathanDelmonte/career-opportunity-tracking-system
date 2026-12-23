import { PROVIDERS, type OAuthProvider } from "./catalog";

/** Como terminou a volta do login, para a tela explicar. Vai no endereço como código, nunca como texto. */
export const RETURN_CODES = ["conectada", "negada", "vencida", "permissao", "aplicativo", "recusada", "falhou"] as const;
export type ReturnCode = (typeof RETURN_CODES)[number];
export const isReturnCode = (v: unknown): v is ReturnCode => typeof v === "string" && (RETURN_CODES as readonly string[]).includes(v);

/** O que deu errado e o que fazer. `permission` completa "Faltou a permissão…". */
export function returnProblem(code: Exclude<ReturnCode, "conectada">, provider: OAuthProvider, permission: string): string {
  const { The, at, of } = PROVIDERS[provider];
  const texts: Record<typeof code, string> = {
    negada: `A permissão não foi dada na página ${of}, então nada foi conectado.`,
    vencida: "O pedido de conexão venceu ou foi feito em outro navegador. Conecte de novo por aqui.",
    permissao: `Faltou a permissão ${permission}. Conecte de novo e deixe a opção marcada na página ${of}.`,
    aplicativo: `${The} não reconheceu o ID ou a chave secreta. Confira os dois em “Aplicativo de login”, abaixo.`,
    recusada: `${The} não concluiu o pedido. Tente de novo; se repetir, confira o cadastro do aplicativo ${at}.`,
    falhou: `${The} não respondeu agora. Tente de novo em alguns minutos.`,
  };
  return texts[code];
}
