/** Importar um currículo: o Farol lê o arquivo, a pessoa confere, e só o que ela marcar entra no perfil. */
export const as = "caio";
/** Cada passo continua o anterior. */
export const linked = true;

/** Um PDF válido com uma página em branco, como o de uma foto ou de um papel digitalizado. */
const BLANK = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");

export async function run({ page, step, go, see, button, screen, equal, base, db, world }) {
  const choose = (name, buffer) => page.locator('main input[type="file"]').setInputFiles({ name, mimeType: "application/octet-stream", buffer });
  const read = button("Ler currículo");
  const count = async (table) => (await db(`SELECT count(*)::int FROM "${table}" WHERE "profileId" = $1`, world.caio.profileId))[0].count;
  /** O currículo da Ana, no modelo Clássico: cargo, empresa e datas separados, como na maioria dos currículos. */
  const resume = async (format) => {
    await db(`UPDATE "Resume" SET template = 'CLASSIC' WHERE id = $1`, world.ana.resumeId);
    const response = await fetch(`${base}/api/v1/resumes/${world.ana.resumeId}/export?format=${format}`, { headers: { cookie: `__Host-farol_session=${world.ana.session}` } });
    return Buffer.from(await response.arrayBuffer());
  };

  await step("arquivo de outro tipo ou sem texto é recusado com o motivo", async () => {
    await go("/curriculos/importar");
    await choose("curriculo.txt", Buffer.from("texto"));
    await see("Este tipo de arquivo não é aceito.");
    equal(await read.isDisabled(), true, "botão de ler");
    await choose("digitalizado.pdf", BLANK);
    await read.click();
    await see(/imagem|digitalizad|texto/i);
    await screen("importar-recusado");
  });
  await step("lê o PDF e separa as informações, sem mandar o arquivo a ninguém", async () => {
    await go("/curriculos/importar");
    await see("O arquivo não passa por nenhum outro serviço.");
    await choose("Curriculo-Ana.pdf", await resume("pdf"));
    await read.click();
    await see(/^Encontramos \d+ informaç/);
    for (const name of ["Estagiária de Desenvolvimento", "Monitora de Informática", "Farolete", "Bacharelado em Ciência da Computação"]) await see(page.getByRole("checkbox", { name }));
    await see("Empresa Exemplo Ltda");
    await screen("importar-conferir");
  });
  await step("avisa que o currículo parece ser de outra pessoa, e não troca o nome do perfil", async () => {
    await see(/Este currículo parece ser de Ana Beatriz Teste, mas vai para o perfil de Caio Teste\./);
    equal([await count("Experience"), await count("Project")], [0, 0], "itens no perfil antes de confirmar");
  });
  await step("só o que está marcado entra, com as correções da pessoa", async () => {
    await page.getByRole("checkbox", { name: "Monitora de Informática" }).click();
    await page.getByRole("checkbox", { name: "Farolete" }).click();
    await button("Editar Estagiária de Desenvolvimento").click();
    const drawer = page.getByRole("dialog");
    await drawer.locator('[name="organization"]').fill("Empresa Corrigida Ltda");
    await drawer.getByRole("button", { name: "Confirmar" }).click();
    await see("Empresa Corrigida Ltda");
    await button("Adicionar ao perfil").click();
    await see("Tudo no perfil");
    await screen("importar-pronto");
    const experiences = await db('SELECT title, organization FROM "Experience" WHERE "profileId" = $1', world.caio.profileId);
    equal(experiences, [{ title: "Estagiária de Desenvolvimento", organization: "Empresa Corrigida Ltda" }], "experiências");
    equal(await count("Project"), 0, "projetos");
    equal(await db('SELECT "fullName" FROM "PersonalInformation" WHERE "profileId" = $1', world.caio.profileId), [{ fullName: "Caio Teste" }], "nome");
  });
  await step("o que ficou de fora continua ali, para rever", async () => {
    await button(/^Rever /).click();
    await see(/ficaram de fora$/);
    equal(await page.getByRole("checkbox", { name: "Farolete" }).getAttribute("aria-checked"), "false", "projeto desmarcado");
  });
  await step("o arquivo original foi para Documentos", async () => {
    await go("/documentos");
    await see("Curriculo-Ana");
    await see("Currículo importado");
  });
  await step("ler o Word do mesmo currículo reconhece o que já está no perfil", async () => {
    await go("/curriculos/importar");
    await page.getByRole("switch", { name: /Guardar o arquivo em Documentos/ }).click();
    await choose("Curriculo-Ana.docx", await resume("docx"));
    await read.click();
    await see(/^Encontramos \d+ informaç/);
    await see("Já estavam no perfil");
    await see(page.getByRole("checkbox", { name: "Farolete" }));
    equal(await count("Document"), 1, "documentos guardados");
    await screen("importar-de-novo");
  });
}
