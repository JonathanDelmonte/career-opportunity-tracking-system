/** O formulário de uma operação de vagas: esvaziar o que o perfil preencheu, escolher as fontes e criar. */
export function operationForm({ page, button }) {
  const action = (name) => button(name, { exact: true });
  const group = (name) => page.getByRole("group", { name, exact: true });
  /** Os valores que o formulário vai enviar num campo. */
  const chosen = (field) => page.locator(`input[name=${field}]`).evaluateAll((list) => list.filter((i) => i.type === "hidden" || i.checked).map((i) => i.value).sort());
  const release = async (pressed) => {
    while (await pressed.count()) await pressed.first().click();
  };
  return {
    group,
    chosen,
    choose: (title, name) => group(title).getByRole("button", { name, exact: true }).click(),
    async clear() {
      await page.locator("#keywords").focus();
      for (let i = 0; i < 12; i++) await page.keyboard.press("Backspace");
      for (const title of ["Área", "Contrato", "Nível", "Idioma do anúncio", "Modalidade"]) await release(group(title).getByRole("button", { pressed: true }));
      if ((await chosen("countries")).length) await action("Limpar tudo").first().click();
    },
    /** Deixa marcada só a fonte de um nome. */
    onlySource: (name) => release(group("Fontes de vagas").getByRole("button", { pressed: true }).filter({ hasNotText: name })),
    async authorize() {
      const consent = page.getByRole("checkbox", { name: /Autorizo as buscas automáticas/ });
      if (await consent.count()) await consent.check();
    },
    async create() {
      await action("Criar operação").click();
      await page.waitForURL(/\/operacoes\/[a-z0-9]+\?criada/);
    },
  };
}
