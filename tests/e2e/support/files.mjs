import { readFile } from "node:fs/promises";
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";

/** Espera o arquivo que um clique baixa. Devolve o nome e o conteúdo dele. */
export async function downloaded(page, act) {
  const [download] = await Promise.all([page.waitForEvent("download"), act()]);
  return { name: download.suggestedFilename(), data: await readFile(await download.path()) };
}

/** O texto de um PDF ou de um Word, numa linha só. */
export async function fileText({ name, data }) {
  const text = name.endsWith(".docx") ? (await mammoth.extractRawText({ buffer: data })).value : (await extractText(await getDocumentProxy(new Uint8Array(data)), { mergePages: true })).text;
  return text.replace(/\s+/g, " ");
}
