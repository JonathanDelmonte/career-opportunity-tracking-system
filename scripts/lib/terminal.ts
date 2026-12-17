/**
 * Utilitários de terminal dos comandos de administração. Senhas nunca vêm por argumento (ficariam
 * no histórico do shell e na lista de processos): são digitadas sem eco ou lidas de
 * FAROL_NEW_PASSWORD em automação.
 */

export function promptHidden(question: string): Promise<string> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) return Promise.reject(new Error("Sem terminal interativo: defina FAROL_NEW_PASSWORD."));
  stdout.write(question);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return new Promise((resolve, reject) => {
    let chars: string[] = [];
    const finish = (fn: () => void) => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
      fn();
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") return finish(() => resolve(chars.join("")));
        if (ch === "\u0003" || ch === "\u0004") return finish(() => reject(new Error("Cancelado.")));
        if (ch === "\u007f" || ch === "\b") chars = chars.slice(0, -1);
        else if (ch >= " ") chars.push(ch);
      }
    };
    stdin.on("data", onData);
  });
}

/** Nova senha: de FAROL_NEW_PASSWORD (apagada após a leitura) ou digitada duas vezes, sem eco. */
export async function readNewPassword(question: string): Promise<string> {
  const fromEnv = process.env.FAROL_NEW_PASSWORD;
  if (fromEnv) {
    delete process.env.FAROL_NEW_PASSWORD;
    return fromEnv;
  }
  const first = await promptHidden(question);
  const second = await promptHidden("Repita a senha: ");
  if (first !== second) throw new Error("As senhas não conferem.");
  return first;
}
