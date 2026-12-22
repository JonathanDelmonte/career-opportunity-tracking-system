import { api, ask, connection, CONNECT_URL, FAROL_URL, inject, onPage } from "./farol.js";
import { blocker, fillForm, fillOne, findForm, waitForm } from "./flow.js";

/** Painel lateral: mostra a candidatura da aba aberta, preenche o formulário e conduz a fila. */

// ───── Interface ─────

const $ = (id) => document.getElementById(id);

/** Cria elementos sem HTML em texto: o que vem das páginas nunca é interpretado. */
function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith("on")) el.addEventListener(name.slice(2), value);
    else if (name === "value" || name === "checked" || name === "disabled" || name === "selected" || name === "open" || name === "hidden") el[name] = value;
    else el.setAttribute(name === "className" ? "class" : name, value === true ? "" : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

const button = (label, onclick, kind = "", props = {}) => h("button", { type: "button", className: `btn ${kind}`, onclick, ...props }, label);
const note = (tone, ...children) => h("div", { className: `note ${tone}` }, children);
const busy = (text) => h("p", { className: "busy", role: "status" }, text);
const farolLink = (path, label) => h("a", { href: `${FAROL_URL}${path}`, target: "_blank", rel: "noopener" }, label);

const clock = (date) => new Date(date).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
function when(date) {
  const d = new Date(date);
  const day = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  return new Date().toDateString() === d.toDateString() ? `às ${clock(d)}` : `em ${day} às ${clock(d)}`;
}
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

// ───── Estado ─────

/** Nos testes, o painel abre numa aba comum e recebe a aba que deve acompanhar. */
const fixedTab = Number(new URLSearchParams(location.search).get("tabId")) || null;

const ui = {
  connected: null,
  context: null,
  error: null,
  view: "page",
  tab: null,
  pages: new Map(),
  session: {},
  /** O que a pessoa está digitando sobrevive a cada redesenho do painel. */
  drafts: new Map(),
  code: "",
  queue: { running: false, stop: false, skip: false, application: null, tabId: null, index: 0, total: 0, text: "", done: new Map(), countdown: null },
};

const pageOf = (tabId) => {
  if (!ui.pages.has(tabId)) ui.pages.set(tabId, { url: null, allowed: null, loading: false, busy: null, error: null, info: null, form: null, texts: null });
  return ui.pages.get(tabId);
};
const tabState = (tabId) => ui.session[`tab:${tabId}`] ?? null;

/** Depois do envio, a aba deixa de acompanhar a candidatura: só a página da confirmação ainda conta. */
const AFTER_SENT_MS = 120_000;
function following(tabId) {
  const s = tabState(tabId);
  return Boolean(s) && (!s.done || Date.now() - s.done.at < AFTER_SENT_MS);
}

function fail(page, err) {
  if (err.code === "disconnected") {
    ui.connected = false;
    ui.context = null;
  }
  page.error = { message: err.message, code: err.code };
}

// ───── Aba aberta ─────

const KNOWN = chrome.runtime.getManifest().host_permissions;

function matches(pattern, url) {
  const m = /^(https?|\*):\/\/([^/]+)\/\*$/.exec(pattern);
  if (!m) return false;
  const u = new URL(url);
  const [, scheme, host] = m;
  if (scheme !== "*" && `${scheme}:` !== u.protocol) return false;
  return host.startsWith("*.") ? u.host === host.slice(2) || u.host.endsWith(host.slice(1)) : u.host === host;
}

/**
 * Só consulta o Farol sobre páginas de vagas conhecidas, liberadas pela pessoa ou em que ela clicou no
 * ícone. Os outros endereços que ela visita não saem do navegador.
 */
async function mayLook(tabId, url) {
  const { origin } = new URL(url);
  const { clicked } = ui.session;
  if (following(tabId) || pageOf(tabId).allowed === origin || (clicked?.tabId === tabId && clicked.origin === origin)) return true;
  const { origins = [] } = await chrome.permissions.getAll();
  return [...KNOWN, ...origins].some((p) => matches(p, url));
}

const samePage = (a, b) => a && b && a.split("#")[0] === b.split("#")[0];
const isFarol = (url) => url?.startsWith(`${FAROL_URL}/`) || url === FAROL_URL;
const isWeb = (url) => /^https?:/.test(url ?? "");

async function currentTab() {
  if (fixedTab) return chrome.tabs.get(fixedTab).catch(() => null);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab ?? null;
}

async function refreshTab() {
  ui.tab = await currentTab();
  const { tab } = ui;
  if (tab && isWeb(tab.url) && !isFarol(tab.url)) {
    const page = pageOf(tab.id);
    if (!samePage(page.url, tab.url)) {
      const same = following(tab.id);
      if (!same && tabState(tab.id)) await ask({ type: "panel:forget", tabId: tab.id }).catch(() => {});
      Object.assign(page, { url: tab.url, error: null, info: same ? page.info : null, form: null, texts: null, guess: null, input: null, steps: 0 });
      if (ui.connected && (await mayLook(tab.id, tab.url))) await lookup(tab.id);
    } else if (ui.connected && tabState(tab.id)?.pending?.unsure) await lookup(tab.id); // A pessoa pode ter respondido no Farol.
  }
  render();
}

/** Pergunta ao Farol o que ele sabe desta página. */
async function lookup(tabId) {
  const page = pageOf(tabId);
  const { url } = page;
  const asOf = Date.now();
  page.loading = true;
  render();
  try {
    const info = await api("pagina", { url, application: following(tabId) ? tabState(tabId).application : null });
    if (page.url !== url) return;
    page.info = info;
    page.error = null;
    if (info.application?.open && info.site.mode === "fill") await follow(tabId, info.application, asOf);
  } catch (err) {
    fail(page, err);
  } finally {
    page.loading = false;
    render();
  }
}

const follow = (tabId, app, asOf = 0) => ask({ type: "panel:follow", tabId, application: app.id, title: app.title, company: app.company, unconfirmed: app.unconfirmed, asOf }).catch(() => {});

async function loadContext() {
  try {
    ui.context = await api("contexto");
    ui.error = null;
  } catch (err) {
    ui.error = { message: err.message, code: err.code };
    if (err.code === "disconnected") ui.connected = false;
  }
}

/** Executa uma ação da página aberta mostrando o que está acontecendo. */
async function act(page, text, work) {
  if (page.busy) return;
  page.busy = text;
  page.error = null;
  render();
  try {
    await work((step) => {
      page.busy = step;
      render();
    });
  } catch (err) {
    fail(page, err);
  } finally {
    page.busy = null;
    render();
  }
}

// ───── Ações na página ─────

async function fillTab(tabId, step) {
  const page = pageOf(tabId);
  const { application: app, documents } = page.info;
  await follow(tabId, app);
  page.form = null;
  // Um currículo só: não há o que escolher.
  if (!app.resumeId && documents?.resumes.length === 1) page.info = { ...page.info, ...(await api("documentos", { application: app.id, resume: documents.resumes[0].id, letter: app.letterId })) };
  const form = await fillForm({ tabId, application: app.id, step });
  page.form = form;
  return form;
}

async function startApplication(tabId, input) {
  const page = pageOf(tabId);
  await act(page, "Criando a candidatura…", async () => {
    const detail = await api("candidatura", { url: page.url, ...input });
    page.info = { ...page.info, ...detail, suggestion: null };
    await follow(tabId, detail.application);
    void loadContext().then(render);
  });
}

async function chooseDocuments(page, change) {
  const app = page.info.application;
  await act(page, "Guardando…", async () => {
    const detail = await api("documentos", { application: app.id, resume: app.resumeId, letter: app.letterId, ...change });
    page.info = { ...page.info, ...detail };
    page.form = null;
  });
}

/** Resposta dada no painel: guarda no Farol e escreve no campo. */
async function answer(tabId, field, values, remember) {
  const page = pageOf(tabId);
  await act(page, "Guardando a resposta…", async () => {
    const saved = await api("resposta", { application: page.info.application.id, key: field.key, values, remember });
    const { result, status } = await fillOne({ tabId, frameId: page.form.frameId, field, values: saved.values });
    Object.assign(field, { status: "READY", values: saved.values, state: result.state, problem: result.note ?? null, note: saved.remembered ? "Guardada no banco de respostas." : null });
    page.form.status = status;
    ui.drafts.delete(field.id);
  });
}

async function confirmSent(tabId, sent) {
  const page = pageOf(tabId);
  await act(page, sent ? "Registrando o envio…" : "Só um instante…", async () => {
    await ask({ type: "panel:sent", tabId, sent });
    await lookup(tabId);
    void loadContext().then(render);
  });
}

// ───── Telas ─────

function connectView() {
  return [
    h("div", { className: "stack tight" }, h("h1", { className: "title" }, "Conecte ao Farol"), h("p", { className: "sub" }, "A extensão usa o perfil, os currículos e as respostas que já estão no Farol.")),
    h(
      "ol",
      { className: "steps" },
      h("li", null, "Abra a página da extensão no Farol e entre com a sua conta."),
      h("li", null, "Clique em Conectar este navegador."),
    ),
    button("Abrir o Farol", () => chrome.tabs.create({ url: CONNECT_URL }), "primary wide"),
    ui.error && note("bad", ui.error.message),
    h(
      "details",
      null,
      h("summary", null, "Tenho um código de conexão"),
      h(
        "form",
        {
          className: "editor",
          onsubmit: async (event) => {
            event.preventDefault();
            ui.error = null;
            try {
              // O código guardado avisa todas as telas da extensão, e o painel recomeça conectado.
              await ask({ type: "panel:connect", token: ui.code.trim() });
              ui.code = "";
            } catch (err) {
              ui.error = { message: err.message, code: err.code };
            }
            render();
          },
        },
        h("label", { className: "field" }, h("span", null, "Código mostrado no Farol"), h("input", { type: "text", name: "codigo", autocomplete: "off", spellcheck: "false", placeholder: "farol_ext_…", value: ui.code, oninput: (e) => (ui.code = e.target.value) })),
        h("button", { type: "submit", className: "btn" }, "Conectar"),
      ),
    ),
  ];
}

function errorNote(error) {
  const links = {
    policy: ["/privacidade", "Ler e aceitar no Farol"],
    guardian: ["/perfis", "Abrir os perfis"],
    update: ["/configuracoes/integracoes/extensao", "Baixar a versão nova"],
    ai: ["/configuracoes/provedores-ia", "Ver os provedores de IA"],
  };
  const link = links[error.code];
  return note("bad", h("p", null, error.message), link && farolLink(link[0], link[1]));
}

const documentSelect = (label, name, options, current, empty, onchange) =>
  h(
    "label",
    { className: "field" },
    h("span", null, label),
    h("select", { name, onchange: (e) => onchange(e.target.value || null) }, h("option", { value: "" }, empty), options.map((o) => h("option", { value: o.id, selected: o.id === current }, o.title))),
  );

function applicationCard(tabId, page) {
  const { application: app, documents } = page.info;
  return h(
    "div",
    { className: "stack" },
    h("div", { className: "stack tight" }, h("h1", { className: "title" }, app.title), h("p", { className: "sub small" }, [app.company, app.stage].filter(Boolean).join(" · "))),
    app.open &&
      documents &&
      h(
        "div",
        { className: "stack" },
        documentSelect("Currículo", "curriculo", documents.resumes, app.resumeId, "Escolha um currículo", (id) => chooseDocuments(page, { resume: id })),
        documents.letters.length > 0 && documentSelect("Carta", "carta", documents.letters, app.letterId, "Sem carta", (id) => chooseDocuments(page, { letter: id })),
      ),
    h("p", { className: "small" }, farolLink(`/candidaturas/${app.id}`, "Abrir no Farol")),
  );
}

/** Situação do envio desta aba, do clique até o registro. */
function sendingNote(tabId) {
  const s = tabState(tabId);
  if (!s) return null;
  if (s.done) {
    const kept = ["a data", "os documentos", s.done.answers > 0 && "as respostas", s.done.image && "a imagem da confirmação"].filter(Boolean);
    return note(
      "ok",
      h("strong", null, s.done.already ? "Este envio já estava registrado." : `Envio registrado ${when(s.done.at)}.`),
      !s.done.already && h("p", { className: "small sub" }, `O Farol guardou ${kept.slice(0, -1).join(", ")}${kept.length > 1 ? " e " : ""}${kept.at(-1)}.`),
      s.done.learned > 0 && h("p", { className: "small sub" }, s.done.learned === 1 ? "Uma resposta nova foi para o banco de respostas." : `${s.done.learned} respostas novas foram para o banco de respostas.`),
      s.done.warnings.map((w) => h("p", { className: "small" }, w)),
    );
  }
  if (s.error)
    return note("bad", h("strong", null, "A candidatura saiu, mas o Farol ainda não registrou."), h("p", { className: "small" }, s.error), button("Tentar de novo", () => confirmSent(tabId, true), "sm"));
  if (s.refused)
    return note("warn", h("strong", null, "O site pediu para corrigir antes de enviar:"), h("ul", { className: "small sub" }, s.refused.fields.map((f) => h("li", null, f || "um campo sem rótulo"))));
  if (s.pending) {
    const { unsure, at } = s.pending;
    if (s.recordingAt || (!unsure && Date.now() - at < 8000)) return busy("Esperando a confirmação do site…");
    return note(
      unsure ? "warn" : "info",
      h("strong", null, unsure ? "A candidatura saiu?" : "Você enviou a candidatura?"),
      h("p", { className: "small sub" }, unsure ? "O último envio ficou sem confirmação. Confira no site ou no seu e-mail antes de enviar de novo." : "O Farol viu o clique em Enviar, mas não reconheceu a confirmação do site."),
      h("div", { className: "row" }, button(unsure ? "Sim, saiu" : "Sim, enviei", () => confirmSent(tabId, true), "primary sm"), button(unsure ? "Não saiu" : "Ainda não", () => confirmSent(tabId, false), "sm")),
    );
  }
  return null;
}

const ORIGIN = { PROFILE: "do perfil", BANK: "do banco de respostas", AI: "rascunho da IA", PERSON: "sua resposta" };

function editor(tabId, field) {
  const draft = ui.drafts.get(field.id) ?? { values: field.values, remember: true };
  ui.drafts.set(field.id, draft);
  const many = field.type === "MULTI_SELECT";
  const input = field.options.length
    ? many
      ? h(
          "div",
          { className: "options" },
          field.options.map((o) =>
            h(
              "label",
              { className: "check" },
              h("input", { type: "checkbox", checked: draft.values.includes(o), onchange: (e) => (draft.values = e.target.checked ? [...draft.values, o] : draft.values.filter((v) => v !== o)) }),
              o,
            ),
          ),
        )
      : h("select", { "aria-label": field.label, onchange: (e) => (draft.values = e.target.value ? [e.target.value] : []) }, h("option", { value: "" }, "Escolha"), field.options.map((o) => h("option", { value: o, selected: draft.values[0] === o }, o)))
    : field.type === "LONG_TEXT"
      ? h("textarea", { "aria-label": field.label, value: draft.values[0] ?? "", oninput: (e) => (draft.values = [e.target.value]) })
      : h("input", { type: "text", "aria-label": field.label, value: draft.values[0] ?? "", oninput: (e) => (draft.values = [e.target.value]) });
  return h(
    "form",
    {
      className: "editor",
      onsubmit: (event) => {
        event.preventDefault();
        const values = draft.values.map((v) => v.trim()).filter(Boolean);
        if (values.length) void answer(tabId, field, values, draft.remember);
      },
    },
    input,
    h("label", { className: "check" }, h("input", { type: "checkbox", checked: draft.remember, onchange: (e) => (draft.remember = e.target.checked) }), "Guardar para as próximas candidaturas"),
    h("div", { className: "row" }, h("button", { type: "submit", className: "btn sm" }, "Usar esta resposta")),
  );
}

const EDITABLE = new Set(["TEXT", "LONG_TEXT", "NUMBER", "SELECT", "MULTI_SELECT", "YES_NO"]);
const CONTACT = new Set(["fullName", "firstName", "lastName", "email", "phone", "phoneCountry", "city", "state", "country", "location", "address", "postalCode", "document", "birthDate", "age"]);

function fieldItem(tabId, { form }, field, { edit = false } = {}) {
  const canEdit = edit && field.status === "PERSON" && EDITABLE.has(field.type) && !CONTACT.has(field.kind) && field.key;
  const hint = field.problem ?? (field.state === "failed" ? "Não consegui preencher este campo: complete na página." : field.note);
  return h(
    "li",
    null,
    h("button", { type: "button", className: "question", title: "Mostrar na página", onclick: () => void onPage(tabId, form.frameId, "show", field.id).catch(() => {}) }, field.label),
    field.values.length > 0 && h("p", { className: "value small clamp" }, field.values.join("; ")),
    (hint || field.origin) && h("p", { className: "small subtle" }, [hint, !hint && field.origin ? `Resposta ${ORIGIN[field.origin]}.` : null].filter(Boolean).join(" ")),
    canEdit && editor(tabId, field),
  );
}

function group(tabId, page, title, tone, fields, { open = false, edit = false } = {}) {
  if (!fields.length) return null;
  const id = `g-${tone}-${title}`;
  const stored = page.open?.[id];
  return h(
    "details",
    { open: stored ?? open, ontoggle: (e) => ((page.open ??= {})[id] = e.target.open) },
    h("summary", null, h("span", { className: `dot ${tone}` }), title, h("span", { className: "count" }, String(fields.length))),
    h("ul", { className: "list" }, fields.map((f) => fieldItem(tabId, page, f, { edit }))),
  );
}

function formView(tabId, page) {
  const { form } = page;
  if (!form) return null;
  if (!form.found) {
    const text = form.top?.login
      ? "O site pede login. Entre com a sua conta e, quando o formulário abrir, clique em Preencher de novo."
      : form.top?.apply
        ? "Clique no botão de candidatura do site. Quando o formulário abrir, clique em Preencher de novo."
        : "Não encontrei um formulário de candidatura nesta página. Abra o formulário e clique em Preencher de novo.";
    return note("info", h("p", null, text));
  }
  if (form.status.live === 0) return note("info", h("p", null, "A página mudou de etapa. Clique em Preencher de novo para continuar."));
  // O que a pessoa completa na página sai de "Falta você" sozinho.
  const answered = new Set(form.status.answered);
  const you = form.fields.filter((f) => !answered.has(f.id) && (f.required || f.state === "failed"));
  const filled = form.fields.filter((f) => answered.has(f.id));
  const review = filled.filter((f) => f.state === "filled" && (f.status === "REVIEW" || f.problem));
  const done = filled.filter((f) => !review.includes(f));
  const blank = form.fields.filter((f) => !answered.has(f.id) && !you.includes(f));
  const sensitive = blank.filter((f) => f.status === "SENSITIVE");
  const stop = blocker(form);
  return [
    form.notes.map((n) => note(n.link ? "info" : "warn", h("p", { className: "small" }, n.text), n.link && h("p", { className: "small" }, farolLink(n.link, n.label)))),
    group(tabId, page, "Falta você", "bad", you, { open: true, edit: true }),
    group(tabId, page, "Confira", "warn", review, { open: true }),
    group(tabId, page, "Preenchidos", "ok", done),
    group(tabId, page, "Opcionais em branco", "", blank.filter((f) => !sensitive.includes(f)), { edit: true }),
    group(tabId, page, "Dados sensíveis, não preenchidos", "", sensitive),
    !tabState(tabId)?.pending && !tabState(tabId)?.done && h("p", { className: "sub small" }, stop ?? "Tudo preenchido. Confira na página e clique em Enviar.", " Quando você enviar, o Farol registra sozinho."),
  ];
}

function textsView(tabId, page, { open }) {
  const load = async () => {
    if (page.texts || page.textsLoading) return;
    page.textsLoading = true;
    try {
      page.texts = (await api("textos", { application: page.info?.application?.id ?? null })).groups;
    } catch (err) {
      fail(page, err);
    }
    page.textsLoading = false;
    render();
  };
  if (open) void load();
  return h(
    "details",
    { open: open || page.textsOpen, ontoggle: (e) => ((page.textsOpen = e.target.open), e.target.open && void load()) },
    h("summary", null, "Textos para copiar"),
    page.texts
      ? page.texts.map((g) =>
          h(
            "section",
            { className: "stack tight" },
            h("h2", { className: "small sub" }, g.title),
            h(
              "ul",
              { className: "list" },
              g.items.map((i) =>
                h(
                  "li",
                  { className: "copy" },
                  h("span", null, i.label),
                  button("Copiar", async (e) => {
                    const b = e.currentTarget;
                    await navigator.clipboard.writeText(i.value);
                    b.textContent = "Copiado";
                    setTimeout(() => (b.textContent = "Copiar"), 1500);
                  }, "sm"),
                  h("p", { className: "value small clamp" }, i.value),
                ),
              ),
            ),
          ),
        )
      : busy("Buscando os textos…"),
  );
}

function newApplicationView(tabId, page) {
  const { suggestion, site } = page.info;
  const guess = page.guess ?? {};
  // Enquanto a pessoa não mexe, vale o palpite lido da página.
  const input = (page.input ??= { title: null, company: null });
  const typed = (key) => input[key] ?? guess[key] ?? "";
  return [
    suggestion &&
      h(
        "div",
        { className: "stack" },
        h("div", { className: "stack tight" }, h("h1", { className: "title" }, suggestion.title), h("p", { className: "sub small" }, [suggestion.company, suggestion.score !== null && `compatibilidade ${suggestion.score}`].filter(Boolean).join(" · "))),
        button("Começar a candidatura", () => startApplication(tabId, { matchId: suggestion.matchId }), "primary wide"),
      ),
    !suggestion &&
      h(
        "form",
        {
          className: "stack",
          onsubmit: (event) => {
            event.preventDefault();
            void startApplication(tabId, { title: typed("title").trim() || null, company: typed("company").trim() || null });
          },
        },
        h("div", { className: "stack tight" }, h("h1", { className: "title" }, "Vaga nova para o Farol"), h("p", { className: "sub small" }, `O Farol ainda não tem uma candidatura para esta página (${site.label}).`)),
        h("label", { className: "field" }, h("span", null, "Cargo"), h("input", { type: "text", name: "cargo", maxlength: "200", value: typed("title"), oninput: (e) => (input.title = e.target.value) })),
        h("label", { className: "field" }, h("span", null, "Empresa"), h("input", { type: "text", name: "empresa", maxlength: "160", value: typed("company"), oninput: (e) => (input.company = e.target.value) })),
        h("button", { type: "submit", className: "btn primary wide" }, "Registrar e começar"),
      ),
    ui.context?.open.length > 0 &&
      h(
        "details",
        null,
        h("summary", null, "É de uma candidatura que já comecei"),
        h(
          "ul",
          { className: "list" },
          ui.context.open.map((o) => h("li", null, h("button", { type: "button", className: "question", onclick: () => void attachTo(tabId, o) }, [o.title, o.company].filter(Boolean).join(" · ")))),
        ),
      ),
  ];
}

/** O formulário abriu em outro endereço (ex.: a vaga veio de um agregador): liga esta aba à candidatura escolhida. */
async function attachTo(tabId, open) {
  const page = pageOf(tabId);
  await act(page, "Abrindo a candidatura…", async () => {
    await follow(tabId, open);
    ui.session = await chrome.storage.session.get(null);
    await lookup(tabId);
  });
}

function pageView() {
  const { tab } = ui;
  if (!tab || (tab.url && !isWeb(tab.url)))
    return [h("p", { className: "title" }, "Abra a página de uma vaga"), h("p", { className: "sub" }, "O Farol mostra aqui a candidatura da página aberta e preenche o formulário dela.")];
  if (!tab.url)
    return [
      h("p", { className: "title" }, "O Farol não vê esta página"),
      h("p", { className: "sub" }, "Ele só enxerga os sites de vagas que conhece e as páginas em que você clica no ícone dele. Para usar nesta, clique no ícone do Farol na barra do navegador."),
    ];
  if (isFarol(tab.url)) return [h("p", { className: "title" }, "Você está no Farol"), h("p", { className: "sub" }, "Abra uma vaga para preencher a candidatura, ou siga a fila das que você aprovou.")];

  const page = pageOf(tab.id);
  if (page.loading && !page.info) return [busy("Procurando esta vaga no Farol…")];
  if (!page.info)
    return [
      page.error && errorNote(page.error),
      h("p", { className: "title" }, "Usar o Farol nesta página?"),
      h("p", { className: "sub" }, "O endereço dela será enviado ao Farol para procurar a vaga."),
      button("Usar nesta página", () => ((page.allowed = new URL(tab.url).origin), void lookup(tab.id)), "primary wide"),
    ];

  const { site, application: app } = page.info;
  if (site.mode === "copy") return [h("div", { className: "stack tight" }, h("p", { className: "title" }, site.label), h("p", { className: "sub" }, site.help)), app && applicationCard(tab.id, page), textsView(tab.id, page, { open: true })];
  if (!app) return [page.error && errorNote(page.error), page.busy ? busy(page.busy) : newApplicationView(tab.id, page)];

  const s = tabState(tab.id);
  return [
    applicationCard(tab.id, page),
    page.error && errorNote(page.error),
    sendingNote(tab.id),
    !app.open && !s?.done && note("ok", h("p", null, `${app.sentAt ? `Candidatura enviada ${when(app.sentAt)}.` : "Esta candidatura já saiu da preparação."} O Farol não preenche de novo, para não repetir o envio.`)),
    page.busy
      ? busy(page.busy)
      : app.open &&
        !s?.pending &&
        !s?.done &&
        h(
          "div",
          { className: "stack" },
          button(page.form?.found ? "Preencher de novo" : "Preencher o formulário", () => void act(page, "Lendo o formulário…", (step) => fillTab(tab.id, step)), page.form?.found ? "wide" : "primary wide"),
          !page.form && h("p", { className: "sub small" }, site.help),
        ),
    app.open && !page.busy && formView(tab.id, page),
    app.open && !s?.pending && !s?.done && !page.busy && h("p", { className: "small" }, h("button", { type: "button", className: "link", onclick: () => void confirmSent(tab.id, true) }, "Já enviei esta candidatura")),
    textsView(tab.id, page, { open: false }),
  ];
}

// ───── Fila ─────

const QUEUE_LABEL = { sent: ["ok", "Enviada"], skipped: ["", "Pulada"], blocked: ["bad", "Não abriu"], waiting: ["warn", "Falta você"] };
const hasAccess = (url) => chrome.permissions.contains({ origins: [`${new URL(url).origin}/*`] });

/** Resumo da última rodada: as enviadas saem da lista de aprovadas. */
function roundNote() {
  const states = [...ui.queue.done.values()].map((d) => d.state);
  if (ui.queue.running || !states.length) return null;
  const count = (state, one, many) => {
    const n = states.filter((s) => s === state).length;
    return n ? `${n} ${n === 1 ? one : many}` : null;
  };
  const parts = [count("sent", "enviada", "enviadas"), count("skipped", "pulada", "puladas"), count("waiting", "esperando você", "esperando você"), count("blocked", "não abriu", "não abriram")].filter(Boolean);
  return note(states.includes("sent") ? "ok" : "info", h("p", { className: "small" }, `Nesta rodada: ${parts.join(", ")}.`));
}

function queueView() {
  const c = ui.context;
  if (!c) return [ui.error ? errorNote(ui.error) : busy("Carregando a fila…")];
  const { queue } = c;
  const q = ui.queue;
  return [
    h(
      "div",
      { className: "stack tight" },
      h("h1", { className: "title" }, queue.length ? (queue.length === 1 ? "1 candidatura aprovada" : `${queue.length} candidaturas aprovadas`) : "Nada na fila"),
      h(
        "p",
        { className: "sub" },
        queue.length
          ? "O Farol abre uma por vez e preenche. Você confere, resolve CAPTCHA e aceites e clica em Enviar; em seguida ele abre a próxima."
          : "Aprove candidaturas no Farol para preencher várias em seguida.",
      ),
      !queue.length && h("p", null, farolLink("/candidaturas", "Abrir as candidaturas")),
    ),
    roundNote(),
    !c.limits.ok && c.limits.message && note("warn", h("p", { className: "small" }, c.limits.message, " Os envios que você faz com o próprio clique continuam valendo.")),
    queue.length > 0 && !q.running && button("Começar a fila", () => void runQueue(), "primary wide"),
    queue.length > 0 && !c.autoSubmit && h("p", { className: "sub small" }, "Para o Farol clicar em Enviar nos formulários sem login, teste, CAPTCHA nem aceite, ligue essa opção em ", farolLink("/configuracoes/automacao", "Limites de automação"), "."),
    h(
      "ul",
      { className: "list" },
      queue.map((item) => {
        const state = q.done.get(item.application);
        const [tone, label] = QUEUE_LABEL[state?.state] ?? ["info", item.notBefore ? `a partir das ${clock(item.notBefore)}` : "Na fila"];
        return h(
          "li",
          null,
          h("div", { className: "row" }, h("span", { className: `dot ${tone}` }), h("span", { className: "small subtle" }, `${item.site} · ${label}`)),
          h("a", { href: item.url, target: "_blank", rel: "noopener" }, item.title),
          item.company && h("span", { className: "small sub" }, item.company),
          state?.message && h("p", { className: "small sub" }, state.message),
        );
      }),
    ),
    queue.length > 0 && imagePermission(),
  ];
}

/** Sem esta permissão, as candidaturas da fila são registradas sem a imagem da confirmação. */
function imagePermission() {
  const slot = h("div", null);
  void chrome.permissions.contains({ origins: ["<all_urls>"] }).then((granted) => {
    if (granted) return;
    slot.append(
      h(
        "details",
        null,
        h("summary", null, "Guardar a imagem da confirmação"),
        h("p", { className: "sub small" }, "Nas abas abertas pela fila, o navegador só deixa tirar a imagem da página se a extensão puder acessar todos os sites. O Farol usa essa permissão apenas para a imagem da confirmação, e sem ela registra tudo o mais do mesmo jeito."),
        button("Permitir", async () => ((await chrome.permissions.request({ origins: ["<all_urls>"] }).catch(() => false)) ? render() : null), "sm"),
      ),
    );
  });
  return slot;
}

function barView() {
  const q = ui.queue;
  if (!q.running) return null;
  return [
    h("div", { className: "row" }, h("strong", { className: "small" }, `Fila: ${q.index} de ${q.total}`), h("span", { className: "small sub" }, q.text)),
    q.countdown !== null && h("div", { className: "row" }, h("strong", null, `Enviando em ${q.countdown} s`), button("Cancelar", () => (q.cancel = true), "sm")),
    h("div", { className: "row" }, button("Pular", () => (q.skip = true), "sm"), button("Parar a fila", () => (q.stop = true), "sm quiet")),
  ];
}

const say = (text) => {
  ui.queue.text = text;
  render();
};

/** Espera algo acontecer na aba da fila; a pessoa pode pular ou parar a qualquer momento. */
async function waitFor(test, ms = Infinity) {
  const q = ui.queue;
  const end = Date.now() + ms;
  while (!q.stop && !q.skip && Date.now() < end) {
    const found = await test();
    if (found) return found;
    await pause(500);
  }
  return null;
}

/** Envio pela extensão: só com autorização do Farol e depois de uma contagem que a pessoa pode cancelar. */
async function sendForPerson(tabId, item, form) {
  const q = ui.queue;
  const request = async () => (await ask({ type: "panel:permit", tabId, application: item.application })).permit;
  let permit = await request();
  while (!permit.ok && permit.reason === "limits" && permit.nextAt && new Date(permit.nextAt) - Date.now() < 5 * 60_000) {
    say(`Próximo envio liberado às ${clock(permit.nextAt)}, pelos seus limites.`);
    const at = new Date(permit.nextAt).getTime() + 1500;
    if (!(await waitFor(() => Date.now() >= at))) return null;
    permit = await request();
  }
  if (!permit.ok) return permit.message;
  const back = (outcome, message) => ask({ type: "panel:giveBack", tabId, outcome, message, application: item.application, submission: permit.submission });
  say("Tudo preenchido.");
  q.cancel = false;
  for (q.countdown = 8; q.countdown > 0 && !q.cancel && !q.stop && !q.skip; q.countdown--) {
    render();
    await pause(1000);
  }
  const go = !q.cancel && !q.stop && !q.skip;
  q.countdown = null;
  if (!go) {
    await back("release", "Envio cancelado por você na contagem.");
    return "Envio automático cancelado: confira e clique em Enviar.";
  }
  say("Enviando…");
  const click = await onPage(tabId, form.frameId, "submit").catch(() => null);
  if (click?.clicked === false) {
    await back("release", "O formulário mudou antes do envio.");
    return "O formulário mudou: confira e clique em Enviar.";
  }
  // Sem resposta, a página pode ter mudado por causa do próprio clique. Sem sinal dele, só a pessoa sabe.
  if (!click && !(await waitFor(() => tabState(tabId)?.pending || tabState(tabId)?.done, 5_000))) {
    await back("uncertain", "A página mudou na hora do envio.");
    await lookup(tabId);
    return "A página mudou na hora do envio. Veja se a candidatura saiu e responda abaixo.";
  }
  const seen = await waitFor(() => tabState(tabId)?.done || tabState(tabId)?.refused, 45_000);
  if (tabState(tabId)?.refused) return "O site pediu correções: veja abaixo.";
  // Sem confirmação, quem sabe é a pessoa: o painel pergunta se saiu.
  return seen ? null : "O site não mostrou a confirmação. Veja a página e responda abaixo.";
}

async function runItem(item) {
  const q = ui.queue;
  if (!(await hasAccess(item.url))) {
    q.done.set(item.application, { state: "blocked", message: "Sem acesso a este site: abra a vaga e clique no ícone do Farol." });
    return;
  }
  say("Abrindo a página…");
  const tab = await chrome.tabs.create({ url: item.url, active: true });
  q.tabId = tab.id;
  q.application = item.application;
  await ask({ type: "panel:follow", tabId: tab.id, application: item.application, title: item.title, company: item.company });
  ui.session = await chrome.storage.session.get(null);
  const page = pageOf(tab.id);

  const sent = () => tabState(tab.id)?.done;
  say("Esperando o formulário…");
  for (let first = true; !q.stop && !q.skip && !sent(); first = false) {
    const place = await waitForm(tab.id, { ms: first ? 15_000 : 3_000, stopped: () => q.stop || q.skip || Boolean(sent()) }).catch(() => null);
    if (place && place.frameId !== null) break;
    if (!first) continue;
    say(place?.top?.login ? "O site pede login: entre com a sua conta." : "Abra o formulário de candidatura na página.");
  }
  if (q.stop || q.skip) return;
  if (!sent()) {
    await refreshTab();
    page.url = (await chrome.tabs.get(tab.id)).url ?? item.url;
    if (!page.info?.application) await lookup(tab.id);
    if (page.info?.application) await act(page, "Lendo o formulário…", (step) => fillTab(tab.id, step));
    const form = page.form;
    const stop = form?.found ? blocker(form) : "Preencha na página.";
    let reason = stop;
    if (!stop && ui.context.autoSubmit && page.info.site.channel === "FORM") {
      try {
        reason = await sendForPerson(tab.id, item, form);
      } catch (err) {
        reason = err.message;
      }
    } else if (!stop) reason = "Tudo preenchido: confira e clique em Enviar.";
    if (!sent() && !q.stop && !q.skip) {
      say(`Sua vez. ${reason ?? ""}`);
      await waitFor(() => sent());
    }
  }
  if (sent()) q.done.set(item.application, { state: "sent", message: null });
}

/** Percorre as candidaturas aprovadas, uma por vez, na ordem em que foram aprovadas. */
async function runQueue() {
  const q = ui.queue;
  if (q.running) return;
  const items = ui.context.queue;
  const origins = [...new Set(items.map((i) => `${new URL(i.url).origin}/*`))];
  // Sites da fila que a extensão ainda não acessa: um pedido só, com a lista à vista.
  if (!(await chrome.permissions.contains({ origins }).catch(() => false))) await chrome.permissions.request({ origins }).catch(() => false);
  Object.assign(q, { running: true, stop: false, skip: false, done: new Map(), total: items.length, index: 0, countdown: null });
  ui.view = "page";
  try {
    for (const item of items) {
      if (q.stop) break;
      q.index++;
      q.skip = false;
      try {
        await runItem(item);
      } catch (err) {
        q.done.set(item.application, { state: "blocked", message: err.message });
        if (err.code === "disconnected") break;
      }
      if (!q.done.has(item.application)) q.done.set(item.application, { state: q.skip ? "skipped" : "waiting", message: null });
      if (!q.stop) await pause(1200);
    }
  } finally {
    Object.assign(q, { running: false, tabId: null, application: null, text: "", countdown: null });
    ui.view = "queue";
    await loadContext();
    render();
  }
}

// ───── Desenho ─────

function topView() {
  const c = ui.context;
  const tab = (view, label) => h("button", { type: "button", role: "tab", "aria-selected": String(ui.view === view), onclick: () => ((ui.view = view), view === "queue" ? void loadContext().then(render) : null, render()) }, label);
  return [
    h("img", { src: "icons/48.png", alt: "" }),
    h("div", { className: "who" }, h("strong", null, "Farol"), h("span", null, ui.connected === false ? "não conectado" : (c?.profile.label ?? "…"))),
    ui.connected && h("div", { className: "tabs", role: "tablist" }, tab("page", "Página"), tab("queue", c?.queue.length ? `Fila (${c.queue.length})` : "Fila")),
  ];
}

function footView() {
  const c = ui.context;
  if (!ui.connected || !c) return [];
  return [
    h("span", null, `Hoje ${c.limits.today} de ${c.limits.daily} · 7 dias ${c.limits.week} de ${c.limits.weekly}`),
    h("button", {
      type: "button",
      className: "link",
      onclick: async () => {
        await ask({ type: "panel:disconnect" }).catch(() => {});
        ui.connected = false;
        ui.context = null;
        render();
      },
    }, "Desconectar"),
  ];
}

/** Perguntas sobre abas fechadas logo depois do clique em Enviar. */
const asksView = () =>
  (ui.session.asks ?? []).map((a) =>
    note(
      "info",
      h("strong", null, "Você enviou esta candidatura?"),
      h("p", { className: "small sub" }, [a.title, a.company].filter(Boolean).join(" · ")),
      h(
        "div",
        { className: "row" },
        [
          ["Sim, enviei", true, "primary sm"],
          ["Não", false, "sm"],
        ].map(([label, sent, kind]) => button(label, () => void ask({ type: "panel:answerAsk", application: a.application, sent }).catch((err) => ((ui.error = err), render())), kind)),
      ),
    ),
  );

let drawing = false;
/** Redesenha tudo, mantendo o cursor no campo em que a pessoa estava escrevendo. */
function render() {
  if (drawing) return;
  drawing = true;
  queueMicrotask(() => {
    drawing = false;
    const active = document.activeElement;
    const held = active && active !== document.body ? { label: active.getAttribute("aria-label") ?? active.getAttribute("name"), start: active.selectionStart ?? null } : null;
    $("top").replaceChildren(...topView().filter(Boolean));
    const bar = barView();
    $("bar").hidden = !bar;
    $("bar").replaceChildren(...(bar ?? []).filter(Boolean));
    const body = ui.connected === null ? [busy("Abrindo…")] : ui.connected ? [...asksView(), ui.error && !ui.context && errorNote(ui.error), ...(ui.view === "queue" ? queueView() : pageView())] : connectView();
    $("main").replaceChildren(...body.flat(Infinity).filter(Boolean));
    $("foot").replaceChildren(...footView());
    if (held?.label) {
      const again = [...document.querySelectorAll("input, textarea, select")].find((e) => (e.getAttribute("aria-label") ?? e.getAttribute("name")) === held.label);
      again?.focus({ preventScroll: true });
      if (held.start !== null && again?.setSelectionRange) again.setSelectionRange(held.start, held.start);
    }
  });
}

// ───── Início e avisos do navegador ─────

async function start() {
  ui.pages.clear();
  ui.session = await chrome.storage.session.get(null);
  ui.connected = Boolean(await connection());
  render();
  if (ui.connected) await loadContext();
  await refreshTab();
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.token) return void start();
  if (area !== "session") return;
  for (const [key, { newValue }] of Object.entries(changes)) {
    if (newValue === undefined) delete ui.session[key];
    else ui.session[key] = newValue;
    // Envio registrado: atualiza a etapa da candidatura e os limites do dia.
    if (key.startsWith("tab:") && newValue?.done && changes[key].oldValue?.done?.at !== newValue.done.at) {
      const tabId = Number(key.slice(4));
      if (pageOf(tabId).info) void lookup(tabId);
      void loadContext().then(render);
    }
  }
  if (changes.clicked && ui.connected) {
    const page = pageOf(changes.clicked.newValue?.tabId);
    page.url = null;
    void refreshTab();
  }
  render();
});

chrome.tabs.onActivated.addListener(() => void refreshTab());
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (tabId === ui.tab?.id && (info.url || info.status === "complete")) void refreshTab();
});
chrome.tabs.onRemoved.addListener((tabId) => {
  ui.pages.delete(tabId);
  if (tabId === ui.queue.tabId) ui.queue.skip = true;
});

/** Enquanto a pessoa completa o formulário, a lista "Falta você" acompanha. */
setInterval(async () => {
  const { tab } = ui;
  if (!tab || document.hidden || ui.view !== "page") return;
  const page = pageOf(tab.id);
  const s = tabState(tab.id);
  if (s?.pending && !s.recordingAt) render();
  if (!page.form?.found || page.busy || s?.done) return;
  const status = await onPage(tab.id, page.form.frameId, "status").catch(() => null);
  if (!status || !page.form?.found) return;
  const key = (x) => JSON.stringify([x.live, x.answered, x.missing.map((m) => m.id), x.captcha, x.login, x.submit]);
  const changed = key(status) !== key(page.form.status);
  page.form.status = { ...page.form.status, ...status };
  if (status.live === 0 && !s?.pending) return nextStep(tab.id, page);
  if (changed && !document.activeElement?.closest(".editor")) render();
}, 2000);

const STEPS_MAX = 15;

/** A pessoa avançou no formulário que o Farol já vinha preenchendo: preenche a etapa nova. */
async function nextStep(tabId, page) {
  render();
  if (page.steps >= STEPS_MAX) return;
  const { frameId } = await findForm(tabId).catch(() => ({ frameId: null }));
  if (frameId === null || page.busy || tabState(tabId)?.pending) return;
  page.steps = (page.steps ?? 0) + 1;
  await act(page, "Preenchendo a etapa nova…", (step) => fillTab(tabId, step));
}

/** Palpite de cargo e empresa para registrar uma vaga nova, lido da própria página. */
async function guess(tabId) {
  const page = pageOf(tabId);
  if (page.guess || page.busy || !page.info || page.info.application || page.info.suggestion || page.info.site.mode === "copy") return;
  page.guess = {};
  try {
    await inject(tabId);
    const looks = await onPage(tabId, null, "look");
    page.guess = looks.map((l) => l.value.job).find(Boolean) ?? {};
    render();
  } catch {
    // Sem acesso à página: a pessoa escreve o cargo.
  }
}
setInterval(() => ui.connected && ui.tab && void guess(ui.tab.id), 600);

void start();
