# 0009 — Agendador gratuito a cada 30 minutos

**Situação:** aceita · dezembro de 2026

## Contexto

As buscas precisam rodar várias vezes por dia, e o Farol roda de graça na Vercel (plano Hobby) com banco Neon (plano Free). Os Cron Jobs da Vercel no plano Hobby rodam no máximo uma vez por dia, o que não serve.

Opções avaliadas em dezembro de 2026:

| Opção | Frequência possível | Limites e riscos |
| --- | --- | --- |
| Vercel Cron Jobs (Hobby) | Uma vez por dia | Insuficiente |
| Vercel Schedules (beta, todos os planos) | No Hobby, a cada 15 minutos, com margem de horário de até 15 minutos | 5.000 execuções por ciclo de cobrança no Hobby; os limites podem mudar durante o beta |
| GitHub Actions (`schedule`) | A cada 5 minutos | Gratuito em repositório público, mas pode atrasar ou pular execuções em horários de pico e é desativado após 60 dias sem atividade no repositório |
| cron-job.org | Até a cada minuto | Gratuito, mas espera no máximo 30 segundos pela resposta, e o segredo de acesso fica guardado num serviço de terceiros |
| Fila com processo `worker` | Contínua | Exige um servidor sempre ligado, que não existe no plano gratuito |

O banco também pesa: a Neon desliga a computação depois de 5 minutos sem uso, e o plano Free tem 100 CU-hora por mês. Cada rodada acorda o banco.

## Decisão

- **Vercel Schedules a cada 30 minutos** (`vercel.json` → `schedules`), com `POST` em `/api/v1/tarefas/busca` e o cabeçalho `Authorization: Bearer <CRON_SECRET>`, que a Vercel envia quando a variável existe. A rota compara o segredo em tempo constante e responde 503 quando ele não está configurado.
- **Botão Buscar agora** em cada operação, para resultados imediatos, com intervalo mínimo de 1 minuto. As fontes de consulta só são repetidas depois de 15 minutos, para preservar as cotas.
- **`npm run search:tick`** para rodar uma rodada no computador ou em servidor próprio.
- **GitHub Actions e cron-job.org** documentados como alternativas, chamando o mesmo endereço com o mesmo segredo ([10 — Implantação gratuita](../10-implantacao-gratuita.md#outros-agendadores)).
- **Reservas no banco** (`FOR UPDATE SKIP LOCKED` e prazo de reserva) em feeds e operações. Duas rodadas ao mesmo tempo, vindas de agendadores diferentes, não repetem trabalho. Continua sem Redis ([ADR 0005](0005-sem-redis-na-fase-1.md)).
- Cada fonte mantém o próprio intervalo, independentemente da rodada: Remotive a cada 6 horas (o limite dela é de 4 leituras por dia), Arbeitnow e quadros de empresas a cada hora, e as fontes de consulta a cada 1 a 3 horas por operação.

## Consequências

- 48 rodadas por dia, cerca de 1.500 por mês, abaixo das 5.000 do plano Hobby.
- Na computação mínima da Neon (0,25 CU), o banco ligado cerca de 5 horas por dia consome perto de 36 das 100 CU-hora mensais, com folga para o uso das telas. Um intervalo de 15 minutos dobraria esse consumo.
- Uma vaga nova aparece no Farol em até 30 minutos depois de a fonte publicá-la, mais a margem de horário da Vercel e o intervalo de cada fonte. Para ver na hora, existe o Buscar agora.
- O Vercel Schedules está em beta. Se mudar, o mesmo endereço funciona com as alternativas documentadas, sem mudar o código.
- Os agendamentos também podem rodar em prévias. Como o `CRON_SECRET` fica só em Production, as prévias recebem 503 e não fazem nada.
