/** Lista de vagas: busca, filtros por tipo, área e lugar, a página de cada tipo e os gráficos das vagas encontradas. */
export const weight = 2;

const job = (category, area, workMode, countries, amount, operation = false) => ({ category, area, workMode, countryCodes: countries ? countries.split(" ") : [], amount, operation });
/** Vagas de vários tipos, áreas e países, e mais 14 países com uma cada. */
const ROWS = [
  job("EMPLOYMENT", "SOFTWARE", "ONSITE", "BR", 24, true), job("EMPLOYMENT", "SALES", "HYBRID", "BR", 9), job("INTERNSHIP", "MARKETING", "ONSITE", "BR", 7), job("INTERNSHIP", "SOFTWARE", "ONSITE", "PT", 3, true),
  job("TRAINEE", "FINANCE", "HYBRID", "BR", 4), job("APPRENTICESHIP", "MANAGEMENT", "ONSITE", "BR", 5, true), job("EMPLOYMENT", "SERVICES", "ONSITE", "PT", 6), job("EMPLOYMENT", "HEALTH", "ONSITE", "DE", 5),
  job("VOLUNTEER", "EDUCATION", "ONSITE", "BR", 2), job("FREELANCE_PJ", "DESIGN", "REMOTE", "", 8, true), job("EMPLOYMENT", "SUPPORT", "REMOTE", "BR", 11), job("EMPLOYMENT", "OTHER", "ONSITE", "", 3), job("EMPLOYMENT", "LOGISTICS", "ONSITE", "BR PT", 1),
  ..."IE NL ES FR GB CA US AU NZ JP CH AT BE LU".split(" ").map((code, i) => job("EMPLOYMENT", ["ENGINEERING", "HR", "LEGAL", "AGRO", "DATA", "IT", "PRODUCT"][i % 7], "ONSITE", code, 1)),
];

export async function run(tools) {
  const { page, step, go, see, button, screen, equal, mobile, prepare, openAs, db, base, world } = tools;
  await prepare("jobs", { rows: ROWS });
  const operation = world.operations.jobs;
  const TEXT = "Vaga fictícia 1";
  const link = (name) => page.getByRole("link", { name, exact: true });
  const chips = () => page.getByRole("list", { name: "Filtros em vigor" }).getByRole("link", { name: /^Tirar/ }).allInnerTexts();
  const number = (text) => Number(/([\d.]+)\D*$/.exec(text)[1].replaceAll(".", ""));
  const total = async () => number(await page.getByText(/^[\d.]+ vagas?$/).first().innerText());
  /** Quantas vagas do perfil cumprem uma condição, direto no banco. */
  const count = async (where) => (await db(`SELECT count(*)::int AS n FROM "OpportunityMatch" m JOIN "Opportunity" o ON o.id = m."opportunityId" WHERE m."profileId" = $1 AND ${where}`, world.ana.profileId))[0].n;
  const active = `m.status IN ('NEW', 'SAVED')`;
  const openFilters = () => page.locator("summary", { hasText: "Filtros" }).click();
  const options = (title) => page.getByRole("group", { name: title, exact: true }).last();
  const apply = async (url) => {
    await button("Aplicar filtros").click();
    await page.waitForURL(url);
  };
  const charts = page.locator("section.surface", { has: page.getByRole("heading", { name: "Vagas encontradas" }) });

  await step("o menu leva a cada lista, e a página aberta fica marcada", async () => {
    await go("/painel");
    for (const [name, title = name] of [["Todas as oportunidades"], ["Empregos"], ["Estágios"], ["Programas de formação"], ["Internacionais", "Oportunidades internacionais"]]) {
      if (mobile) await button(/menu/i).first().click();
      const menu = page.getByRole("navigation", { name: "Navegação principal" }).last();
      await menu.getByRole("link", { name, exact: true }).click();
      await see(page.getByRole("heading", { level: 1, name: title, exact: true }));
      if (!mobile) equal(await menu.locator("a[aria-current=page]").innerText(), name, "marcada");
      await screen(`lista-${name.split(" ")[0].toLowerCase()}`);
    }
  });
  await step("a busca por texto mantém os outros filtros, e sai pela etiqueta dela", async () => {
    const box = page.getByRole("searchbox", { name: "Cargo ou empresa" });
    await go("/oportunidades?aba=all&lugar=BR");
    await box.fill(TEXT);
    await page.keyboard.press("Enter");
    await page.waitForURL(/q=/);
    equal(new URL(page.url()).searchParams.get("lugar"), "BR", "lugar");
    equal(await chips(), [`“${TEXT}”`, "No Brasil"], "filtros");
    equal(await total(), await count(`${active} AND o.title ILIKE '%${TEXT}%' AND 'BR' = ANY(o."countryCodes") AND o."workMode" IS DISTINCT FROM 'REMOTE'`), "total");
    await link(`Tirar o filtro “${TEXT}”`).click();
    await page.waitForURL((u) => !u.searchParams.has("q"));
    equal(await box.inputValue(), "", "campo limpo");
  });
  await step("filtros por tipo, área e lugar somam", async () => {
    await go("/oportunidades?aba=all&ordem=nota");
    await openFilters();
    await screen("filtros");
    await options("Tipo").getByRole("button", { name: /^Empregos/ }).click();
    for (const name of [/^Saúde/, /^Comércio/]) await options("Área").getByRole("button", { name }).click();
    await page.selectOption("#l-place", "exterior");
    await apply(/lugar=exterior/);
    const address = Object.fromEntries(new URL(page.url()).searchParams);
    equal([address.aba, address.ordem, address.tipo, address.area], ["all", "nota", "empregos", "saude;comercio"], "endereço");
    equal(await chips(), ["Empregos", "Saúde e cuidados", "Comércio e serviços", "Fora do Brasil"], "filtros");
    equal([await total(), await page.locator("details[open]").count()], [11, 0], "total e filtros abertos");
    await screen("filtrada");
    await link("Tirar o filtro Saúde e cuidados").click();
    await page.waitForURL(/area=comercio/);
    equal(await total(), 6, "sem saúde");
    await link("Limpar").click();
    await page.waitForURL((u) => u.search === "?aba=all&ordem=nota");
  });
  await step("filtro que não acha nada diz quantas há sem ele", async () => {
    await go("/oportunidades?aba=all&tipo=voluntariado&lugar=JP");
    await see("Nenhuma vaga com estes filtros");
    await see(/Sem eles, esta lista tem \d+ vagas\./);
    await screen("nada");
    await link("Tirar os filtros").click();
    await page.waitForURL(/\/oportunidades\?aba=all$/);
  });
  await step("Internacionais: escolher um país fica na página, e o filtro dela não vira etiqueta", async () => {
    const abroad = `m.status = 'NEW' AND o."workMode" IS DISTINCT FROM 'REMOTE' AND cardinality(o."countryCodes") > 0 AND NOT 'BR' = ANY(o."countryCodes")`;
    await go("/oportunidades/categoria/internacionais");
    equal([await chips(), await total()], [[], await count(abroad)], "etiquetas e total");
    await openFilters();
    equal(await page.locator("#l-place optgroup").count(), 0, "grupos na lista de países");
    await screen("internacionais");
    await page.selectOption("#l-place", "DE");
    await apply(/internacionais\?lugar=DE/);
    equal([await chips(), await total()], [["Alemanha"], await count(`${abroad} AND 'DE' = ANY(o."countryCodes")`)], "etiquetas e total na Alemanha");
    equal(await link("Pesquisar no exterior").getAttribute("href"), "/oportunidades/pesquisa?modo=presencial%3Bhibrido&fora=BR", "pesquisa");
  });
  await step("Estágios: o tipo não está nos filtros, e a pesquisa já leva o contrato", async () => {
    await go("/oportunidades/categoria/estagios?aba=all");
    equal(await total(), await count(`${active} AND o.category = 'INTERNSHIP'`), "total");
    await openFilters();
    equal(await page.locator("#l-kinds").count(), 0, "filtro de tipo");
    await link("Pesquisar estágios").click();
    await page.waitForURL(/pesquisa\?tipo=estagio/);
    equal(await chips(), ["Estágio"], "filtro da pesquisa");
  });
  await step("Ver gráficos: cada linha abre as vagas dela", async () => {
    await go("/oportunidades");
    await link("Ver gráficos").click();
    await page.waitForURL(/candidaturas\?ver=numeros/);
    for (const more of await charts.locator("details summary").all()) await more.click();
    await charts.scrollIntoViewIfNeeded();
    await screen("graficos");
    const rows = await charts.locator("li a").evaluateAll((list) => list.map((a) => [a.getAttribute("href"), a.innerText]));
    for (const [href, text] of rows.filter((_, i) => i % 5 === 0)) {
      await go(href);
      equal(await total(), number(text), text.replace(/\s+/g, " "));
    }
  });
  await step("os gráficos por operação contam só as dela", async () => {
    const field = page.locator("select[name=operacao]");
    await go("/candidaturas?ver=numeros");
    if (mobile) await button(/^Filtros/).click();
    equal((await field.locator("option").allInnerTexts()).some((name) => /Eventos|Workshops/.test(name)), false, "operações de eventos na lista");
    await field.selectOption(operation);
    await button("Filtrar").click();
    await page.waitForURL(/operacao=/);
    const row = charts.locator("li a").first();
    const [href, text] = [await row.getAttribute("href"), await row.innerText()];
    equal(href.includes(`operacao=${operation}`), true, "endereço com a operação");
    await go(href);
    equal([await total(), (await chips()).includes("Desenvolvimento web")], [number(text), true], "total e etiqueta da operação");
  });
  await step("sem JavaScript, a busca e os filtros também funcionam", async () => {
    const plain = await openAs("ana", { javaScriptEnabled: false });
    await plain.page.goto(`${base}/oportunidades?aba=all&tipo=estagios`);
    await plain.page.locator("summary", { hasText: "Filtros" }).click();
    await plain.page.selectOption("#l-place", "PT");
    await plain.button("Aplicar filtros").click();
    await plain.page.waitForURL(/lugar=PT/);
    equal([...new URL(plain.page.url()).searchParams].filter(([, value]) => value).map((pair) => pair.join("=")).sort(), ["aba=all", "lugar=PT", "tipo=estagios"], "endereço");
    equal(await plain.page.getByText(/^[\d.]+ vagas?$/).first().innerText(), "3 vagas", "total");
  });
}
