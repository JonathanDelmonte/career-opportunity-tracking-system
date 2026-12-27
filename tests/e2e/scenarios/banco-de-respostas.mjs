/** Banco de respostas: escrever à mão, rascunhar com a IA, o que nunca vai para ela e o que o banco faz por um formulário de verdade. */
export const linked = true;

const EDITOR = "Qual é o seu editor de código preferido?";
const REACT = "Conte sobre sua experiência com React.";
const SALARY = "Qual a sua pretensão salarial?";
const ATTRACTS = "O que mais te atrai nesta vaga?";
/** O formulário da vaga na API pública do Greenhouse. */
const FORM = {
  url: "https://boards-api.greenhouse.io/v1/boards/nuvemexemplo/jobs/1004?questions=true",
  page: {
    body: {
      questions: [
        ["Email", "input_text"],
        [EDITOR, "input_text"],
        [REACT, "textarea"],
        [ATTRACTS, "textarea"],
        [SALARY, "input_text"],
      ].map(([label, type], i) => ({ label, required: true, fields: [{ name: `question_${i}`, type }] })),
      demographic_questions: { questions: [{ id: 1, label: "Como você se identifica em relação à raça/cor?", type: "multi_value_single_select", answer_options: [{ label: "Parda" }, { label: "Prefiro não dizer" }] }] },
    },
  },
};

export async function run({ page, step, go, see, gone, button, screen, equal, until, copied, services, prepare, db, world }) {
  const { profileId } = world.ana;
  const job = `/oportunidades/${world.jobs.d1}`;
  const action = (name) => button(name, { exact: true });
  /** Uma parte recolhida: o título sempre à vista e o conteúdo depois do clique. */
  const item = (title) => page.locator("details").filter({ has: page.locator("summary", { hasText: title }) });
  const open = async (title) => {
    if (!(await item(title).evaluate((e) => e.open))) await item(title).locator("summary").click();
  };
  const draft = async (question, id = profileId) => {
    await page.fill(`#answer-q-${id}`, question);
    await action("Rascunhar resposta").click();
  };
  const prompts = async () => (await services("state")).ai.filter((c) => c.prompt).map((c) => c.prompt);

  await step("sem IA: a página leva à configuração, e dá para escrever à mão", async () => {
    await go("/respostas");
    for (const text of ["Nenhuma resposta guardada", "Dá para começar de graça com o Groq."]) await see(text);
    await see(page.locator("main").getByRole("link", { name: "Configurar", exact: true }));
    await open("Escrever uma resposta");
    await action("Adicionar ao banco").click();
    await see("Escreva a pergunta.");
    await page.fill("#answer-question-new", EDITOR);
    await action("Adicionar ao banco").click();
    await see("Escreva a resposta.");
    equal(await page.inputValue("#answer-question-new"), EDITOR, "pergunta mantida");
    await screen("escrever");
    await page.fill("#answer-text-new", "VS Code");
    await action("Adicionar ao banco").click();
    for (const text of ["Resposta salva.", "1 resposta", /^Escrita por você · Português \(Brasil\)/]) await see(text);
    equal(await page.inputValue("#answer-text-new"), "", "formulário limpo para a próxima");
  });
  await step("pergunta sobre dado sensível: recusada antes de chegar à IA", async () => {
    await prepare("ai");
    await go("/respostas");
    await draft("Qual é a sua cor ou raça?");
    await see(/^Esta pergunta trata de raça, cor ou etnia\. O Farol não envia esse tipo de pergunta para a IA/);
    equal(await page.inputValue(`#answer-q-${profileId}`), "Qual é a sua cor ou raça?", "pergunta mantida");
    await screen("sensivel");
    equal(await prompts(), [], "pedidos à IA");
  });
  await step("rascunho: a frase sem base no perfil sai, e a pessoa revisa", async () => {
    await draft(REACT);
    await see(item(REACT).getByText(/^Rascunho da IA .* falta revisar e salvar/));
    await open(REACT);
    const text = await item(REACT).getByLabel("Resposta", { exact: true }).inputValue();
    equal([text.includes("componentes reutilizáveis"), text.includes("AWS")], [true, false], "frase do perfil e frase inventada");
    await see(item(REACT).getByText("1 frase removida por não ter base no perfil."));
    await screen("rascunho");
    await item(REACT).getByLabel("Resposta", { exact: true }).fill(`${text} Gosto de cuidar da acessibilidade.`);
    await item(REACT).getByRole("button", { name: "Copiar resposta" }).click();
    equal((await copied()).endsWith("Gosto de cuidar da acessibilidade."), true, "texto copiado");
    await item(REACT).getByRole("button", { name: "Salvar", exact: true }).click();
    await see(item(REACT).getByText(/ · revisada por você$/));
  });
  await step("na página da vaga: a resposta que depende da pessoa diz o que falta", async () => {
    await go(job);
    await draft(SALARY, world.jobs.d1);
    await see(`Último rascunho: ${SALARY}`);
    await page.getByRole("link", { name: "Revisar e editar no banco de respostas" }).click();
    await see(item(SALARY).getByText(/precisa de informação sua$/));
    await open(SALARY);
    await see(item(SALARY).getByText("Complete com informação sua"));
    await see(item(SALARY).getByRole("listitem").filter({ hasText: "Pretensão salarial" }));
    await screen("falta-informacao");
    equal((await prompts()).at(-1).includes("Nuvem Exemplo"), true, "a vaga no pedido");
  });

  await step("candidatura: o formulário chega com o que já está no banco, e a IA só rascunha o que falta", async () => {
    await services("web", FORM);
    await go(job);
    await action("Candidatar-se").first().click();
    await page.waitForURL(/\/candidaturas\/\w+/);
    // O Farol lê o formulário logo depois de abrir a página.
    const application = new URL(page.url()).pathname;
    await until(async () => (await db(`SELECT id FROM "Application" WHERE id = $1 AND "questionsAt" IS NOT NULL`, application.split("/").at(-1))).length, "leitura do formulário");
    await go(application);
    const answer = (question) => page.locator("main li").filter({ hasText: question });
    await see(answer(ATTRACTS).getByText(/^Rascunho da IA\..* 1 frase saiu por não ter base no perfil\.$/));
    await see(answer(REACT).getByText("Do banco de respostas. Confira se serve para esta vaga."));
    const groups = await page.locator("main details summary").filter({ hasText: /Faltam as suas respostas|Para conferir|Prontas|Só na página/ }).allInnerTexts();
    equal(groups.map((text) => text.replace(/[›\s]+/g, " ").trim()), ["Faltam as suas respostas 1", "Para conferir 2", "Prontas 1", "Só na página do formulário 1"], "perguntas por situação");
    await screen("formulario");
    const [last] = (await prompts()).slice(-1);
    equal([last.includes(ATTRACTS), last.includes(EDITOR), last.includes("Como você se identifica")], [true, false, false], "perguntas enviadas à IA");
  });
  await step("excluir pede confirmação, e as atividades contam", async () => {
    await go("/respostas");
    await open(EDITOR);
    await item(EDITOR).getByRole("button", { name: "Excluir", exact: true }).click();
    await item(EDITOR).getByRole("button", { name: "Excluir a resposta" }).click();
    await gone(item(EDITOR));
    await see("2 respostas");
    await go("/atividades");
    for (const text of ["Resposta adicionada ao banco", "Resposta do banco editada", "Resposta removida do banco"]) await see(text);
  });
}
