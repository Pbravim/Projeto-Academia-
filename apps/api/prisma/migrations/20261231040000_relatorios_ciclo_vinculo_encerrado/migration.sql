-- O consentimento do relatório do ciclo acaba com o vínculo. Daqui em diante o encerramento apaga
-- o compartilhamento; isto limpa os vínculos encerrados antes (as cópias saem em cascata).
DELETE FROM "compartilhamentos_relatorio_ciclo"
WHERE "vinculo_id" IN (SELECT "id" FROM "vinculos_acompanhamento" WHERE "encerrado_em" IS NOT NULL);
