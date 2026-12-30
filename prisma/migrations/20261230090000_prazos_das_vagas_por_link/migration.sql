-- Quando a página da vaga informava só o dia do prazo ("2027-01-15"), ele era guardado como a meia-noite (UTC) do começo
-- desse dia: aparecia na véspera, e a vaga encerrava um dia antes. Nas vagas registradas por link, que são lidas uma vez
-- só, o prazo passa a valer até as 23h59 do dia, como o Farol lê a partir de agora. As que foram encerradas por isso e
-- ainda estão no prazo voltam a ficar abertas.
WITH "prazos" AS (
  SELECT "id", "expiresAt" AS "antigo", ("expiresAt"::date + time '23:59') AT TIME ZONE 'America/Sao_Paulo' AS "fim"
  FROM "Opportunity"
  WHERE "source" = 'link' AND "expiresAt"::time = time '00:00'
)
UPDATE "Opportunity" AS o
SET "expiresAt" = p."fim" AT TIME ZONE 'UTC',
    "closedAt" = CASE WHEN o."closedAt" >= p."antigo" AND p."fim" > now() THEN NULL ELSE o."closedAt" END
FROM "prazos" AS p
WHERE o."id" = p."id";
