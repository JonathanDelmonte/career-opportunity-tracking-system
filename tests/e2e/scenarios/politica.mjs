/** Nova versão da política: cada pessoa vê só o que mudou desde a que aceitou. */
export const as = "caio";

export async function run({ page, step, go, see, screen, equal, db, world }) {
  const { version, changes } = world.policy;
  for (const [accepted, total] of Object.entries(changes))
    await step(`quem aceitou ${accepted} vê ${total} mudanças`, async () => {
      await db(`UPDATE "Consent" SET version = $1 WHERE kind = 'privacy_policy' AND "userId" = $2`, accepted, world.caio.userId);
      await go("/painel");
      await page.waitForURL((u) => u.pathname === "/consentimento");
      equal(await page.locator("ul.list-disc > li").count(), total, "mudanças");
      await see(version);
      await screen(`politica-${accepted}`);
    });
  await step("sem marcar a caixa, não passa", async () => {
    await page.locator('button[type="submit"]').first().click();
    await see("Para continuar, confirme que leu e aceita a política de privacidade.");
    equal(new URL(page.url()).pathname, "/consentimento", "página");
  });
  await step("a política pública cita cada parte do Farol", async () => {
    await go("/privacidade");
    const text = await page.locator("article").innerText();
    const parts = ["Candidaturas:", "Extensão do navegador:", "Google (Gmail do titular):", "antes do botão Enviar", "Dados sensíveis", "modo automático", "Eventos e calendário", "Tavily", "Sebrae", "nteligência de mercado", "fontes públicas", "Provedores de inteligência artificial", "Nunca recebem nome, contato, endereço", "art. 33, VIII", "90 dias", "400 dias"];
    equal(parts.filter((part) => !text.includes(part)), [], "faltam na política");
    await screen("politica-publica");
  });
  await step("depois do aceite, entra e fica registrado", async () => {
    await go("/consentimento");
    await page.locator('input[type="checkbox"]').first().check({ force: true });
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL((u) => u.pathname !== "/consentimento");
    const [{ count }] = await db(`SELECT count(*)::int FROM "Consent" WHERE kind = 'privacy_policy' AND version = $1 AND "userId" = $2`, version, world.caio.userId);
    equal(count, 1, "aceites");
  });
}
