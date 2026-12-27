/** Documentos: o que entra é conferido, fica criptografado, volta igual e some de vez quando a pessoa exclui. */
import { downloaded } from "../support/files.mjs";

/** Cada passo continua o anterior. */
export const linked = true;

const CONTENT = "%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n% Certificado fictício de React\ntrailer<</Root 1 0 R>>\n%%EOF\n";

export async function run({ page, step, go, see, gone, button, screen, equal, base, db, world }) {
  const field = (id = 'main input[type="file"]') => page.locator(id).last();
  const choose = (name, data, id) => field(id).setInputFiles({ name, mimeType: "application/octet-stream", buffer: Buffer.from(data) });
  const drawer = page.getByRole("dialog");
  /** O banco também guarda cópias do que foi enviado nas candidaturas: aqui, só os arquivos de Documentos. */
  const stored = () => db('SELECT d.id, f.key, f.data FROM "Document" d JOIN "StoredFile" f ON f.key = d."storageKey"');
  const download = async (id, session) => (await fetch(`${base}/api/v1/documents/${id}`, { headers: session ? { cookie: `__Host-farol_session=${session}` } : {} })).status;

  await step("o que não serve é recusado antes do envio, com o motivo", async () => {
    await go("/documentos");
    await choose("lista.txt", "texto", "#doc-first");
    await see("Este tipo de arquivo não é aceito.");
    await choose("vazio.pdf", "", "#doc-first");
    await see("O arquivo está vazio.");
    await choose("grande.pdf", Buffer.alloc(10.5 * 1024 * 1024), "#doc-first");
    await see("O arquivo tem 10,5 MB; o limite é 10 MB.");
    await screen("documentos-vazio");
  });
  await step("o nome do arquivo já diz o que ele é, e a pessoa completa", async () => {
    await choose("certificado-react.pdf", CONTENT, "#doc-first");
    await see(drawer.getByText("Novo documento"));
    equal(await drawer.getByRole("radio", { name: "Certificado" }).getAttribute("aria-checked"), "true", "tipo sugerido");
    await drawer.getByLabel("Nome", { exact: true }).fill("Certificado de React");
    await drawer.getByLabel("Observação").fill("Carga de 40 horas");
    await screen("documento-novo", false);
    await drawer.getByRole("button", { name: "Guardar" }).click();
    await see("Documento guardado.");
    await see(page.locator("main").getByText("Certificado de React"));
    await screen("documentos");
  });
  await step("no banco, o conteúdo está criptografado; baixado, volta igual", async () => {
    const [file] = await stored();
    if (file.data.includes("%PDF") || file.data.includes("React")) throw new Error("conteúdo legível no banco");
    const { name, data } = await downloaded(page, () => page.getByRole("link", { name: "Baixar Certificado de React" }).click());
    equal([name, data.toString()], ["Certificado de React.pdf", CONTENT], "arquivo baixado");
  });
  await step("um arquivo que só tem o nome de PDF é recusado pelo servidor", async () => {
    await choose("certificado-falso.pdf", "isto não é um PDF");
    await drawer.getByRole("button", { name: "Guardar" }).click();
    await see(/O arquivo está com defeito ou é de outro formato/);
    equal((await stored()).length, 1, "arquivos no banco");
  });
  await step("documento pessoal traz um aviso, e currículo leva à importação", async () => {
    await drawer.getByRole("radio", { name: /Documento pessoal|identidade/i }).click();
    await see(/RG, CPF e passaporte são dados sensíveis/);
    await drawer.locator('input[type="file"]').setInputFiles({ name: "curriculo-ana.pdf", mimeType: "application/pdf", buffer: Buffer.from(CONTENT) });
    await see("Parece um currículo");
    await page.keyboard.press("Escape");
    await see("Descartar o que você mudou?");
    await button("Descartar").click();
    await gone(drawer);
  });
  await step("dá para corrigir o nome sem mexer no arquivo", async () => {
    await button("Mais opções de Certificado de React").click();
    await button("Editar").click();
    await drawer.getByLabel("Nome", { exact: true }).fill("Curso de React");
    await drawer.getByRole("button", { name: "Salvar" }).click();
    await see("Alterações salvas.");
    await see(page.locator("main").getByText("Curso de React"));
    await see("Carga de 40 horas");
  });
  await step("sem sessão ou em outra conta, o arquivo não sai", async () => {
    const [{ id }] = await stored();
    equal([await download(id), await download(id, world.caio.session), await download(id, world.ana.session)], [401, 404, 200], "sem sessão, outra conta e a dona");
  });
  await step("excluir apaga o arquivo de vez", async () => {
    const [{ key }] = await stored();
    await button("Mais opções de Curso de React").click();
    await button("Excluir").click();
    await see("O arquivo é apagado de vez. Não dá para desfazer.");
    await button("Excluir").last().click();
    await see("Documento excluído.");
    equal([await db('SELECT id FROM "Document"'), await db('SELECT key FROM "StoredFile" WHERE key = $1', key)], [[], []], "o que ficou no banco");
  });
}
