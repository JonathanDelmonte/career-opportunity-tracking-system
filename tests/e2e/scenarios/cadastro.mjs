/** Da instalação vazia ao painel: o convite, a primeira conta, o perfil, uma experiência e a segunda conta. */
export const as = null;
/** Cada passo continua o anterior. */
export const linked = true;
export const env = { INVITE_CODE: "convite-de-teste-farol" };

const PASSWORD = "Uma frase longa de teste 26";
const MARINA = { invite: env.INVITE_CODE, name: "Marina Souza Exemplo", email: "marina@example.com", password: PASSWORD, accept: true };

/** Preenche e envia a tela de cadastro. */
async function signUp({ page, button }, { invite, name, email, password, accept }) {
  await page.fill("#inviteCode", invite);
  await page.fill("#name", name);
  await page.fill("#email", email);
  await page.fill("#password", password);
  if (accept) await page.locator('input[name="acceptPrivacy"]').check({ force: true });
  await button("Criar conta").click();
}

export async function run({ context, page, step, go, see, button, screen, equal, expected, openAs, base, db, mobile }) {
  const kept = () => page.locator("#inviteCode, #name, #email, #password").evaluateAll((fields) => fields.map((f) => f.value));
  /** Escolhe numa lista com busca. */
  const pick = async (field, search, option) => {
    await field.click();
    if (search) await page.getByRole("combobox", { name: search.box }).fill(search.text);
    await page.getByRole("option", { name: option }).first().click();
  };

  await step("sem conta, as telas pedem o login e a API recusa", async () => {
    await go("/painel");
    equal(new URL(page.url()).pathname + new URL(page.url()).search, "/entrar?next=%2Fpainel", "página");
    equal((await fetch(`${base}/api/v1/account/export`)).status, 401, "API sem sessão");
  });
  await step("os cabeçalhos protegem as páginas, com um código novo a cada pedido", async () => {
    const [one, two] = (await Promise.all([fetch(`${base}/entrar`), fetch(`${base}/entrar`)])).map((r) => r.headers);
    const policy = one.get("content-security-policy");
    const rules = [/script-src 'self' 'nonce-[^']+' 'strict-dynamic';/, /style-src 'self' 'nonce-[^']+';/, /object-src 'none'/, /frame-ancestors 'self'/, /form-action 'self'/];
    equal(rules.filter((rule) => !rule.test(policy)).map(String), [], "regras que faltam na política de conteúdo");
    if (policy === two.get("content-security-policy")) throw new Error("o código da política de conteúdo se repetiu");
    const others = ["x-frame-options", "x-content-type-options", "referrer-policy", "cross-origin-opener-policy", "x-powered-by"];
    equal(others.map((name) => one.get(name)), ["SAMEORIGIN", "nosniff", "strict-origin-when-cross-origin", "same-origin", null], "outros cabeçalhos");
    if (!one.get("strict-transport-security")?.startsWith("max-age=")) throw new Error("falta o cabeçalho que exige HTTPS");
  });

  await step("a primeira conta é a administradora, e o convite errado não apaga o que foi digitado", async () => {
    await db('DELETE FROM "User"');
    await go("/cadastro");
    await see("Esta será a conta administradora desta instalação.");
    await signUp({ page, button }, { ...MARINA, invite: "convite-errado" });
    await see("Código de convite inválido.");
    equal(await kept(), ["convite-errado", MARINA.name, MARINA.email, ""], "campos depois da recusa");
    await screen("convite-errado");
  });
  await step("senha fraca, senha com o nome e política sem aceite são recusadas", async () => {
    await signUp({ page, button }, { ...MARINA, password: "curta" });
    await see("Use pelo menos 10 caracteres.");
    await signUp({ page, button }, { ...MARINA, password: "marina e uma frase longa" });
    await see("A senha não deve conter seu e-mail.");
    await signUp({ page, button }, { ...MARINA, accept: false });
    await see("É necessário aceitar a política de privacidade");
    equal(await db('SELECT count(*)::int FROM "User"'), [{ count: 0 }], "contas criadas");
  });
  await step("com tudo certo, a conta nasce administradora e a sessão fica num cookie protegido", async () => {
    await signUp({ page, button }, MARINA);
    await page.waitForURL((u) => u.pathname === "/perfis/novo");
    await see("Agora, crie o seu perfil");
    const [cookie] = (await context.cookies()).filter((c) => c.name.endsWith("farol_session"));
    equal([cookie.name, cookie.httpOnly, cookie.secure, cookie.sameSite], ["__Host-farol_session", true, true, "Lax"], "cookie da sessão");
    const [user] = await db('SELECT id, role, "passwordHash" FROM "User"');
    equal([user.role, user.passwordHash.startsWith("$argon2id$")], ["ADMIN", true], "papel e senha guardada com Argon2id");
    const stored = await db('SELECT count(*)::int FROM "Session" WHERE id = $1', cookie.value);
    equal(stored, [{ count: 0 }], "token da sessão guardado como veio");
  });

  await step("novo perfil: a data vira idade, o estado sai de uma lista e a prévia acompanha", async () => {
    equal(await page.inputValue("#fullName"), MARINA.name, "nome sugerido");
    await page.locator("#birthDate").focus();
    await page.keyboard.type("20052003");
    await page.keyboard.press("Tab");
    equal(await page.inputValue("#birthDate"), "20/05/2003", "data com as barras");
    await see(/20 de maio de 2003/);
    await pick(page.locator("#state"), { box: "Buscar estado ou sigla…", text: "minas" }, /Minas Gerais/);
    await page.fill("#city", "Belo Horizonte");
    await button("Brasileira").click();
    await button("Portuguesa").click();
    if (!mobile) await see(page.getByRole("complementary", { name: "Prévia do perfil" }).getByText("Belo Horizonte, MG, Brasil"));
    await screen("novo-perfil");
    await button("Criar perfil").click();
    await see("Perfil criado");
    await see("Onde dá para trabalhar");
    await screen("perfil-criado");
  });
  const profile = new URL(page.url()).pathname;

  await step("dados pessoais: sair sem salvar pede confirmação, e o contato é guardado criptografado", async () => {
    await go(`${profile}/dados`);
    await page.fill("#phone", "(31) 97777-0000");
    await page.fill("#address", "Rua Fictícia, 100");
    await page.fill("#headline", "Estudante de Biblioteconomia");
    await see("Alterações não salvas");
    await page.getByRole("link", { name: /Próxima seção/ }).click();
    await see(/Sair sem salvar\?/);
    await button("Continuar aqui").click();
    equal(await page.inputValue("#phone"), "(31) 97777-0000", "telefone digitado");
    await screen("dados-pessoais");
    await button("Salvar").click();
    await see("Dados pessoais salvos.");
    await go(`${profile}/dados`);
    equal(await page.inputValue("#address"), "Rua Fictícia, 100", "endereço guardado");
    const stored = JSON.stringify(await db('SELECT * FROM "PersonalInformation"'));
    if (/97777|Fictícia/.test(stored)) throw new Error("telefone ou endereço legível no banco");
  });
  await step("experiência: o painel mostra o que falta, e depois guarda o estágio", async () => {
    await go(`${profile}/experiencias`);
    await button("Adicionar experiência").click();
    const drawer = page.getByRole("dialog", { name: "Adicionar experiência" });
    await drawer.getByRole("button", { name: "Adicionar", exact: true }).click();
    await see("Revise os campos destacados.");
    await pick(drawer.getByRole("combobox", { name: "Tipo" }), null, "Estágio");
    await drawer.locator('[name="title"]').fill("Estagiária de Acervo");
    await drawer.locator('[name="organization"]').fill("Biblioteca Exemplo");
    await drawer.getByRole("switch", { name: "Estou aqui atualmente" }).click();
    await drawer.getByLabel("Início").first().focus();
    await page.keyboard.type("022025");
    await page.keyboard.press("Tab");
    await drawer.getByLabel("Tecnologias").fill("Excel, Koha,");
    await screen("experiencia", false);
    await drawer.getByRole("button", { name: "Adicionar", exact: true }).click();
    await see("Adicionado ao perfil.");
    await see("Estagiária de Acervo");
    await see("fev. 2025 – presente · Estágio");
    await screen("experiencias");
  });
  await step("o painel começa com os dados de verdade: nada de vagas ou números inventados", async () => {
    await go("/painel");
    for (const text of ["Olá, Marina", /Perfil ativo: Marina Souza Exemplo/, /\d+% preenchido/, "Próximos passos", "Currículos do perfil", "Atividade recente", "Nenhuma vaga nova", "Nenhuma operação"]) await see(text);
    const numbers = await page.locator('section[aria-label="Resumo"] a > span:nth-child(2)').allInnerTexts();
    equal([...new Set(numbers)], ["0"], "números do resumo");
    await screen("painel");
  });

  await step("a segunda conta também precisa do convite, não administra e não vê o perfil da primeira", async () => {
    const other = await openAs(null);
    await other.go("/cadastro");
    await other.see("Crie sua conta para começar.");
    await signUp(other, { ...MARINA, name: "Téo Souza Exemplo", email: "teo@example.com" });
    await other.page.waitForURL((u) => u.pathname === "/perfis/novo");
    equal((await db('SELECT role FROM "User" ORDER BY "createdAt"')).map((u) => u.role), ["ADMIN", "USER"], "papéis");
    expected(/^404 em |404 \(Not Found\)/);
    await other.go(profile);
    await other.see("Isto não está mais aqui");
    await other.screen("perfil-de-outra-conta");
  });
  await step("o convite errado fica na auditoria", async () => {
    equal(await db(`SELECT count(*)::int FROM "AuditLog" WHERE action = 'auth.register.invite_failed'`), [{ count: 1 }], "registros");
  });
}
