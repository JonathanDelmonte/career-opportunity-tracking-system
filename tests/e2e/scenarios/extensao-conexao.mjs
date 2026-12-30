import { openExtension } from "../support/extension.mjs";

/** Conectar a extensão pela página do Farol, com aviso de versão nova, revogar, e o caminho de quem ainda não a instalou. */
export const sizes = ["desktop"];
export const weight = 3;

const SETTINGS = "/configuracoes/integracoes/extensao";

export async function run(tools) {
  const { page: plain, step, go, see, button, screen, equal, expected, world, base } = tools;
  const extension = await openExtension(tools, { version: "1.0.0" });
  const { welcome: page } = extension;
  const connected = "Este navegador está conectado ao perfil Ana Beatriz Teste";
  const shown = async (panel) => (await panel.locator("body").innerText()).includes("Ana Beatriz Teste");
  let panel;

  await step("instalada, ela abre a página de conectar, que a reconhece", async () => {
    // Este navegador ainda não entrou no Farol: a página pede para entrar e depois volta para lá.
    equal(new URL(page.url()).searchParams.get("next"), SETTINGS, "destino depois de entrar");
    await extension.context.addCookies(await tools.context.cookies());
    await page.goto(base + SETTINGS, { waitUntil: "networkidle" });
    await page.getByText("Extensão instalada neste navegador").waitFor();
  });
  await step("com um pacote antigo, a página oferece o novo", async () => {
    await page.getByText(/Há uma versão nova da extensão \(1\.\d+\.\d+\)/).waitFor();
  });
  await step("conecta sem copiar código", async () => {
    await page.getByRole("button", { name: "Conectar este navegador" }).click();
    await page.getByText(connected).waitFor();
  });
  await step("continua conectada depois de recarregar", async () => {
    await page.reload({ waitUntil: "networkidle" });
    await page.getByText(connected).waitFor();
  });
  await step("o painel mostra o perfil", async () => {
    panel = await extension.panelTab();
    await panel.getByRole("button", { name: "Desconectar" }).waitFor();
    equal(await shown(panel), true, "nome no painel");
  });
  await step("o painel e a lista de Integrações também avisam da versão nova", async () => {
    await panel.getByText("Há uma versão nova da extensão.").waitFor();
    equal(await panel.getByRole("link", { name: "Atualizar" }).getAttribute("href"), base + SETTINGS, "destino do aviso");
    await go("/configuracoes/integracoes");
    await see("Há uma versão nova");
  });
  await step("código revogado: a extensão pede para conectar de novo", async () => {
    expected(/401/);
    await page.bringToFront();
    // A lista vai da conexão mais antiga à mais nova: a deste navegador é a última.
    await page.getByRole("button", { name: "Desconectar" }).last().click();
    const confirm = page.getByRole("button", { name: "Confirmar: o código deixa de valer" });
    await confirm.click();
    await confirm.waitFor({ state: "hidden" });
    equal(await page.getByRole("button", { name: "Desconectar" }).count(), 1, "navegadores conectados");
    await panel.reload();
    await panel.getByText("Tenho um código de conexão").waitFor();
    equal(await shown(panel), false, "nome no painel");
  });
  await step("navegador sem a extensão: passo a passo e código à mão", async () => {
    await go(SETTINGS);
    await see("A extensão ainda não está neste navegador");
    await plain.getByText("Já instalei e esta página não reconhece").click();
    await button("Gerar código").click();
    await see(button(/Copiar código/));
    equal((await plain.locator("code").filter({ hasText: "farol_ext_" }).innerText()) === world.ana.extensionToken, false, "código repetido");
    await screen("extensao-ausente");
  });
}
