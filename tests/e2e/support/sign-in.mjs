/** Entra pela tela de login, como a pessoa. */
export async function signIn({ page, go }, email, password) {
  await go("/entrar");
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', password);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL((u) => u.pathname !== "/entrar");
}
