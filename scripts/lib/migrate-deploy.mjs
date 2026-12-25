// Migrações na publicação, com paciência: no plano gratuito da Neon o banco dorme depois de cinco minutos
// sem uso, e a CLI do Prisma desiste de conectar em 5 segundos e de esperar outra migração em 10. Só essas
// falhas passageiras são tentadas de novo; erro na própria migração para na hora.

/** Sem conexão (P1001), prazo esgotado ou outra migração em curso (P1002), demora (P1008) e conexão encerrada (P1017). */
const PASSING = /\bP10(?:01|02|08|17)\b/;
const CONNECT_SECONDS = 30;

/** Acrescenta o prazo de conexão ao endereço do banco. Respeita um prazo que já esteja no endereço. */
export function withConnectTimeout(url) {
  if (!url || /[?&]connect_timeout=/.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}connect_timeout=${CONNECT_SECONDS}`;
}

/** Roda a migração e repete só as falhas passageiras. Devolve true quando as migrações foram aplicadas. */
export async function migrateDeploy({ run, wait, log, attempts = 4, pauseSeconds = 5 }) {
  for (let attempt = 1; ; attempt++) {
    const { status, output } = run();
    if (status === 0) return true;
    if (!PASSING.test(output) || attempt >= attempts) return false;
    log(`O banco não respondeu a tempo (tentativa ${attempt} de ${attempts}). Nova tentativa em ${pauseSeconds} segundos.`);
    await wait(pauseSeconds * 1000);
  }
}
