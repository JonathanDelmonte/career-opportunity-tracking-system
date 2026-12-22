"use server";

import { revalidatePath } from "next/cache";
import { fail, optInt, optStr, str, success, type FormState } from "@/lib/forms";
import { logger } from "@/lib/logger";
import { requireUser } from "@/modules/auth/dal";
import { audit } from "@/modules/audit/audit";
import { requestMeta } from "@/modules/audit/request-meta";
import { tavilyUsage } from "@/modules/events/connectors/tavily";
import { searchAdzuna } from "@/modules/sources/connectors/adzuna";
import { searchHimalayas } from "@/modules/sources/connectors/himalayas";
import { JOOBLE_DEFAULT_HOST, isValidJoobleHost, searchJooble } from "@/modules/sources/connectors/jooble";
import { KEYED_SOURCES, SourceError, type KeyedSource } from "@/modules/sources/types";
import { cleanSettings, deleteCredential, keyedInfo, loadCredential, markCredential, MAX_DAILY_LIMIT, parseSecret, saveCredential, updateCredentialSettings, type CredentialSettings } from "./credentials";
import { consumeUsage } from "./usage";

function keyedSource(value: string): KeyedSource | null {
  return (KEYED_SOURCES as readonly string[]).includes(value) ? (value as KeyedSource) : null;
}

function readSettings(fd: FormData, source: KeyedSource): CredentialSettings | FormState {
  const limit = optInt(fd, "dailyLimit");
  if (limit !== null && (!Number.isFinite(limit) || limit < 1 || limit > MAX_DAILY_LIMIT[source]))
    return fail(`O limite diário vai de 1 a ${MAX_DAILY_LIMIT[source]}.`, { dailyLimit: [`De 1 a ${MAX_DAILY_LIMIT[source]}`] });
  const host = optStr(fd, "host")?.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "") ?? null;
  if (source === "jooble" && host && !isValidJoobleHost(host))
    return fail("Use o domínio do Jooble em que a chave foi criada, como br.jooble.org.", { host: ["Ex.: br.jooble.org"] });
  return { dailyLimit: limit ?? undefined, host: host ?? undefined };
}

type KeyTest = { ok: true; detail: string } | { ok: false; auth: boolean; message: string };

/** Uma consulta real para confirmar a chave (conta na cota do dia; a da Tavily não gasta crédito). */
async function testKey(userId: string, source: KeyedSource): Promise<KeyTest> {
  const cred = await loadCredential(userId, source);
  if (!cred) return { ok: false, auth: false, message: "Chave não encontrada." };
  if (source !== "tavily" && !(await consumeUsage({ scope: `${source}:${userId}`, limit: cred.dailyLimit, userId })))
    return { ok: false, auth: false, message: "A cota de hoje já acabou; a chave será usada a partir de amanhã." };
  try {
    if (source === "tavily") {
      const { used, limit } = await tavilyUsage((cred.secret as { apiKey: string }).apiKey);
      return { ok: true, detail: `a chave foi aceita. Créditos usados no mês: ${used.toLocaleString("pt-BR")}${limit === null ? "" : ` de ${limit.toLocaleString("pt-BR")}`}.` };
    }
    if (source === "adzuna") {
      const secret = cred.secret as { appId: string; appKey: string };
      await searchAdzuna({ country: "br", keyword: "desenvolvedor", where: null, maxDaysOld: 7 }, secret);
    } else if (source === "jooble") {
      const secret = cred.secret as { apiKey: string };
      await searchJooble({ keyword: "desenvolvedor", location: "" }, { apiKey: secret.apiKey, host: cred.settings.host ?? JOOBLE_DEFAULT_HOST });
    } else {
      const secret = cred.secret as { apiKey: string };
      await searchHimalayas({ keyword: "developer" }, secret.apiKey);
    }
    return { ok: true, detail: "a chave foi testada com uma consulta real." };
  } catch (err) {
    if (err instanceof SourceError) return { ok: false, auth: err.kind === "auth", message: err.message };
    logger.error({ err, source }, "falha ao testar chave de fonte");
    return { ok: false, auth: false, message: `${keyedInfo(source).label}: falha inesperada ao testar a chave.` };
  }
}

export async function saveCredentialAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const source = keyedSource(str(fd, "source"));
  if (!source) return fail("Fonte inválida.");
  const settings = readSettings(fd, source);
  if (settings && "ok" in settings) return settings;

  const raw = source === "adzuna" ? { appId: str(fd, "appId"), appKey: str(fd, "appKey") } : { apiKey: str(fd, "apiKey") };
  let secret;
  try {
    secret = parseSecret(source, raw);
  } catch {
    return fail(
      source === "adzuna" ? "Confira o App ID e a App Key copiados do painel da Adzuna." : source === "tavily" ? "A chave da Tavily começa com “tvly-”. Confira se copiou inteira." : "Confira a chave copiada do site da fonte.",
      source === "adzuna" ? { appId: ["Obrigatório"], appKey: ["Obrigatório"] } : { apiKey: ["Chave inválida"] },
    );
  }

  const previous = await loadCredential(user.id, source).catch(() => null);
  await saveCredential(user.id, source, secret as never, cleanSettings(source, settings as CredentialSettings));
  const test = await testKey(user.id, source);
  if (!test.ok && test.auth) {
    // Chave recusada pela fonte: não fica guardada (volta a anterior, se havia).
    if (previous) await saveCredential(user.id, source, previous.secret as never, previous.settings);
    else await deleteCredential(user.id, source);
    return fail(`${test.message} Nada foi salvo.`);
  }
  await markCredential(user.id, source, test.ok ? "ok" : "error", test.ok ? undefined : test.message);
  await audit({ action: "source.credential.save", userId: user.id, entityType: "sourceCredential", subject: source, metadata: { tested: test.ok }, ...(await requestMeta()) });
  revalidatePath("/configuracoes/integracoes");
  return test.ok
    ? success(`${keyedInfo(source).label} conectada: ${test.detail}`)
    : success(`Chave salva, mas o teste não foi concluído: ${test.message}`);
}

export async function updateCredentialSettingsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const source = keyedSource(str(fd, "source"));
  if (!source) return fail("Fonte inválida.");
  const settings = readSettings(fd, source);
  if (settings && "ok" in settings) return settings;
  try {
    await updateCredentialSettings(user.id, source, settings as CredentialSettings);
  } catch {
    return fail("Cadastre a chave antes de ajustar o limite.");
  }
  await audit({ action: "source.credential.update", userId: user.id, entityType: "sourceCredential", subject: source, ...(await requestMeta()) });
  revalidatePath("/configuracoes/integracoes");
  return success("Limite atualizado.");
}

export async function deleteCredentialAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const source = keyedSource(str(fd, "source"));
  if (!source) return fail("Fonte inválida.");
  const removed = await deleteCredential(user.id, source);
  if (removed) await audit({ action: "source.credential.delete", userId: user.id, entityType: "sourceCredential", subject: source, ...(await requestMeta()) });
  revalidatePath("/configuracoes/integracoes");
  return success(`Chave da ${keyedInfo(source).label} removida.`);
}
