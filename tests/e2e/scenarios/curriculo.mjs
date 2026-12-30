/** O currículo: montado com os dados do perfil, ajustado só onde a pessoa quer, baixado em PDF e em Word. */
import { ageOf } from "../dates.ts";
import { downloaded, fileText } from "../support/files.mjs";

/** Do perfil da Ana: precisa sair em qualquer formato. */
const FACTS = ["Ana Beatriz Teste", "(11) 98888-0000", "Estagiária de Desenvolvimento", "Empresa Exemplo Ltda", "Criei componentes reutilizáveis de formulário em React", "Monitora de Informática", "Farolete", "Universidade Exemplo", "Bacharelado"];
/** Nascimento, idade e nacionalidade ficam de fora até a pessoa ligar. */
const PRIVATE = ["2001", "anos", "Brasileira"];

export async function run({ page, context, step, go, see, button, screen, equal, expected, openAs, base, mobile, world }) {
  const editor = `/curriculos/${world.ana.resumeId}`;
  const preview = page.getByRole("region", { name: "Prévia", exact: true });
  const versions = page.getByRole("dialog", { name: "Versões" });
  /** No celular, ajustar e ver a prévia são duas abas. */
  const view = async (name) => mobile && page.getByRole("tab", { name, exact: true }).click();
  const tab = async (name) => {
    await view("Ajustar");
    await page.getByRole("tab", { name, exact: true }).click();
  };
  /** O modelo escreve o nome e os títulos em maiúsculas: aqui, isso não conta como diferença. */
  const compare = (text, wanted, unwanted) => {
    const has = (part) => text.toLowerCase().includes(part.toLowerCase());
    equal({ faltam: wanted.filter((p) => !has(p)), sobram: unwanted.filter(has) }, { faltam: [], sobram: [] }, "conteúdo do arquivo");
  };
  const pdf = () => downloaded(page, () => page.getByRole("link", { name: "Baixar PDF", exact: true }).click());

  await step("baixar pelo painel: ele deixa de dizer que o currículo ainda não foi baixado", async () => {
    const main = page.getByRole("listitem").filter({ has: page.getByText("Principal", { exact: true }) });
    await go("/painel");
    await see(main.getByText(/ainda não baixado/));
    const file = await downloaded(page, () => main.getByRole("link", { name: "PDF" }).click());
    equal(file.name, "Curriculo-Ana-Beatriz-Teste-pt-BR.pdf", "arquivo");
    await see(main.getByText(/ · baixado (agora|há)/));
  });
  await step("a lista mostra o principal, que não pode ser excluído", async () => {
    await go("/curriculos");
    await see("Principal");
    await button(/^Mais opções de /).first().click();
    await see(button("Duplicar"));
    equal(await button("Excluir").count(), 0, "opção de excluir o principal");
    await page.keyboard.press("Escape");
    await screen("curriculos");
  });
  await step("o PDF traz o perfil, sem os dados que costumam ficar de fora", async () => {
    const file = await downloaded(page, () => page.getByRole("link", { name: /^Baixar PDF de / }).first().click());
    equal([file.name, file.data.subarray(0, 5).toString()], ["Curriculo-Ana-Beatriz-Teste-pt-BR.pdf", "%PDF-"], "arquivo");
    const text = await fileText(file);
    compare(text, FACTS, PRIVATE);
    // O que ainda está sendo estudado aparece com esse nome, e não como algo que a pessoa já domina.
    equal(/Em desenvolvimento:? [^.]*Python[^.]*Docker/.test(text), true, "Python e Docker em desenvolvimento");
  });
  await step("o Word traz o mesmo conteúdo", async () => {
    await go(editor);
    const file = await downloaded(page, () => page.getByRole("link", { name: "Baixar em Word" }).click());
    equal(file.name, "Curriculo-Ana-Beatriz-Teste-pt-BR.docx", "nome");
    compare(await fileText(file), FACTS, PRIVATE);
  });

  await step("esconder uma seção e mudar o título vale só neste currículo, e a prévia acompanha", async () => {
    await tab("Seções");
    await page.getByRole("switch", { name: "Mostrar Projetos no currículo" }).click();
    await tab("Textos");
    await button("Mudar só aqui").first().click();
    equal(await page.inputValue("#ed-headline"), "Desenvolvedora em formação", "texto que vem do perfil");
    await page.fill("#ed-headline", "Front-end em formação");
    await screen("curriculo-textos");
    await tab("Contato");
    await page.getByRole("switch", { name: /^Idade/ }).click();
    await view("Prévia");
    await see(preview.getByText("Front-end em formação"));
    equal(await preview.getByText("Farolete").count(), 0, "projeto escondido na prévia");
    await see("Alterações não salvas");
    await screen("curriculo-previa");
  });
  await step("baixar salva antes, e o arquivo sai como está na tela", async () => {
    // A primeira versão nasceu com a candidatura; os arquivos baixados até aqui eram iguais a ela.
    await see(button("Versões (1)"));
    const text = await fileText(await pdf());
    await see("Currículo salvo.");
    await see(button("Versões (2)"));
    compare(text, ["Front-end em formação", `${ageOf("2001-04-12")} anos`, ...FACTS.slice(0, 6)], ["Farolete", "2001", "Desenvolvedora em formação"]);
  });
  await step("o arquivo baixado virou uma versão, e guardar só dá nome a ela", async () => {
    await button(/^Versões/).click();
    await see(versions.getByText("PDF baixado"));
    await see(versions.getByText("Usado em candidatura"));
    equal(await versions.getByRole("listitem").count(), 2, "versões");
    await versions.getByLabel("Guardar como está agora").fill("Enviado à Escola Modelo");
    await versions.getByRole("button", { name: "Guardar", exact: true }).click();
    await see("Versão 2 guardada.");
    await see(versions.getByRole("listitem").getByText("Enviado à Escola Modelo"));
    equal(await versions.getByRole("listitem").count(), 2, "versões depois de guardar");
    await screen("versoes", false);
  });
  await step("a primeira versão continua como era, e dá para voltar a ela", async () => {
    await versions.getByRole("link", { name: /Versão 1 ·/ }).click();
    await page.waitForURL(/\/versoes\//);
    await see(page.locator("main").getByText("Farolete").first());
    await screen("versao-antiga");
    await button("Voltar a esta versão").click();
    await see("O currículo voltou a essa versão. Os dados continuam os do perfil de hoje.");
    await view("Prévia");
    await see(preview.getByText("Farolete").first());
    equal(await preview.getByText("Front-end em formação").count(), 0, "título que valia só na outra versão");
  });

  await step("mudou no perfil, muda no currículo", async () => {
    await go(`/perfis/${world.ana.profileId}/dados`);
    await page.fill("#headline", "Estudante de Ciência da Computação");
    await button("Salvar").click();
    await see("Dados pessoais salvos.");
    await go(editor);
    await view("Prévia");
    await see(preview.getByText("Estudante de Ciência da Computação"));
  });
  await step("abrir o PDF mostra o arquivo em outra aba, e a versão dele aparece na hora", async () => {
    await see(button("Versões (2)"));
    const opened = context.waitForEvent("response", (r) => /export\?.*inline=1/.test(r.url()));
    await button("Abrir o PDF").click();
    const response = await opened;
    equal([response.status(), response.headers()["content-type"], response.headers()["content-disposition"].split(";")[0]], [200, "application/pdf", "inline"], "resposta");
    await see(button("Versões (3)"));
  });
  await step("sem conseguir registrar a versão antes, o arquivo baixa do mesmo jeito", async () => {
    expected(/Failed to (fetch|load)|ERR_FAILED/);
    const lost = (route) => (route.request().method() === "POST" ? route.abort() : route.continue());
    await page.route("**/*", lost);
    const file = await pdf();
    await page.unroute("**/*", lost);
    compare(await fileText(file), ["Estudante de Ciência da Computação"], []);
  });
  await step("outro currículo, em inglês: os títulos mudam de idioma, e dá para excluir", async () => {
    await go("/curriculos");
    await button("Novo currículo").first().click();
    const drawer = page.getByRole("dialog", { name: "Novo currículo" });
    await drawer.getByRole("radio", { name: "Inglês" }).click();
    await see(/O que não tiver tradução no perfil sai em português/);
    await drawer.getByLabel("Área ou vaga").fill("Front-end");
    await screen("novo-curriculo", false);
    await drawer.getByRole("button", { name: "Criar currículo" }).click();
    await page.waitForURL((u) => /^\/curriculos\/\w+$/.test(u.pathname) && u.pathname !== editor);
    await view("Prévia");
    await see(preview.getByText("Education", { exact: true }));
    const file = await pdf();
    equal(file.name, "Curriculo-Ana-Beatriz-Teste-en.pdf", "nome");
    compare(await fileText(file), ["Currently learning"], ["Em desenvolvimento"]);
    await button(/^Mais opções de /).click();
    await button("Excluir").click();
    await see(/As versões guardadas dele somem junto/);
    await button("Excluir").last().click();
    await see("Currículo excluído.");
  });
  await step("o currículo de uma conta não abre em outra", async () => {
    const caio = await openAs("caio");
    expected(/^404 em |404 \(Not Found\)/);
    await caio.go(editor);
    await caio.see("Isto não está mais aqui");
    const response = await fetch(`${base}/api/v1/resumes/${world.ana.resumeId}/export?format=pdf`, { headers: { cookie: `__Host-farol_session=${world.caio.session}` } });
    equal(response.status, 404, "arquivo de outra conta");
  });
}
