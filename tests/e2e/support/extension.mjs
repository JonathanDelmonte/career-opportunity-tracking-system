import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { LAUNCH } from "./browser.mjs";
import { ROOT } from "./environment.mjs";

/** O Chromium com a extensão que o próprio Farol empacota, sobre os formulários de exemplo de tests/extension/forms. */

const FORMS = path.join(ROOT, "tests/extension/forms");
const COMPANY = "https://carreiras.empresaexemplo.test";
export const PAGES = {
  own: `${COMPANY}/vagas/101`,
  steps: `${COMPANY}/vagas/102`,
  direct: `${COMPANY}/vagas/103`,
  captcha: "https://carreiras.outraempresa.test/vagas/7",
  greenhouse: "https://job-boards.greenhouse.io/greenhouse/jobs/8477461",
  lever: "https://jobs.lever.co/leverdemo/120b5976-ee4e-4dc5-b31b-2b1ca124460c/apply",
  ashby: "https://jobs.ashbyhq.com/Ashby/7458d4e9-da2e-47bd-98cb-adfda43d42b2/application",
  component: `${COMPANY}/componente`,
  embedded: `${COMPANY}/embutido`,
  thanks: `${COMPANY}/obrigado`,
  news: `${COMPANY}/obrigado-novidades`,
};
const FILES = {
  [PAGES.own]: "proprio.html",
  [PAGES.steps]: "etapas.html",
  [PAGES.direct]: "direto.html",
  [PAGES.captcha]: "captcha.html",
  [PAGES.greenhouse]: "greenhouse.html",
  "https://quadro.exemplo.test/greenhouse": "greenhouse.html",
  [PAGES.lever]: "lever.html",
  [PAGES.ashby]: "ashby.html",
  [PAGES.component]: "componente.html",
  [PAGES.embedded]: "iframe.html",
};
/** Páginas para onde os formulários vão depois do envio. */
const AFTER = { "/obrigado": "obrigado.html", "/thanks": "obrigado.html", "/obrigado-novidades": "obrigado-novidades.html" };
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };

/** Baixa o pacote como a pessoa baixa e libera os sites de mentira, o que na vida real é um clique dela. `version` imita um pacote antigo. */
async function unpack({ context, base, folder }, version) {
  const answer = await context.request.get(`${base}/api/v1/extensao/pacote`);
  if (!answer.ok()) throw new Error(`O pacote da extensão respondeu ${answer.status()}`);
  const dir = path.join(folder, "extensao");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "farol.zip"), await answer.body());
  // O tar do Windows abre .zip; o do Linux, não.
  execFileSync(...(process.platform === "win32" ? ["tar", ["-xf", "farol.zip"]] : ["unzip", ["-q", "farol.zip"]]), { cwd: dir });
  const manifest = path.join(dir, "farol-extensao/manifest.json");
  const content = JSON.parse(readFileSync(manifest, "utf8"));
  content.host_permissions.push("https://*.empresaexemplo.test/*", "https://*.outraempresa.test/*", "<all_urls>");
  if (version) content.version = version;
  writeFileSync(manifest, JSON.stringify(content, null, 2));
  return path.dirname(manifest);
}

/** Abre o navegador com a extensão. Em `posts` ficam os formulários enviados aos sites de mentira. */
export async function openExtension({ context, page, base, folder, world, services, watch, complain }, { version } = {}) {
  // O servidor também lê o anúncio, quando a vaga ainda não está no Farol.
  await Promise.all(Object.entries(FILES).map(([url, file]) => services("web", { url, page: { body: readFileSync(path.join(FORMS, file), "utf8") } })));
  const dir = await unpack({ context, base, folder }, version);
  const extended = await page.context().browser().browserType().launchPersistentContext(path.join(folder, "perfil"), {
    ...LAUNCH,
    channel: "chromium",
    headless: true,
    viewport: { width: 1200, height: 900 },
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
  });
  watch(extended).setDefaultTimeout(20_000);
  const posts = [];
  await extended.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === base || url.protocol === "chrome-extension:") return route.continue();
    if (request.method() !== "GET") posts.push(`${request.method()} ${url.origin}${url.pathname}`);
    const file = path.join(FORMS, FILES[`${url.origin}${url.pathname}`] ?? AFTER[url.pathname] ?? path.basename(url.pathname));
    if (!path.extname(file) || !existsSync(file)) return complain(`página sem exemplo: ${request.url()}`), route.fulfill({ status: 404, body: "" });
    return route.fulfill({ contentType: TYPES[path.extname(file)], body: readFileSync(file) });
  });
  const worker = extended.serviceWorkers()[0] ?? (await extended.waitForEvent("serviceworker"));
  const { host: id } = new URL(worker.url());
  worker.on("console", (m) => ["error", "warning"].includes(m.type()) && complain(`extensão, ${m.type()}: ${m.text()}`));
  // Ao ser instalada, ela abre a página do Farol em que se conecta.
  const isWelcome = (p) => p.url().startsWith(base);
  const welcome = extended.pages().find(isWelcome) ?? (await extended.waitForEvent("page", { predicate: (p) => p.waitForURL(`${base}/**`).then(() => true) }));

  return {
    context: extended,
    posts,
    welcome,
    /** O painel ao lado de uma página. Como na vida real, ele fica à vista: por isso, numa janela à parte. */
    async panelFor(job) {
      const tab = await worker.evaluate(async (url) => (await chrome.tabs.query({})).find((t) => t.url === url)?.id ?? null, job.url());
      const address = `chrome-extension://${id}/panel.html?tabId=${tab}`;
      const [panel] = await Promise.all([extended.waitForEvent("page"), worker.evaluate((url) => chrome.windows.create({ url, type: "popup", width: 400, height: 900 }).then(() => null), address)]);
      await panel.waitForLoadState();
      await panel.setViewportSize({ width: 380, height: 900 });
      return panel;
    },
    /** O painel numa aba da mesma janela: é daqui que a fila abre as vagas. */
    async panelTab() {
      const panel = await extended.newPage();
      await panel.setViewportSize({ width: 380, height: 900 });
      await panel.goto(`chrome-extension://${id}/panel.html`);
      return panel;
    },
    async connect(panel) {
      await panel.getByText("Tenho um código de conexão").click();
      await panel.fill('input[name="codigo"]', world.ana.extensionToken);
      await panel.getByRole("button", { name: "Conectar", exact: true }).click();
      await panel.getByRole("button", { name: "Desconectar" }).waitFor();
    },
    open: async (url) => {
      const job = await extended.newPage();
      await job.goto(url);
      return job;
    },
    /** O que a extensão guarda de cada aba. */
    memory: () => worker.evaluate(() => chrome.storage.session.get(null)),
    /** O que o Farol responde à extensão, com o mesmo código dela. */
    async ask(action, body = {}) {
      const answer = await fetch(`${base}/api/v1/extensao/${action}`, { method: "POST", headers: { Authorization: `Bearer ${world.ana.extensionToken}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
      return answer.json();
    },
  };
}

/** Preenche o formulário da aba pelo painel, começando a candidatura se preciso. */
export async function fillWith(panel) {
  await panel.getByRole("button", { name: /Começar a candidatura|Registrar e começar/ }).click();
  await panel.getByRole("button", { name: "Preencher o formulário" }).click();
  await panel.getByRole("button", { name: "Preencher de novo" }).waitFor({ timeout: 45_000 });
}
