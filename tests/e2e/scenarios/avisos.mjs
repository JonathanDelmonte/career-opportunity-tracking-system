import { BOT_TOKEN } from "../../fake-channels.ts";
import { signIn } from "../support/sign-in.mjs";

/** Avisos fora do Farol: este aparelho, Telegram, assuntos, horários, escolhas por perfil e o que o navegador mostra. */
export const weight = 2;
export const fullBrowser = true;

const SCREEN = "/configuracoes/notificacoes";

/** O Chromium dos testes não fala com o serviço do Google: a inscrição é de mentira, com chaves de verdade. */
function fakeSubscription(data) {
  const as = (d) =>
    d && {
      endpoint: d.endpoint,
      toJSON: () => ({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }),
      unsubscribe: async () => {
        localStorage.removeItem("inscricao-teste");
        return true;
      },
    };
  PushManager.prototype.subscribe = async function (options) {
    if (!options.userVisibleOnly || new Uint8Array(options.applicationServerKey).length !== 65) throw new Error("opções erradas");
    localStorage.setItem("inscricao-teste", JSON.stringify(data));
    return as(data);
  };
  PushManager.prototype.getSubscription = async () => as(JSON.parse(localStorage.getItem("inscricao-teste")));
}

export async function run(tools) {
  const { page, context, step, go, see, gone, button, screen, equal, until, services, prepare, openAs, base, world } = tools;
  const field = (label) => page.getByLabel(label, { exact: true });
  const jobsOnTelegram = field("Vagas novas: Telegram");
  const quiet = page.getByRole("switch", { name: /Horário de silêncio/ });
  const save = button("Salvar", { exact: true });
  await prepare("secondProfile");
  await context.grantPermissions(["notifications"], { origin: base });
  await page.addInitScript(fakeSubscription, await services("device"));

  await step("começa desligado", async () => {
    await go(SCREEN);
    await see("Nada sai do Farol por enquanto");
    await screen("inicio");
  });
  await step("ligar este aparelho e mandar um teste", async () => {
    equal(await button("Ligar neste aparelho").isDisabled(), true, "botão sem a autorização");
    await page.getByText("Autorizo os avisos nos aparelhos que eu ligar").click();
    await button("Ligar neste aparelho").click();
    await see("Avisos ligados neste aparelho.");
    await see("Este aparelho");
    await see("O que avisar");
    await button("Testar").click();
    await see("Teste enviado. Ele deve aparecer em alguns segundos.");
    const { devices } = await services("state");
    equal(devices[0].received.map((r) => [r.title, r.url]), [["Farol: teste de aviso", SCREEN]], "aviso de teste");
    await screen("aparelho");
    await go(SCREEN);
    await see("Este aparelho");
    equal(await button("Ligar neste aparelho").count(), 0, "botão de ligar depois de voltar");
  });
  await step("Telegram: token errado, link, confirmação e teste", async () => {
    await page.fill("#telegram-token", "123:abc");
    await page.getByText("Autorizo os avisos no Telegram").click();
    await button("Conectar o bot").click();
    await see("O token do BotFather tem números");
    await page.fill("#telegram-token", BOT_TOKEN);
    await button("Conectar o bot").click();
    const link = page.getByRole("link", { name: "Abrir a conversa" });
    await see(link);
    const code = new URL(await link.getAttribute("href")).searchParams.get("start");
    await screen("telegram");
    await button("Já toquei em Iniciar").click();
    await see("Ainda não chegou nada");
    await services("telegram", { write: { chat: 777, text: `/start ${code}` } });
    await button("Já toquei em Iniciar").click();
    await see("Conversa com");
    await button("Mandar um teste").click();
    await see("Teste enviado. Confira a conversa com o seu bot.");
    const { telegram } = await services("state");
    equal([telegram.length, telegram[1].text.includes(SCREEN)], [2, true], "mensagens");
  });
  await step("assuntos e horários: o erro não apaga as escolhas, e elas ficam", async () => {
    await jobsOnTelegram.uncheck();
    await quiet.click();
    await page.fill("#quietFrom", "23:00");
    await page.fill("#quietTo", "23:00");
    await see("Alterações não salvas");
    await save.click();
    await see("O fim precisa ser diferente do começo.");
    equal(await jobsOnTelegram.isChecked(), false, "escolha depois do erro");
    await screen("erro");
    await page.fill("#quietTo", "06:30");
    await save.click();
    await see("Avisos salvos.");
    equal([await jobsOnTelegram.isChecked(), await field("Vagas novas: Celular").isChecked()], [false, true], "depois de salvar");
    await go(SCREEN);
    equal([await jobsOnTelegram.isChecked(), await page.inputValue("#quietFrom"), await page.inputValue("#quietTo")], [false, "23:00", "06:30"], "depois de recarregar");
    await screen("assuntos");
    await quiet.click();
    await save.click();
    await see("Avisos salvos.");
  });
  await step("escolhas próprias de um perfil", async () => {
    const own = page.getByRole("switch", { name: /Escolhas próprias/ });
    const interview = field("Entrevista chegando: Celular");
    await page.getByRole("navigation", { name: "Escolhas de" }).getByRole("link", { name: "Bia Exemplo" }).click();
    await see("O que avisar sobre Bia Exemplo");
    equal(await page.locator("table").count(), 0, "tabela com o perfil seguindo a conta");
    await own.click();
    equal(await field("Segurança da conta: Celular").count(), 0, "assunto que é da conta");
    equal(await jobsOnTelegram.isChecked(), false, "herdado da conta");
    await interview.uncheck();
    await screen("perfil");
    await save.click();
    await see("Avisos de Bia Exemplo salvos.");
    await page.reload({ waitUntil: "networkidle" });
    equal(await interview.isChecked(), false, "depois de recarregar");
    await own.click();
    await save.click();
    await see("segue as escolhas da conta");
  });
  await step("um aviso de verdade sai sozinho pelos dois canais", async () => {
    // Entrar de um segundo navegador gera o aviso de segurança.
    const first = await openAs(null);
    await signIn(first, "ana@example.com", world.password);
    const other = await openAs(null, { userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/199.0.0.0 Safari/537.36" });
    await signIn(other, "ana@example.com", world.password);
    const { devices } = await until(async () => {
      const now = await services("state");
      return now.devices[0].received.length > 1 && now.telegram.length > 2 && now;
    }, "aviso nos dois canais");
    const { url } = devices[0].received.at(-1);
    equal(/^\/notificacoes\/abrir\//.test(url), true, "endereço do aviso");
    // O endereço abre o assunto. Sem a sessão, pede a senha antes.
    await other.go(url);
    equal(new URL(other.page.url()).pathname, "/configuracoes/seguranca", "assunto do aviso");
    await other.context.clearCookies();
    await other.go(url);
    equal(new URL(other.page.url()).pathname, "/entrar", "sem sessão");
    await go(SCREEN);
    await see("Último aviso");
  });
  await step("o navegador mostra o aviso e abre o endereço certo", async () => {
    const devtools = await context.newCDPSession(page);
    const registrations = [];
    devtools.on("ServiceWorker.workerRegistrationUpdated", (e) => registrations.push(...e.registrations));
    await devtools.send("ServiceWorker.enable");
    const { registrationId } = await until(() => registrations.find((r) => !r.isDeleted && r.scopeURL.startsWith(base)), "registro do service worker");
    const [worker] = context.serviceWorkers();
    // Quem pede a lista de avisos enquanto um está entrando faz o Chromium esquecê-lo: conta os que já entraram.
    await worker.evaluate(() => {
      const show = self.registration.showNotification.bind(self.registration);
      self.shown = 0;
      self.registration.showNotification = (...notice) => show(...notice).then(() => void self.shown++);
    });
    let sent = 0;
    /** Entrega um aviso, como faria o serviço do navegador, e lê o que está à vista. */
    const deliver = async (data) => {
      await devtools.send("ServiceWorker.deliverPushMessage", { origin: base, registrationId, data });
      sent++;
      await until(async () => (await worker.evaluate(() => self.shown)) === sent, "aviso na tela");
      return page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ title: n.title, body: n.body, url: n.data.url, tag: n.tag, lang: n.lang })));
    };
    const interview = { title: "Entrevista amanhã", body: "Às 14:00", url: "/notificacoes/abrir/abc", tag: "abc" };
    equal(await deliver(JSON.stringify(interview)), [{ ...interview, lang: "pt-BR" }], "avisos");
    const unreadable = (await deliver("isto não é json")).filter((n) => n.title !== interview.title);
    equal(unreadable, [{ title: "Farol", body: "Há um aviso novo para você.", url: "/notificacoes", tag: "", lang: "pt-BR" }], "aviso de conteúdo ilegível");
    const opened = await worker.evaluate(async () => {
      const list = [];
      self.clients.openWindow = async (url) => void list.push(url);
      for (const url of ["/notificacoes/abrir/abc", "https://exemplo.org/fora", undefined]) {
        const tap = new ExtendableEvent("notificationclick");
        Object.defineProperty(tap, "notification", { value: { close() {}, data: { url } } });
        self.dispatchEvent(tap);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      return list;
    });
    // Um endereço de fora ou vazio abre a lista de notificações.
    equal(opened, [`${base}/notificacoes/abrir/abc`, `${base}/notificacoes`, `${base}/notificacoes`], "ao tocar");
  });
  await step("operação: avisar também fora do Farol", async () => {
    const outside = page.getByRole("switch", { name: /Avisar também fora do Farol/ });
    const notify = page.getByRole("switch", { name: /Avisar quando aparecerem/ });
    await go("/operacoes/nova");
    equal(await outside.getAttribute("aria-checked"), "true", "padrão");
    await notify.click();
    equal(await outside.isVisible(), false, "à vista sem os avisos");
    await notify.click();
    await outside.click();
    await screen("operacao");
  });
  await step("Integrações e o aplicativo instalável", async () => {
    await go("/configuracoes/integracoes");
    await see("Avisos no celular, no e-mail e no Telegram");
    await see("Celular, Telegram");
    await go("/notificacoes");
    await screen("notificacoes");
    // Sem sessão, tudo o que o navegador baixa por conta própria continua acessível.
    const get = (address) => fetch(new URL(address, base), { redirect: "manual" });
    for (const address of ["/favicon.ico", "/manifest.webmanifest", "/sw.js", "/icones/farol-192.png", "/icones/farol-512.png", "/icones/farol-recorte-512.png", "/icones/selo-96.png", await page.locator('link[rel="apple-touch-icon"]').first().getAttribute("href")]) equal((await get(address)).status, 200, address);
    const manifest = await (await get("/manifest.webmanifest")).json();
    equal([manifest.name, manifest.start_url, manifest.display, manifest.icons.length], ["Farol", "/painel", "standalone", 3], "manifesto");
    equal(await page.locator('link[rel="manifest"]').count(), 1, "link do manifesto");
    const { headers } = await get("/sw.js");
    equal([headers.get("content-type"), headers.get("cache-control")], ["application/javascript; charset=utf-8", "no-cache, no-store, must-revalidate"], "cabeçalhos do sw.js");
  });
  await step("revogar o Telegram na tela de privacidade", async () => {
    await go("/configuracoes/privacidade");
    const consents = page.getByRole("listitem").filter({ hasText: "Avisos no Telegram" });
    const current = consents.filter({ hasText: "Vigente" }).first();
    await current.getByRole("button", { name: "Revogar" }).click();
    await current.getByRole("button", { name: /Confirmar/ }).click();
    await see(consents.filter({ hasText: "Revogado em" }).first());
    await screen("privacidade");
    await go(SCREEN);
    await see(button("Conectar o bot"));
    await see("Autorizo os avisos no Telegram");
  });
  await step("desligar o aparelho", async () => {
    await button(/^Desligar em/).click();
    await see("Aparelho desligado.");
    await see("Ligar neste aparelho");
    await see("Nada sai do Farol por enquanto");
  });
  await step("permissão negada, e iPhone fora da Tela de Início", async () => {
    await context.clearPermissions();
    const open = async (change, text) => {
      const tab = await context.newPage();
      await tab.addInitScript(change);
      await tab.goto(base + SCREEN, { waitUntil: "networkidle" });
      await tab.getByText(text).waitFor();
      await tab.close();
    };
    await open(() => Object.defineProperty(Notification, "permission", { get: () => "denied" }), "Os avisos do Farol estão bloqueados neste navegador");
    await open(() => {
      delete window.PushManager;
      Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1" });
    }, "No iPhone e no iPad, instale o Farol primeiro");
    await gone(page.getByRole("dialog"));
  });
}
