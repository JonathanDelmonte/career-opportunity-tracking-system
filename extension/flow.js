import { api, inject, onPage } from "./farol.js";

/** Passos de uma candidatura na página: achar o formulário, ler, buscar as respostas e escrever. */

/** Quadro da aba com o formulário (o site da empresa pode embutir o de outro sistema de vagas). */
export async function findForm(tabId) {
  await inject(tabId);
  const looks = await onPage(tabId, null, "look");
  const [best] = looks.filter((l) => l.value.found).sort((a, b) => b.value.score - a.value.score);
  return { frameId: best?.frameId ?? null, form: best?.value ?? null, top: looks.find((l) => l.frameId === 0)?.value ?? looks[0]?.value ?? null };
}

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** Espera a aba carregar e o formulário aparecer. Nulo se não aparecer a tempo ou se for interrompido. */
export async function waitForm(tabId, { ms = 20_000, stopped = () => false } = {}) {
  const end = Date.now() + ms;
  let last = null;
  while (Date.now() < end && !stopped()) {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === "complete") {
      last = await findForm(tabId).catch(() => last);
      if (last && last.frameId !== null) return last;
    }
    await pause(700);
  }
  return last;
}

/** Marca de cada campo na página. Opcional em branco não recebe marca: não falta nada nele. */
function markFor(view, required) {
  if (view.status === "READY") return "ok";
  if (view.status === "REVIEW") return "review";
  return required ? "person" : null;
}

async function loadFiles(application, views, notes) {
  const files = new Map();
  for (const kind of new Set(views.map((v) => v.file).filter(Boolean))) {
    try {
      files.set(kind, await api("arquivo", { application, kind }));
    } catch (err) {
      notes.push({ text: err.message });
    }
  }
  return files;
}

const itemFor = (view, required, files) => ({
  id: view.id,
  status: view.status,
  kind: view.kind,
  type: view.type,
  values: view.values,
  hints: view.hints,
  mark: markFor(view, required),
  file: view.file ? (files.get(view.file) ?? null) : null,
});

/**
 * Preenche o formulário da aba: primeiro o que o perfil e o banco de respostas já sabem; depois, se a IA
 * estiver autorizada, os rascunhos das perguntas novas, para a pessoa conferir. Não envia.
 */
export async function fillForm({ tabId, application, step }) {
  step("Lendo o formulário…");
  const place = await findForm(tabId);
  if (place.frameId === null) return { found: false, top: place.top };
  const { frameId } = place;
  const scan = await onPage(tabId, frameId, "scan");
  if (!scan) return { found: false, top: place.top };
  const known = new Map(scan.fields.map((f) => [f.id, f]));
  const required = (id) => known.get(id)?.required ?? false;

  step("Buscando as respostas no Farol…");
  const ask = () => api("formulario", { application, url: scan.url, fields: scan.fields });
  let plan = await ask();
  const notes = [];
  const files = await loadFiles(application, plan.fields, notes);

  const write = async () => {
    const total = plan.fields.filter((v) => v.values.length || v.file).length;
    step(`Preenchendo ${total} ${total === 1 ? "campo" : "campos"}…`);
    return onPage(tabId, frameId, "fill", plan.fields.map((v) => itemFor(v, required(v.id), files)));
  };
  let page = await write();

  if (plan.pendingAi && plan.ai) {
    step(plan.pendingAi === 1 ? "A IA está escrevendo o rascunho de uma pergunta…" : `A IA está escrevendo o rascunho de ${plan.pendingAi} perguntas…`);
    try {
      const drafts = await api("ia", { application });
      if (drafts.done) {
        plan = await ask();
        page = await write();
      } else notes.push({ text: drafts.message });
    } catch (err) {
      notes.push({ text: `As perguntas novas ficaram sem rascunho. ${err.message}` });
    }
  } else if (plan.pendingAi && plan.aiMessage) notes.push({ text: `As perguntas novas ficaram sem rascunho da IA. ${plan.aiMessage}`, link: "/configuracoes/provedores-ia", label: "Abrir a IA no Farol" });

  const results = new Map(page.results.map((r) => [r.id, r]));
  const fields = plan.fields.map((v) => ({ ...v, label: known.get(v.id)?.label || "Campo sem rótulo", options: known.get(v.id)?.options ?? [], required: required(v.id), state: results.get(v.id)?.state ?? "missing", problem: results.get(v.id)?.note ?? null }));
  return { found: true, frameId, url: scan.url, fields, notes, status: page };
}

/** Escreve na página a resposta que a pessoa deu no painel. */
export async function fillOne({ tabId, frameId, field, values }) {
  const page = await onPage(tabId, frameId, "fill", [{ id: field.id, status: "READY", kind: field.kind, type: field.type, values, hints: null, mark: "ok", file: null }]);
  return { result: page.results[0], status: page };
}

/** O que impede a extensão de clicar em Enviar pela pessoa. Nulo quando nada impede. */
export function blocker({ fields, status }) {
  if (status.captcha) return "Este formulário tem CAPTCHA: a verificação e o botão Enviar são seus.";
  if (status.login) return "O site pede login ou senha: essa parte é sua.";
  if (status.test) return "Esta etapa parece um teste: ele é seu.";
  if (status.live === 0) return "A página mudou de etapa.";
  if (status.missing.length) return "Falta responder o que está em “Falta você”.";
  if (fields.some((f) => f.status === "REVIEW" && f.state === "filled")) return "Há respostas para você conferir antes do envio.";
  if (fields.some((f) => f.problem)) return "Confira os campos marcados em amarelo.";
  if (status.submit.next) return "O formulário tem mais etapas: avance, e o Farol preenche a próxima.";
  if (!status.submit.found || status.submit.many || status.submit.disabled) return "Não reconheci com certeza o botão Enviar desta página.";
  return null;
}
