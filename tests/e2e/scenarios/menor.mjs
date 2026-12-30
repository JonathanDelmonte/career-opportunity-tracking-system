/**
 * O perfil de uma pessoa menor de idade, sem a autorização do responsável: cada tela diz o que fica
 * parado, e o painel leva até o registro, que libera o que esperava por ele.
 */
export const as = "caio";

const MISSING = "Falta a autorização do responsável";
const REGISTER = "Registrar a autorização do responsável";

export async function run({ page, step, go, see, gone, button, screen, equal, prepare }) {
  const { match, application } = await prepare("minorJob");
  const screens = {
    limites: ["/configuracoes/automacao", MISSING],
    automatico: ["/configuracoes/automacao?aba=automatico", MISSING],
    extensao: ["/configuracoes/integracoes/extensao", MISSING],
    gmail: ["/configuracoes/integracoes/gmail", MISSING],
    alertas: ["/configuracoes/integracoes/alertas", MISSING],
    agenda: ["/configuracoes/integracoes/agenda/google", MISSING],
    operacao: ["/operacoes/nova", MISSING],
    candidaturas: ["/candidaturas", "Escolha o currículo"],
    numeros: ["/candidaturas?ver=numeros", "Em preparação"],
    candidatura: [`/candidaturas/${application}`, MISSING],
    vaga: [`/oportunidades/${match}`, MISSING],
    painel: ["/painel", "16 anos"],
  };
  for (const [name, [path, text]] of Object.entries(screens))
    await step(`tela ${name}`, async () => {
      await go(path);
      await see(text);
      await screen(name);
    });

  await step("a autorização é o primeiro próximo passo do painel e leva ao registro", async () => {
    await go("/painel");
    const steps = page.locator("section").filter({ has: page.getByRole("heading", { name: "Próximos passos" }) }).locator("ol > li");
    equal((await steps.first().innerText()).split("\n")[0], REGISTER, "o primeiro passo");
    await steps.first().getByRole("link").click();
    await page.waitForURL(/\/perfis\/\w+\/dados#responsavel$/);
    await see(page.getByRole("heading", { name: "Responsável legal" }));
  });

  await step("na página do perfil, o aviso aparece uma vez só", async () => {
    await go(new URL(page.url()).pathname.replace(/\/dados$/, ""));
    await see(MISSING);
    equal(await page.getByRole("link", { name: /autorização/i }).count(), 1, "caminhos para o registro");
    await screen("perfil");
  });

  await step("registrada a autorização, o passo sai do painel e as telas deixam de avisar", async () => {
    await page.getByRole("link", { name: "Registrar autorização" }).click();
    await page.getByLabel("Nome do responsável").fill("Responsável Teste");
    await page.getByLabel(/Declaro ser o responsável legal/).check();
    await button("Registrar autorização").click();
    await see("Responsável Teste autorizou em");
    await go("/painel");
    await see("Próximos passos");
    await gone(REGISTER);
    await go("/configuracoes/integracoes/extensao");
    await see("A extensão ainda não está neste navegador");
    await gone(MISSING);
  });
}
