/** Os direitos de quem usa: levar os dados embora, ver o que aconteceu na conta, não aparecer em outra e apagar tudo. */
import { downloaded } from "../support/files.mjs";
import { signIn } from "../support/sign-in.mjs";

/** Cada passo continua o anterior. */
export const linked = true;

const PASSWORD = "Nuvem azul sobre a serra 42";

export async function run(tools) {
  const { page, step, go, see, button, answered, screen, equal, expected, openAs, prepare, command, db, world } = tools;
  const count = async (table, where, ...values) => (await db(`SELECT count(*)::int FROM "${table}" WHERE ${where}`, ...values))[0].count;
  let teo;

  await step("a exportação traz os dados da conta, legíveis e completos", async () => {
    await prepare("ai");
    await go("/configuracoes/privacidade");
    await screen("privacidade");
    const file = await downloaded(page, () => page.getByRole("link", { name: "Baixar exportação (JSON)" }).click());
    const text = file.data.toString("utf8");
    const data = JSON.parse(text);
    const [profile] = data.profiles;
    equal([data.format, data.account.email, data.profiles.length, profile.personal.fullName, profile.personal.phone], ["farol-export/1", "ana@example.com", 1, "Ana Beatriz Teste", "(11) 98888-0000"], "conta e perfil");
    const id = world.ana.profileId;
    const lists = { experiences: "Experience", projects: "Project", skills: "Skill", resumes: "Resume", operations: "SearchOperation", opportunities: "OpportunityMatch", applications: "Application", savedEvents: "SavedEvent", marketReports: "MarketReport" };
    const wanted = Object.fromEntries(await Promise.all(Object.entries(lists).map(async ([key, table]) => [key, await count(table, `"profileId" = $1`, id)])));
    equal(Object.fromEntries(Object.keys(lists).map((key) => [key, profile[key]?.length])), wanted, "itens de cada lista");
    if (Object.values(wanted).some((n) => !n)) throw new Error(`lista vazia no mundo de teste: ${JSON.stringify(wanted)}`);
    // Nada que sirva para entrar na conta, para se passar pela extensão ou para gastar a chave de IA.
    const [{ passwordHash }] = await db('SELECT "passwordHash" FROM "User" WHERE id = $1', world.ana.userId);
    const [{ secretEnc }] = await db('SELECT "secretEnc" FROM "AiCredential" WHERE "userId" = $1', world.ana.userId);
    const leaked = Object.entries({ passwordHash, secretEnc, sessao: world.ana.session, extensao: world.ana.extensionToken }).filter(([key, value]) => text.includes(value) || text.includes(`"${key}"`));
    equal([leaked.map(([key]) => key), /tokenHash|Enc"|totpSecret/.test(text)], [[], false], "segredos na exportação");
  });

  await step("quem recebe uma conta do administrador só entra depois de aceitar a política", async () => {
    const said = await command("create-user.ts", ["--email", "teo@example.com", "--name", "Téo Exemplo"], { FAROL_NEW_PASSWORD: PASSWORD });
    equal(said.trim(), "Conta criada (usuária). No primeiro acesso a pessoa aceita a política de privacidade.", "resposta do comando");
    teo = await openAs(null);
    await signIn(teo, "teo@example.com", PASSWORD);
    await teo.page.waitForURL((u) => u.pathname === "/consentimento");
    await teo.see(/Sua conta foi criada pelo administrador desta instalação/);
    await teo.screen("primeiro-acesso");
    await teo.go("/perfis");
    await teo.page.waitForURL((u) => u.pathname === "/consentimento");
    await teo.page.locator('input[type="checkbox"]').first().check({ force: true });
    await teo.page.locator('button[type="submit"]').first().click();
    await teo.page.waitForURL((u) => u.pathname !== "/consentimento");
  });
  await step("nada de uma conta abre em outra", async () => {
    const mine = [
      `/perfis/${world.ana.profileId}`,
      `/perfis/${world.ana.profileId}/dados`,
      `/curriculos/${world.ana.resumeId}`,
      `/operacoes/${world.operations.jobs}`,
      `/oportunidades/${world.jobs.a1}`,
      `/candidaturas/${world.applications.a1}`,
      `/inteligencia/relatorios/${world.report}`,
    ];
    expected(/^404 em |404 \(Not Found\)/);
    const opened = [];
    for (const address of mine) {
      await teo.go(address);
      if (!(await teo.page.getByText("Isto não está mais aqui").first().isVisible()) || (await teo.page.content()).includes("Ana Beatriz")) opened.push(address);
    }
    equal(opened, [], "páginas da Ana abertas pelo Téo");
    await go(mine[0]);
    await see(page.getByRole("heading", { name: "Ana Beatriz Teste" }).first());
  });

  await step("as atividades mostram o que foi feito, por categoria", async () => {
    await go("/atividades");
    const list = page.locator("main section");
    await see(list.getByText("Dados exportados"));
    await see(list.getByText("Hoje"));
    await screen("atividades");
    await page.getByRole("navigation", { name: "Categorias" }).getByRole("link", { name: "Currículos" }).click();
    await page.waitForURL(/categoria=curriculos/);
    await see(list.getByText("Versão de currículo salva").first());
    equal(await list.getByText("Dados exportados").count(), 0, "exportação entre os currículos");
  });

  await step("excluir a conta pede a senha e a palavra de confirmação", async () => {
    await go("/configuracoes/privacidade");
    const remove = async (password, word) => {
      await page.fill("#del-pw", password);
      await page.fill("#del-confirm", word);
      await answered(() => button("Excluir conta definitivamente").click());
    };
    await remove("senha errada", "EXCLUIR");
    await see("Senha incorreta.");
    await remove(world.password, "sim");
    await see("Digite EXCLUIR para confirmar.");
    equal(await count("User", "id = $1", world.ana.userId), 1, "conta depois das recusas");
  });
  await step("excluída, a conta some do banco com tudo o que era dela", async () => {
    const files = (await db('SELECT "storageKey" FROM "ApplicationFile" WHERE "profileId" = $1', world.ana.profileId)).map((f) => f.storageKey);
    if (!files.length) throw new Error("o mundo de teste não tem arquivos de candidatura");
    await page.fill("#del-pw", world.password);
    await page.fill("#del-confirm", "EXCLUIR");
    await button("Excluir conta definitivamente").click();
    await page.waitForURL((u) => u.pathname === "/entrar");
    await see("Conta excluída. Todos os perfis, currículos e documentos foram apagados.");
    await screen("conta-excluida");
    const id = world.ana.profileId;
    const left = await Promise.all([
      count("User", "id = $1", world.ana.userId),
      count("AuditLog", '"userId" = $1', world.ana.userId),
      ...["PersonalInformation", "Resume", "Application", "SearchOperation", "OpportunityMatch", "SavedEvent", "MarketReport"].map((table) => count(table, '"profileId" = $1', id)),
      count("StoredFile", "key = ANY($1)", files),
    ]);
    equal(left, left.map(() => 0), "linhas que sobraram");
    equal(await count("Profile", '"userId" = $1', world.caio.userId), 1, "perfil da outra pessoa");
    equal(await db(`SELECT "userId", "ipAddress", "userAgent" FROM "AuditLog" WHERE action = 'account.delete'`), [{ userId: null, ipAddress: null, userAgent: null }], "registro anônimo");
  });
  await step("o login não funciona mais, e a tela não conta que a conta existiu", async () => {
    await page.fill("#email", "ana@example.com");
    await page.fill("#password", world.password);
    await button("Entrar").click();
    await see("E-mail ou senha incorretos.");
  });
}
