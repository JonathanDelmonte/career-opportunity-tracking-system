import { FAKE_KEYS } from "../../fake-ai.ts";
import { ageOf } from "../dates.ts";
import { downloaded, fileText } from "../support/files.mjs";

/** IA na página da vaga: configurar e autorizar, a análise com a conta da nota, o currículo e a carta conferidos com o perfil, a espera pelo provedor e o que vai para a IA. */
export const weight = 2;
export const linked = true;

/** As frases que a IA de mentira inventa (ai-answers.ts). */
const INVENTED = { resume: "Tenho 5 anos de experiência liderando equipes em Kubernetes.", letter: "Também liderei uma equipe de 10 pessoas em projetos de nuvem." };

export async function run({ page, step, go, see, gone, button, screen, equal, until, copied, services, db, world }) {
  const { profileId, resumeId } = world.ana;
  const job = `/oportunidades/${world.jobs.d1}`;
  const analysis = page.locator("#analise");
  const documents = page.locator("#documentos-ia");
  const ask = (name) => documents.getByRole("button", { name });
  const letters = documents.locator('a[href^="/cartas/"]');
  const master = () => db(`SELECT config, "updatedAt" FROM "Resume" WHERE id = $1`, resumeId);
  /** A nota do anel e a soma dos pontos de cada critério. */
  const score = async () => {
    const shown = Number(await analysis.getByRole("meter", { name: /^Compatibilidade/ }).getAttribute("aria-valuenow"));
    const points = (await analysis.getByText(/^[\d,]+ de [\d,]+ pontos$/).allInnerTexts()).map((text) => Number(text.split(" ")[0].replace(",", ".")));
    // Cada parcela aparece arredondada em uma casa.
    equal(Math.abs(points.reduce((a, b) => a + b, 0) - shown) <= 1, true, `a soma de ${points.join(" + ")} e a nota ${shown}`);
    return shown;
  };
  const before = await master();

  await step("sem provedor: a vaga leva à configuração, e nada pode ser pedido", async () => {
    await go(job);
    await see(analysis.getByText("Nenhum provedor de IA em uso"));
    await see(documents.getByText("Disponível depois de configurar a IA e autorizar o uso neste perfil (acima)."));
    for (const name of ["Gerar currículo para a vaga", "Gerar carta de apresentação", "Rascunhar resposta"]) equal(await ask(name).isDisabled(), true, `“${name}” desligado`);
    await screen("sem-provedor");
    await analysis.getByRole("link", { name: "Configurar provedores de IA" }).click();
    await page.fill("#ai-groq-key", FAKE_KEYS.groq);
    await page.locator("form").filter({ has: page.locator("#ai-groq-key") }).getByRole("button", { name: /^Salvar/ }).click();
    await see("Groq: chave aceita.");
  });
  await step("a autorização é pedida na própria vaga, com o que vai e o que nunca vai", async () => {
    const consents = () => db(`SELECT id FROM "Consent" WHERE kind = 'ai_processing' AND "profileId" = $1`, profileId);
    await go(job);
    for (const text of ["O que é enviado", "O que nunca é enviado", "data de nascimento e idade exata"]) await see(analysis.getByText(text));
    await button("Autorizar o uso de IA").click();
    await see("Marque a caixa para autorizar.");
    equal(await consents(), [], "autorizações sem marcar a caixa");
    await screen("autorizacao");
    await analysis.getByRole("checkbox").check();
    await button("Autorizar o uso de IA").click();
    await see(analysis.getByText(/^Ainda não analisada/));
    equal((await consents()).length, 1, "autorizações");
  });

  await step("a análise explica a nota, e o perfil corrige o que a IA diz a mais", async () => {
    await analysis.getByRole("button", { name: "Analisar com IA" }).click();
    await see(analysis.getByText("Como a nota foi calculada"));
    for (const text of ["A favor", "Contra", "Requisitos obrigatórios", "Requisitos desejáveis"]) await see(analysis.getByRole("heading", { name: new RegExp(`^${text}`) }));
    // A IA disse que a Ana usa Docker e Kubernetes todo dia: o perfil só tem Docker, ainda em estudo.
    const row = analysis.getByRole("listitem").filter({ hasText: "Docker e Kubernetes" }).filter({ hasText: "competência" });
    await see(row.getByText("Em estudo", { exact: true }));
    await see(row.getByText(/Kubernetes não aparece no perfil/));
    equal(await analysis.getByText("Docker e Kubernetes no dia a dia").count(), 0, "frase desmentida pelo perfil");
    await see(analysis.getByText(/Formação e idiomas contam nos critérios próprios/));
    await score();
    await screen("analise");
  });
  await step("currículo para a vaga: a frase inventada sai, e a comparação mostra o que mudou", async () => {
    await ask("Gerar currículo para a vaga").click();
    await documents.getByRole("link", { name: "Comparar" }).click();
    await see("Comparar com o original");
    await see("O verificador removeu 1 trecho sem base no perfil");
    const own = page.locator("section").filter({ has: page.getByRole("heading", { name: "Personalizado para a vaga" }) });
    equal([await page.getByText(INVENTED.resume).count(), await own.getByText(INVENTED.resume).count()], [1, 0], "frase inventada na página e no currículo");
    const marks = await own.getByText(/^(ajustado|texto ajustado|incluído|ordem ajustada|novo|reescrito|ordem ou grupos ajustados|só nesta versão)$/).count();
    await see(`${marks} diferenças marcadas na coluna da direita.`);
    await screen("comparar");
    equal(await master(), before, "currículo principal");
  });
  await step("o arquivo que vai para a empresa também sai sem ela", async () => {
    await page.getByRole("link", { name: "Abrir para editar e baixar" }).click();
    await see("Pessoa Desenvolvedora Full Stack Júnior — Nuvem Exemplo");
    const text = await fileText(await downloaded(page, () => page.getByRole("link", { name: "Baixar PDF", exact: true }).click()));
    const has = (part) => text.toLowerCase().includes(part.toLowerCase());
    equal([has("Ana Beatriz Teste"), has("Estagiária de Desenvolvimento Front-end"), has("Kubernetes")], [true, true, false], "nome, título da versão e frase inventada");
    await go("/curriculos");
    for (const title of ["Currículo principal", "Pessoa Desenvolvedora Full Stack Júnior — Nuvem Exemplo"]) await see(title);
  });

  await step("carta: sem a frase inventada, com uma assinatura só, que a IA não recebeu", async () => {
    await go(job);
    await ask("Gerar carta de apresentação").click();
    await letters.first().click();
    const body = await page.inputValue("#letter-body");
    equal([body.includes(INVENTED.letter), body.split("Ana Beatriz Teste").length - 1, body.trim().endsWith("Ana Beatriz Teste")], [false, 1, true], "frase inventada, assinaturas e fim da carta");
    await see("O verificador removeu 1 frase sem base no perfil:");
    await screen("carta");
  });
  await step("carta: editar, copiar o que está na tela e excluir com confirmação", async () => {
    const body = await page.inputValue("#letter-body");
    await page.fill("#letter-body", "");
    await button("Salvar", { exact: true }).click();
    await see("A carta está vazia.");
    await page.fill("#letter-body", body.replace("Atenciosamente", "Um abraço"));
    await button("Salvar", { exact: true }).click();
    await see("Carta salva.");
    await see(/editada depois de gerada/);
    await button("Copiar texto").click();
    equal((await copied()).includes("Um abraço"), true, "texto copiado");
    await go("/cartas");
    await see(page.locator("main li").filter({ hasText: "Nuvem Exemplo" }).getByText("Editada", { exact: true }));
    await screen("cartas");
    await page.locator("main li a").filter({ hasText: "Nuvem Exemplo" }).click();
    await button("Excluir carta").click();
    await button("Excluir a carta").click();
    await see("Carta excluída.");
  });

  await step("provedor fora do ar: o pedido espera na fila, e dá para cancelar", async () => {
    await services("ai", { trouble: { provider: "groq", kind: "down" } });
    await go(job);
    await ask("Gerar carta de apresentação").click();
    await see(documents.getByText(/^Carta de apresentação: na fila, nova tentativa/));
    await screen("fila");
    await ask("Cancelar").click();
    await see(documents.getByText(/^Carta de apresentação: cancelada/));
    equal(await letters.count(), 0, "cartas");
  });
  await step("de volta ao ar: “Tentar agora” termina o pedido", async () => {
    await ask("Gerar carta de apresentação").click();
    await see(documents.getByText(/^Carta de apresentação: na fila, nova tentativa/));
    await services("ai", { trouble: { provider: "groq", kind: null } });
    await ask("Tentar agora").click();
    await see(letters.first());
  });

  await step("o perfil mudou: a análise avisa, e a nova nota acompanha", async () => {
    await go(job);
    const first = await score();
    await db(`DELETE FROM "Skill" WHERE name = 'Node.js' AND "profileId" = $1`, profileId);
    await db(`UPDATE "Project" SET technologies = '{React}', description = 'Aplicação web para organizar listas de estudo.', highlights = '{}' WHERE name = 'Farolete' AND "profileId" = $1`, profileId);
    await go(job);
    await see(analysis.getByText("Análise desatualizada"));
    await analysis.getByRole("button", { name: "Analisar de novo" }).click();
    await gone(analysis.getByText("Análise desatualizada"));
    equal((await score()) < first, true, "nota menor sem Node.js");
    await see(analysis.getByRole("listitem").filter({ hasText: "Conhecimento de Node.js para APIs" }).getByText("Não atende", { exact: true }));
  });

  await step("vaga em inglês: os documentos já vêm nesse idioma, e a nota compara o nível", async () => {
    await db(`UPDATE "Opportunity" SET title = 'Junior Web Developer', language = 'en', description = 'We are looking for a junior web developer. You will work with React and TypeScript. Advanced English is required.' WHERE id = (SELECT "opportunityId" FROM "OpportunityMatch" WHERE id = $1)`, world.jobs.d2);
    await go(`/oportunidades/${world.jobs.d2}`);
    for (const name of ["tailored-lang", "letter-lang", "answer-lang"]) equal(await page.inputValue(`#${name}-${world.jobs.d2}`), "en", `idioma em ${name}`);
    await analysis.getByRole("button", { name: "Analisar com IA" }).click();
    await see(analysis.getByRole("listitem").filter({ hasText: "Advanced English" }).getByText("Atende em parte", { exact: true }));
    await see(analysis.getByText("Inglês: pede avançado; perfil B1"));
    await score();
    await screen("analise-em-ingles");
  });
  await step("a lista por nota começa pela maior, e as atividades contam o que foi pedido", async () => {
    await go("/oportunidades?aba=all&ordem=nota");
    const scores = (await page.locator("main").getByText(/^\d+%$/).allInnerTexts()).map(parseFloat);
    equal([scores.length > 5, scores.join()], [true, scores.toSorted((a, b) => b - a).join()], "notas na ordem");
    await go("/atividades");
    for (const text of [/^Tarefa de IA pedida · análise de compatibilidade/i, /^Tarefa de IA pedida · carta de apresentação/i, "Tarefa de IA cancelada", "Carta de apresentação editada", "Carta de apresentação excluída"]) await see(text);
  });
  await step("para a IA vai só o que a autorização diz, sem nenhum dado pessoal", async () => {
    const calls = await until(async () => (await services("state")).ai.filter((c) => c.prompt), "pedidos à IA");
    equal(calls.every((c) => c.prompt.includes("React")), true, "o perfil profissional nos pedidos");
    for (const data of ["Ana Beatriz", "ana@example.com", "98888-0000", "2001-04-12", "12/04/2001", `${ageOf("2001-04-12")} anos`, "São Paulo", "ana-teste-farol", "Brasileira"]) equal(calls.filter((c) => c.prompt.includes(data)).length, 0, `“${data}” enviado à IA`);
    equal([...new Set(calls.map((c) => c.agent))], ["Farol/0.2 (busca de vagas)"], "como o Farol se identifica");
    equal(calls.every((c) => c.format?.json_schema?.strict === true), true, "resposta no formato estrito");
  });
}
