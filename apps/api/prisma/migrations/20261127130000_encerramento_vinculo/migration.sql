ALTER TABLE "vinculos_acompanhamento"
    ADD COLUMN "encerrado_por_id" TEXT,
    ADD COLUMN "nome_personal_ao_encerrar" TEXT,
    ADD COLUMN "nome_aluno_ao_encerrar" TEXT,
    ADD CONSTRAINT "vinculos_acompanhamento_autor_encerramento_check"
        CHECK ("encerrado_por_id" IS NULL OR (
            "encerrado_em" IS NOT NULL AND "encerrado_por_id" IN ("personal_id", "aluno_id")
        ));

UPDATE "vinculos_acompanhamento" AS v
SET "nome_personal_ao_encerrar" = COALESCE(c.nome, p.name),
    "nome_aluno_ao_encerrar" = a.name
FROM "users" AS p
LEFT JOIN "cadastros_profissionais" AS c ON c.user_id = p.id
CROSS JOIN "users" AS a
WHERE v.personal_id = p.id AND v.aluno_id = a.id AND v.encerrado_em IS NOT NULL;
