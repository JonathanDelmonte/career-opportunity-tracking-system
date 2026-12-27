import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fakeGmail, type FakeGmail, type FakeMessage } from "../gmail-script";

/**
 * Roda um script do Gmail que a pessoa copia da tela (respostas das empresas ou alertas de vagas), com mensagens de
 * mentira. Fica num processo próprio porque o Apps Script espera cada resposta parado, e os outros serviços precisam
 * continuar respondendo.
 */

/** Um pedido que só volta com a resposta, como o UrlFetchApp. */
const FETCH = `const { url, method, headers, payload } = JSON.parse(require("fs").readFileSync(0, "utf8"));
fetch(url, { method, headers: payload === null ? headers : { "content-type": "application/json", ...headers }, body: payload ?? undefined })
  .then(async (r) => process.stdout.write(JSON.stringify({ status: r.status, body: await r.text() })));`;

const { script, messages, run = ["lerRespostas"] } = JSON.parse(readFileSync(0, "utf8")) as {
  script: string;
  messages: (Omit<FakeMessage, "at"> & { minutesAgo: number })[];
  /** As funções chamadas, na ordem. */
  run?: Parameters<FakeGmail["run"]>[0][];
};
const gmail = fakeGmail(script, (request) => JSON.parse(execFileSync(process.execPath, ["-e", FETCH], { input: JSON.stringify(request), encoding: "utf8" })) as { status: number; body: string });
gmail.messages = messages.map(({ minutesAgo, ...m }) => ({ ...m, at: new Date(Date.now() - minutesAgo * 60_000) }));
let error: string | null = null;
try {
  for (const name of run) gmail.run(name);
} catch (err) {
  error = (err as Error).message;
}
console.log(JSON.stringify({ opened: gmail.opened, log: gmail.log, triggers: gmail.triggers, error }));
