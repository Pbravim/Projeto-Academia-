BEGIN;

ALTER TABLE "prescricoes" ADD COLUMN "nome_autor" TEXT;

UPDATE "prescricoes" AS p
SET "nome_autor" = COALESCE(c.nome, NULLIF(BTRIM(u.name), ''), u.email)
FROM "vinculos_acompanhamento" AS v
JOIN "users" AS u ON u.id = v.personal_id
LEFT JOIN "cadastros_profissionais" AS c ON c.user_id = u.id
WHERE p.vinculo_id = v.id;

ALTER TABLE "prescricoes" ALTER COLUMN "nome_autor" SET NOT NULL;

COMMIT;
