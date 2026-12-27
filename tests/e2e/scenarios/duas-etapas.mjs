/** Senha, verificação em duas etapas, sessões e bloqueio: o que protege a conta, do jeito que a pessoa usa. */
import { Secret, TOTP } from "otpauth";
import { signIn } from "../support/sign-in.mjs";

/** Cada passo continua o anterior. */
export const linked = true;

const EMAIL = "ana@example.com";
const NEW_PASSWORD = "Outra frase bem longa 27";

export async function run(tools) {
  const { context, page, step, go, see, gone, button, copied, screen, equal, answered, openAs, base, db, world, mobile } = tools;
  let secret;
  let codes;
  let used;
  /** O código do aplicativo autenticador, agora ou daqui a tantos períodos de 30 segundos. */
  const appCode = (periods = 0) => new TOTP({ secret: Secret.fromBase32(secret), algorithm: "SHA1", digits: 6, period: 30 }).generate({ timestamp: Date.now() + periods * 30_000 });
  const signOut = async () => {
    if (mobile) await button("Abrir menu").click();
    await button("Sair").filter({ visible: true }).click();
    await page.waitForURL((u) => u.pathname === "/entrar");
  };
  /** O que a API responde à sessão que está no navegador. */
  const api = async () => {
    const [cookie] = (await context.cookies()).filter((c) => c.name === "__Host-farol_session");
    return (await fetch(`${base}/api/v1/account/export`, { headers: { cookie: `__Host-farol_session=${cookie?.value ?? ""}` } })).status;
  };
  const answerCode = async (code) => {
    await page.fill("#code", code);
    await button("Verificar").click();
  };

  await step("a configuração mostra o QR code e a chave, e um código errado não ativa", async () => {
    await go("/configuracoes/seguranca");
    await button("Configurar verificação em duas etapas").click();
    await see(page.getByAltText("QR code para o aplicativo autenticador"));
    secret = await page.locator("main code").innerText();
    await screen("duas-etapas-qr");
    await page.fill("#totp-code", appCode() === "000000" ? "000001" : "000000");
    await button("Confirmar e ativar").click();
    await see(/Código inválido\. Confira o horário do seu celular/);
    equal(await db('SELECT "totpEnabledAt" FROM "User" WHERE email = $1', EMAIL), [{ totpEnabledAt: null }], "duas etapas");
  });
  await step("com o código certo, ativa e mostra uma vez os códigos de recuperação", async () => {
    used = appCode();
    await page.fill("#totp-code", used);
    await button("Confirmar e ativar").click();
    const list = page.getByRole("list", { name: "Códigos de recuperação" }).getByRole("listitem");
    await see(list.first());
    codes = await list.allInnerTexts();
    equal([codes.length, codes.every((c) => /^([a-z2-9]{4}-){3}[a-z2-9]{4}$/.test(c))], [8, true], "códigos");
    await button("Copiar").click();
    await see("Copiados");
    equal((await copied()).includes(codes.join("\n")), true, "códigos copiados");
    await screen("codigos-de-recuperacao");
    await button("Já guardei os códigos").click();
    await see(/Códigos de recuperação restantes: 8/);
    await go("/configuracoes/seguranca");
    await gone(codes[0]);
    const stored = JSON.stringify(await db('SELECT "totpSecretEnc", "totpRecoveryCodes" FROM "User" WHERE email = $1', EMAIL));
    if (stored.includes(secret) || codes.some((c) => stored.includes(c.replaceAll("-", "")))) throw new Error("chave ou código legível no banco");
  });
  await step("sair encerra a sessão, também para a API", async () => {
    equal(await api(), 200, "antes de sair");
    await signOut();
    equal((await fetch(`${base}/api/v1/account/export`, { headers: { cookie: `__Host-farol_session=${world.ana.session}` } })).status, 401, "sessão antiga");
  });
  await step("com a senha certa, ainda falta o código: antes dele, nada abre", async () => {
    await signIn(tools, EMAIL, world.password);
    equal(new URL(page.url()).pathname, "/entrar/verificacao", "página");
    await screen("entrar-verificacao");
    equal(await api(), 401, "API antes do código");
    await go("/perfis");
    equal(new URL(page.url()).pathname, "/entrar/verificacao", "outra página antes do código");
  });
  await step("um código já usado não vale de novo; o seguinte entra", async () => {
    await answerCode(used);
    await see("Código inválido.");
    await answerCode(appCode(1));
    await page.waitForURL((u) => u.pathname === "/painel");
    equal(await api(), 200, "API depois do código");
  });
  await step("um código de recuperação também entra, uma vez só, e a pessoa é avisada", async () => {
    await signOut();
    await signIn(tools, EMAIL, world.password);
    await answerCode(codes[0].toUpperCase());
    await page.waitForURL((u) => u.pathname === "/painel");
    await go("/notificacoes");
    await see("Código de recuperação utilizado");
    await go("/configuracoes/seguranca");
    await see(/Códigos de recuperação restantes: 7/);
    await signOut();
    await signIn(tools, EMAIL, world.password);
    await answerCode(codes[0]);
    await see("Código inválido.");
    await answerCode(codes[1]);
    await page.waitForURL((u) => u.pathname === "/painel");
  });
  await step("desativar pede a senha", async () => {
    await go("/configuracoes/seguranca");
    await page.fill("#totp-off-pw", "senha errada");
    await button("Desativar").click();
    await see("Senha incorreta.");
    await page.fill("#totp-off-pw", world.password);
    await button("Desativar").click();
    await see(button("Configurar verificação em duas etapas"));
    await see("Desativada");
  });

  await step("trocar a senha confere a atual e encerra as outras sessões", async () => {
    const other = await openAs(null);
    await signIn(other, EMAIL, world.password);
    await go("/configuracoes/seguranca");
    equal(await page.getByRole("button", { name: "Encerrar", exact: true }).count(), 2, "sessões na lista");
    const change = async (current, next, confirm = next) => {
      await page.fill("#pw-current", current);
      await page.fill("#pw-next", next);
      await page.fill("#pw-confirm", confirm);
      await button("Alterar senha").click();
    };
    await change("senha errada", NEW_PASSWORD);
    await see("Senha atual incorreta.");
    await change(world.password, NEW_PASSWORD, `${NEW_PASSWORD}!`);
    await see("As senhas não conferem.");
    await change(world.password, NEW_PASSWORD);
    await see(/Senha alterada\. 1 outra/);
    await screen("seguranca");
    await other.go("/painel");
    equal(new URL(other.page.url()).pathname, "/entrar", "a outra janela");
  });
  await step("a lista de sessões encerra uma só ou todas as outras", async () => {
    const [one, two] = [await openAs(null), await openAs(null)];
    await signIn(one, EMAIL, NEW_PASSWORD);
    await signIn(two, EMAIL, NEW_PASSWORD);
    await go("/configuracoes/seguranca");
    await see("Esta sessão");
    await button("Encerrar as outras").click();
    await answered(() => button("Encerrar 2?").click());
    await gone(button("Encerrar as outras"));
    await one.go("/painel");
    equal(new URL(one.page.url()).pathname, "/entrar", "a janela encerrada");
    for (const text of ["Login", "Código de verificação incorreto", "Código de recuperação usado", "Verificação em duas etapas desativada", "Senha alterada", "Outras sessões encerradas"]) await see(page.locator("main li").getByText(text, { exact: true }).first());
  });
  await step("a senha antiga não entra mais, e a tela não diz se foi o e-mail ou a senha", async () => {
    await signOut();
    const refuse = async (email, password) => {
      await go("/entrar");
      await page.fill("#email", email);
      await page.fill("#password", password);
      await button("Entrar").click();
      await see("E-mail ou senha incorretos.");
      equal(await page.inputValue("#email"), email, "e-mail digitado");
    };
    await refuse(EMAIL, world.password);
    await refuse("ninguem@example.com", world.password);
  });
  await step("depois de cinco senhas erradas em 15 minutos, nem a certa entra", async () => {
    for (let n = 2; n <= 5; n++) {
      await page.fill("#email", EMAIL);
      await page.fill("#password", `tentativa ${n}`);
      await answered(() => button("Entrar").click());
    }
    await page.fill("#email", EMAIL);
    await page.fill("#password", NEW_PASSWORD);
    await button("Entrar").click();
    await see("Muitas tentativas. Aguarde alguns minutos e tente novamente.");
    await screen("muitas-tentativas");
    await db(`UPDATE "AuditLog" SET "createdAt" = "createdAt" - interval '16 minutes' WHERE action = 'auth.login.failed'`);
    await signIn(tools, EMAIL, NEW_PASSWORD);
    equal(new URL(page.url()).pathname, "/painel", "página depois da espera");
  });
}
