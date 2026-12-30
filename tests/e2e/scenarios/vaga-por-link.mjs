import { at, day, longDate } from "../dates.ts";
import { TEST_CRON_SECRET } from "../support/environment.mjs";

/** Registrar uma vaga pelo endereço: o que é recusado, a leitura da página, a vaga completa, sem repetir, salvar e descartar. */
export const linked = true;

const SITE = "https://vagas.empresa.example";
const DEV = "Pessoa Desenvolvedora Web Júnior";
const jobPage = (posting) => `<!doctype html><html lang="pt-BR"><title>Vaga</title><script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "JobPosting", ...posting })}</script><h1>Vaga</h1></html>`;
const PAGES = {
  "/pessoa-desenvolvedora": {
    body: jobPage({
      title: DEV,
      hiringOrganization: { "@type": "Organization", name: "Empresa do Link" },
      jobLocation: { "@type": "Place", address: { addressLocality: "Campinas", addressRegion: "SP", addressCountry: "BR" } },
      employmentType: "FULL_TIME",
      baseSalary: { "@type": "MonetaryAmount", currency: "BRL", value: { minValue: 3500, maxValue: 4500, unitText: "MONTH" } },
      datePosted: at(-3, "12:00"),
      validThrough: at(20, "23:59"),
      description: "<p>Cuidar de telas em React e TypeScript.</p><p>Ajudar nos testes automáticos.</p>",
    }),
  },
  "/remota": { body: jobPage({ title: "Suporte Remoto Júnior", hiringOrganization: { name: "Nuvem Fictícia" }, jobLocationType: "TELECOMMUTE", description: "Atender clientes por chat." }) },
  // Muitos sites só dizem o dia: a inscrição desta vai até hoje.
  "/ultimo-dia": { body: jobPage({ title: "Estágio em Design", hiringOrganization: { name: "Estúdio Exemplo" }, jobLocationType: "TELECOMMUTE", datePosted: day(-9), validThrough: day(), description: "Criar peças para as redes." }) },
  "/so-titulo": { body: `<!doctype html><html lang="pt-BR"><head><title>Auxiliar de Biblioteca | Escola Modelo</title></head><body>Leia o anúncio.</body></html>` },
  "/encerrada": { body: "não existe", status: 410 },
  "/arquivo": { body: "{}" },
};

export async function run({ page, step, go, see, button, screen, equal, answered, services, db, base, world }) {
  const action = (name) => button(name, { exact: true });
  const panel = page.getByRole("dialog");
  const detail = (name) => page.locator("dt", { hasText: new RegExp(`^${name}$`) }).locator("xpath=following-sibling::dd[1]").first().innerText();
  const visits = async (host) => (await services("state")).visits.filter((url) => new URL(url).hostname.endsWith(host));
  const status = async (title) => (await db(`SELECT m.status FROM "OpportunityMatch" m JOIN "Opportunity" o ON o.id = m."opportunityId" WHERE m."profileId" = $1 AND o.title = $2`, world.ana.profileId, title)).map((m) => m.status);
  const open = async () => {
    await go("/oportunidades");
    await action("Registrar por link").first().click();
    await see(panel);
  };
  /** Tenta registrar um endereço que não serve e devolve a mensagem do campo. */
  const refused = async (url, field = "url") => {
    await page.fill("#url", url);
    await answered(() => action("Registrar").click());
    await see(page.locator(`#${field}-msg[role="alert"]`));
    equal(await page.inputValue("#url"), url, "endereço mantido");
    return page.locator(`#${field}-msg`).innerText();
  };
  const register = async (url) => {
    await open();
    await page.fill("#url", url);
    await action("Registrar").click();
    await page.waitForURL(/\/oportunidades\/[a-z0-9]+\?registrada=/);
    return new URL(page.url()).searchParams.get("registrada");
  };
  for (const [path, content] of Object.entries(PAGES)) await services("web", { url: SITE + path, page: content });

  await step("endereço vazio, interno ou de outra porta: o erro aparece no campo", async () => {
    await open();
    equal(await refused(""), "Cole o endereço da vaga", "sem endereço");
    equal(await refused("http://192.168.0.10/vaga"), "Endereço interno não é aceito.", "endereço interno");
    equal(await refused("https://vagas.empresa.example:8443/vaga"), "Só as portas padrão (80 e 443) são aceitas.", "outra porta");
    await screen("erros", false);
  });
  await step("LinkedIn sem título: diz que a página não é aberta e pede o título", async () => {
    const message = await refused("https://www.linkedin.com/jobs/view/3998765432/?trackingId=abc", "title");
    equal([message.includes("O Farol não abre páginas do LinkedIn"), message.includes("Informe o título")], [true, true], "mensagem");
    equal(await visits("linkedin.com"), [], "páginas do LinkedIn abertas");
    await screen("linkedin", false);
  });
  await step("página encerrada ou que não é uma página: explica e deixa registrar com o título", async () => {
    equal(await refused(`${SITE}/encerrada`, "title"), "A página não existe mais (a vaga pode ter sido encerrada). Informe o título para registrar mesmo assim.", "vaga encerrada");
    equal(await refused(`${SITE}/arquivo`, "title"), "O endereço não leva a uma página (é um arquivo ou outro tipo de conteúdo). Informe o título para registrar mesmo assim.", "arquivo");
  });
  await step("página com os dados da vaga: entra completa, salva e com a elegibilidade", async () => {
    equal(await register(`${SITE}/pessoa-desenvolvedora?utm_source=boletim&utm_medium=email#candidatar`), "1", "aviso");
    await see("Vaga registrada e salva neste perfil.");
    await see(page.getByRole("heading", { level: 1, name: DEV }));
    equal(await Promise.all(["Local", "Contrato", "Nível", "Salário", "Publicada", "Inscrições até"].map(detail)), ["Campinas, SP, BR", "Tempo integral", "Júnior", "R$ 3.500 – 4.500/mês", `${longDate(at(-3, "12:00"))} (há 3 dias)`, longDate(at(20, "12:00"))], "detalhes");
    for (const text of ["Cuidar de telas em React e TypeScript.", "Elegibilidade para Ana Beatriz Teste", "Pode trabalhar no Brasil", "Vaga registrada por link · vagas.empresa.example"]) await see(text);
    const link = page.getByRole("link", { name: "Abrir a vaga" });
    equal([await link.getAttribute("href"), await link.getAttribute("rel")], [`${SITE}/pessoa-desenvolvedora`, "noopener noreferrer"], "link da vaga");
    await screen("completa");
  });
  await step("o mesmo endereço não vira outra vaga nem faz ler a página de novo", async () => {
    equal(await register(`${SITE}/pessoa-desenvolvedora?utm_source=outro`), "existente", "aviso");
    equal([await status(DEV), (await visits("empresa.example")).filter((url) => url.includes("desenvolvedora"))], [["SAVED"], [`${SITE}/pessoa-desenvolvedora`]], "vagas guardadas e leituras da página");
  });
  await step("tirar das salvas, descartar e restaurar pela página da vaga", async () => {
    const change = async (name, next) => {
      await action(name).click();
      await see(next);
    };
    await change("Tirar das salvas", action("Salvar"));
    equal(await status(DEV), ["NEW"], "situação");
    await change("Descartar", action("Restaurar"));
    equal(await status(DEV), ["DISCARDED"], "situação");
    await go("/oportunidades?aba=all");
    equal(await page.getByRole("link", { name: DEV }).count(), 0, "descartada na lista de todas");
    await go("/oportunidades?aba=discarded");
    await page.getByRole("link", { name: DEV }).first().click();
    await page.waitForURL(/\/oportunidades\/[a-z0-9]+$/);
    await change("Restaurar", action("Salvar"));
    await change("Salvar", action("Tirar das salvas"));
    equal(await status(DEV), ["SAVED"], "situação");
  });
  await step("remota sem dizer os países: a página explica o que falta", async () => {
    equal(await register(`${SITE}/remota`), "1", "aviso");
    equal([await detail("Local"), await detail("Aceita pessoas de")], ["Remoto · países não informados", "Não informado pela empresa"], "lugar");
    await see("Restrição de país não informada");
    await see("A vaga é remota, mas não diz de quais países aceita candidatos.");
    await screen("remota");
  });
  await step("prazo que só diz o dia: no último, a vaga continua aberta, e a página mostra esse dia", async () => {
    equal(await register(`${SITE}/ultimo-dia`), "1", "aviso");
    equal([await detail("Publicada"), await detail("Inscrições até")], [`${longDate(at(-9, "12:00"))} (há 9 dias)`, longDate(at(0, "12:00"))], "datas");
    // A rodada das buscas encerra as vagas com o prazo vencido.
    equal((await fetch(`${base}/api/v1/tarefas/busca`, { headers: { authorization: `Bearer ${TEST_CRON_SECRET}` } })).status, 200, "rodada");
    await go("/oportunidades?aba=saved&fonte=link");
    await see("Estágio em Design");
    await screen("ultimo-dia");
  });
  await step("página só com o título: entra com ele, e a página pede o texto da vaga", async () => {
    equal(await register(`${SITE}/so-titulo`), "1", "aviso");
    await see("Esta vaga chegou sem a descrição");
    equal([await detail("Local"), await status("Auxiliar de Biblioteca | Escola Modelo")], ["Local não informado", ["SAVED"]], "lugar e situação");
    await go("/oportunidades?aba=saved&fonte=link");
    for (const title of [DEV, "Suporte Remoto Júnior", "Auxiliar de Biblioteca | Escola Modelo"]) await see(title);
    await screen("lista");
  });
}
