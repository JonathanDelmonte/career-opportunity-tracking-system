import { api, connection, CONNECT_URL, FAROL_URL, forgetConnection, inject, onPage, saveConnection } from "./farol.js";

/**
 * Serviço em segundo plano: guarda qual candidatura está em cada aba, percebe quando ela é enviada e
 * registra no Farol, mesmo com o painel fechado. O estado de cada aba fica só na memória do navegador
 * (chrome.storage.session) e some quando a aba fecha.
 */

/** O código de conexão e o estado das abas nunca ficam ao alcance do script que roda nas páginas. */
void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install") void chrome.tabs.create({ url: CONNECT_URL });
});

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/** O clique no ícone abre o painel e libera a página desta aba (permissão activeTab). */
chrome.action.onClicked.addListener((tab) => {
  void chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  // Vale para este site nesta aba: o clique não autoriza os endereços que a pessoa abrir depois.
  void chrome.storage.session.set({ clicked: { tabId: tab.id, origin: originOf(tab.url), at: Date.now() } });
});

// ───── Estado das abas ─────

const keyOf = (tabId) => `tab:${tabId}`;
const turns = new Map();

/** Altera o estado de uma aba, uma alteração por vez. Devolver `undefined` mantém o que havia. */
function change(tabId, edit) {
  const key = keyOf(tabId);
  const run = (turns.get(key) ?? Promise.resolve()).then(async () => {
    const { [key]: current = null } = await chrome.storage.session.get(key);
    const next = edit(current);
    if (next === null) await chrome.storage.session.remove(key);
    else if (next !== undefined) await chrome.storage.session.set({ [key]: next });
    return next === undefined ? current : next;
  });
  turns.set(
    key,
    run.catch(() => {}),
  );
  return run;
}

async function tabState(tabId) {
  const { [keyOf(tabId)]: current = null } = await chrome.storage.session.get(keyOf(tabId));
  return current;
}

// ───── Imagem da página ─────

const SCREENSHOT_MAX = 880_000;
const WIDTH_MAX = 1400;

async function toBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = "";
  for (let i = 0; i < bytes.length; i += 32_768) text += String.fromCharCode(...bytes.subarray(i, i + 32_768));
  return btoa(text);
}

/** Imagem da aba, se ela estiver à vista e a pessoa tiver liberado. Sem isso, o registro segue sem imagem. */
async function capture(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.active) return null;
    const shot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 85 });
    const image = await createImageBitmap(await (await fetch(shot)).blob());
    const scale = Math.min(1, WIDTH_MAX / image.width);
    const canvas = new OffscreenCanvas(Math.round(image.width * scale), Math.round(image.height * scale));
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.8, 0.6, 0.4]) {
      const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
      if (blob.size <= SCREENSHOT_MAX) return await toBase64(blob);
    }
    return null;
  } catch {
    return null;
  }
}

// ───── Registro do envio ─────

/** Um registro interrompido (o navegador encerrou o serviço) pode ser tentado de novo depois disto. */
const RECORD_STALE_MS = 90_000;
const REQUEST_MAX = 4_200_000;

/** Junta as respostas das etapas anteriores do formulário com as da tela em que ele foi enviado. */
function mergeAnswers(steps, last) {
  const found = new Map();
  for (const a of [...steps, ...last]) found.set(`${a.field.id}|${a.field.label}`, a);
  return [...found.values()].slice(0, 200);
}

/** O que o Farol guarda deste envio. Vai o tempo desde o clique, e não a hora: o relógio daqui pode estar errado. */
const sentBody = ({ application, steps }, pending, evidence) => ({
  application,
  submission: pending.submission ?? null,
  url: pending.snapshot.url,
  evidence,
  ago: Math.max(0, Date.now() - pending.at),
  answers: mergeAnswers(steps ?? [], pending.snapshot.answers),
  resume: pending.snapshot.resume,
  letter: pending.snapshot.letter,
});

/**
 * Site lento: a confirmação ainda vale por este tempo depois do clique, mesmo que a pessoa já tenha dito que
 * não saiu. Sem isso, a candidatura ficaria na fila e poderia ser enviada de novo.
 */
const LATE_MS = 120_000;
const lateTry = (s) => (s?.tried && Date.now() - s.tried.at < LATE_MS ? s.tried : null);

async function record(tabId, evidence, url) {
  let work = null;
  const now = Date.now();
  await change(tabId, (s) => {
    const pending = s?.pending ?? (evidence === "confirmation_page" ? lateTry(s) : null);
    if (!pending || (s.recordingAt && now - s.recordingAt < RECORD_STALE_MS)) return undefined;
    work = { ...s, pending };
    return { ...work, recordingAt: now, error: null };
  });
  if (!work) return { recorded: false };
  // Imagem só da página de confirmação: a do formulário poderia mostrar respostas que o Farol não guarda.
  const clear = evidence === "confirmation_page" || (await onPage(tabId, null, "formGone").catch(() => [])).every((f) => f.value);
  const screenshot = clear ? await capture(tabId) : null;
  const body = { ...sentBody(work, work.pending, evidence), ...(url ? { url } : {}), screenshot };
  if (body.resume?.data && JSON.stringify(body).length > REQUEST_MAX) body.resume = { ...body.resume, data: null };
  try {
    const result = await api("envio", body);
    const done = { at: Date.now(), evidence, answers: body.answers.length, image: Boolean(screenshot), already: result.already, learned: result.learned, warnings: result.warnings ?? [] };
    await change(tabId, (s) => ({ ...s, recordingAt: null, pending: null, tried: null, claim: null, steps: [], refused: null, done }));
    return { recorded: true, done };
  } catch (err) {
    await change(tabId, (s) => ({ ...s, recordingAt: null, error: err.message }));
    throw err;
  }
}

/**
 * O envio desta aba não se completou: ela para de esperar a confirmação, e o Farol recebe de volta o que tinha
 * reservado (`release`: não saiu; `uncertain`: ninguém sabe). `claim` é a reserva de quem pede: vale mesmo que
 * a aba já tenha sido fechada.
 */
async function giveBack(tabId, outcome, message, { refused = null, claim = null } = {}) {
  let held = claim;
  await change(tabId, (s) => {
    if (s?.done) held = null;
    if (s?.done || (!s?.pending && !s?.claim)) return undefined;
    held = { application: s.application, submission: s.pending?.submission ?? s.claim?.submission ?? null };
    return { ...s, claim: null, pending: null, tried: s.pending?.unsure ? null : s.pending, refused };
  });
  if (held?.submission) await api("erro", { ...held, outcome, message });
}

/**
 * Página nova numa aba acompanhada: volta a observar (o site pode ter devolvido o formulário para corrigir) e,
 * depois de um clique em Enviar, procura a confirmação. Com o envio registrado, não há mais o que observar.
 */
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status !== "complete") return;
  void (async () => {
    const state = await tabState(tabId);
    if (!state || state.done) return;
    await inject(tabId);
    void onPage(tabId, null, "follow").catch(() => {});
    if ((state.pending && !state.pending.unsure) || lateTry(state)) await onPage(tabId, null, "watchConfirmation", true);
  })().catch(() => {});
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void (async () => {
    const state = await tabState(tabId);
    if (!state) return;
    // Fechou a aba logo depois de clicar em Enviar: o painel pergunta se a candidatura saiu.
    if (state.pending && !state.pending.unsure) {
      const { asks = [] } = await chrome.storage.session.get("asks");
      await chrome.storage.session.set({ asks: [...asks.filter((a) => a.application !== state.application), { ...state, closedAt: Date.now() }].slice(-10) });
    }
    await change(tabId, () => null);
  })().catch(() => {});
});

// ───── Mensagens ─────

const fromPage = {
  /**
   * Clique em Enviar visto na página: guarda o que estava no formulário até a confirmação. Depois do registro,
   * um clique parecido é de outra coisa (receber novidades, falar com a empresa).
   */
  "page:submit": async ({ snapshot }, tabId) => {
    await change(tabId, (s) => (s && !s.done ? { ...s, pending: { at: Date.now(), snapshot, submission: s.claim?.submission ?? null }, tried: null, refused: null, done: null, error: null } : undefined));
  },
  "page:step": async ({ snapshot }, tabId) => {
    await change(tabId, (s) => (s ? { ...s, steps: mergeAnswers(s.steps ?? [], snapshot.answers) } : undefined));
  },
  "page:refused": async ({ fields }, tabId) => {
    await giveBack(tabId, "release", "O site pediu correções antes de enviar.", { refused: { at: Date.now(), fields } });
  },
  "page:confirmed": async ({ url }, tabId) => {
    await record(tabId, "confirmation_page", url);
  },
};

/** Conexão pela página do Farol: só o endereço do próprio Farol pode entregar o código. */
const fromFarol = {
  "farol:status": async () => {
    const current = await connection();
    return { connected: Boolean(current), profile: current?.profile ?? null };
  },
  "farol:connect": async ({ token }) => {
    const { profile } = await connect(String(token ?? "").trim());
    return { connected: true, profile };
  },
};

async function connect(token) {
  const context = await api("contexto", { version: chrome.runtime.getManifest().version }, token);
  await saveConnection(token, context.profile);
  return context;
}

const fromPanel = {
  "panel:connect": async ({ token }) => connect(token),
  "panel:disconnect": async () => {
    await api("desconectar").catch(() => {});
    await forgetConnection();
  },
  /**
   * Associa a aba a uma candidatura aberta e passa a observar o envio. `unconfirmed` é o envio que o Farol não
   * sabe se saiu: a aba pergunta à pessoa. Nulo quando não há mais dúvida; ausente quando não foi conferido.
   * `asOf` é a hora da consulta ao Farol: aberta depois de um envio registrado aqui, a candidatura voltou para
   * a preparação, e a aba recomeça do zero.
   */
  "panel:follow": async ({ tabId, application, title, company, unconfirmed, asOf }) => {
    const { url } = await chrome.tabs.get(tabId);
    await change(tabId, (s) => {
      const known = s?.application === application && !(s.done && s.done.at < asOf);
      const next = known ? s : { application, title, company, steps: [], pending: null, tried: null, done: null, refused: null, claim: null, error: null };
      if (unconfirmed && !next.pending && !next.done)
        return { ...next, pending: { at: Date.now() - unconfirmed.ago, snapshot: { url, answers: [] }, submission: unconfirmed.submission, unsure: true } };
      if (unconfirmed === null && next.pending?.unsure) return { ...next, pending: null };
      return known ? undefined : next;
    });
    await inject(tabId);
    void onPage(tabId, null, "follow").catch(() => {});
  },
  "panel:forget": async ({ tabId }) => {
    await change(tabId, () => null);
  },
  /** Pede ao Farol a autorização para clicar em Enviar. Com ela, o próximo envio desta aba fecha o reservado. */
  "panel:permit": async ({ tabId, application }) => {
    const permit = await api("permissao", { application });
    if (permit.ok) await change(tabId, (s) => (s ? { ...s, claim: { submission: permit.submission, at: Date.now() } } : undefined));
    return { permit };
  },
  /** O envio autorizado parou antes do clique (`release`) ou ninguém sabe se ele aconteceu (`uncertain`). */
  "panel:giveBack": async ({ tabId, outcome, message, application, submission }) => {
    await giveBack(tabId, outcome, message, { claim: { application, submission } });
  },
  /** A pessoa disse que enviou (ou que não). */
  "panel:sent": async ({ tabId, sent }) => {
    if (!sent) {
      await giveBack(tabId, "release", "Você disse que a candidatura não saiu.");
      return { recorded: false };
    }
    const state = await tabState(tabId);
    if (state && !state.pending) {
      const frames = await onPage(tabId, null, "snapshot").catch(() => []);
      const snapshot = frames.map((f) => f.value).sort((a, b) => b.answers.length - a.answers.length)[0] ?? { url: (await chrome.tabs.get(tabId)).url, answers: [] };
      await change(tabId, (s) => ({ ...s, pending: { at: Date.now(), snapshot, submission: null } }));
    }
    return record(tabId, "person", null);
  },
  "panel:answerAsk": async ({ application, sent }) => {
    const { asks = [] } = await chrome.storage.session.get("asks");
    const found = asks.find((a) => a.application === application);
    if (found && sent) await api("envio", sentBody(found, found.pending, "person"));
    else if (found?.pending.submission) await api("erro", { application, submission: found.pending.submission, outcome: "release", message: "Você disse que a candidatura não saiu." });
    await chrome.storage.session.set({ asks: asks.filter((a) => a.application !== application) });
  },
};

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const type = String(message?.type ?? "");
  const url = sender.url ?? "";
  const group = url.startsWith(chrome.runtime.getURL("")) ? fromPanel : url.startsWith(`${FAROL_URL}/`) && Object.hasOwn(fromFarol, type) ? fromFarol : sender.tab ? fromPage : {};
  if (sender.id !== chrome.runtime.id || !Object.hasOwn(group, type)) return false;
  group[type](message, sender.tab?.id).then(
    (value) => reply({ ok: true, ...value }),
    (err) => reply({ ok: false, error: err.message, code: err.code }),
  );
  return true;
});
