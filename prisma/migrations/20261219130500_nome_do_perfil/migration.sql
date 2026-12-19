-- O formulário antigo preenchia sozinho o nome do perfil com "Meu perfil". Agora o perfil nasce com
-- o nome da pessoa, então quem ficou com o texto padrão passa a ver o próprio nome: até 60
-- caracteres, sem cortar palavra (mesma regra de labelFromName). Apelidos escolhidos não mudam.
UPDATE "Profile" AS p
SET "label" = CASE
    WHEN length(n."name") <= 60 THEN n."name"
    ELSE left(regexp_replace(left(n."name", 61), '\s+\S*$', ''), 60)
  END
FROM (
  SELECT "profileId", btrim(regexp_replace("fullName", '\s+', ' ', 'g')) AS "name"
  FROM "PersonalInformation"
) AS n
WHERE n."profileId" = p."id" AND p."label" = 'Meu perfil' AND n."name" <> '';
