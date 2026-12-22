import "server-only";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/lib/env";
import { createZip, type ZipEntry } from "@/lib/zip";

/**
 * Pacote da extensão para instalar no navegador. O endereço deste Farol é gravado na hora, para a
 * extensão só conversar com ele. O pacote não leva nenhum dado da pessoa nem código de conexão.
 */

/** Página do Farol em que a extensão se conecta. */
export const CONNECT_PATH = "/configuracoes/integracoes/extensao";

const folder = () => path.join(process.cwd(), "extension");

async function listFiles(dir: string, prefix = ""): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(entries.map((e) => (e.isDirectory() ? listFiles(path.join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`])));
  return nested.flat().sort();
}

export interface ExtensionManifest {
  host_permissions: string[];
  content_scripts: { matches: string[]; js: string[]; run_at: string }[];
  [key: string]: unknown;
}

/** Manifesto com o endereço do Farol nas permissões e na página de conexão. */
export function manifestFor(base: ExtensionManifest, appUrl: string): ExtensionManifest {
  const { origin } = new URL(appUrl);
  return {
    ...base,
    host_permissions: [`${origin}/*`, ...base.host_permissions],
    content_scripts: [{ matches: [`${origin}${CONNECT_PATH}*`], js: ["connect.js"], run_at: "document_idle" }],
  };
}

export async function extensionPackage(appUrl = env().APP_URL): Promise<Buffer> {
  const dir = folder();
  const names = (await listFiles(dir)).filter((n) => !n.endsWith(".md"));
  const entries: ZipEntry[] = [];
  for (const name of names) {
    const data = await readFile(path.join(dir, name));
    if (name === "manifest.json") entries.push({ name, data: `${JSON.stringify(manifestFor(JSON.parse(data.toString("utf8")) as ExtensionManifest, appUrl), null, 2)}\n` });
    else if (name === "config.js") entries.push({ name, data: `// Endereço do Farol que gerou este pacote.\nexport const FAROL_URL = ${JSON.stringify(new URL(appUrl).origin)};\n` });
    else entries.push({ name, data });
  }
  // Tudo numa pasta: ao extrair, a pessoa escolhe "farol-extensao" em "Carregar sem compactação".
  return createZip(entries.map((e) => ({ ...e, name: `farol-extensao/${e.name}` })));
}
