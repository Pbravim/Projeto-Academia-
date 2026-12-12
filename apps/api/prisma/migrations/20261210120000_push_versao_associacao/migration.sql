ALTER TABLE "push_dispositivos"
ADD COLUMN "versao" UUID;

UPDATE "push_dispositivos" SET "versao" = gen_random_uuid();

ALTER TABLE "push_dispositivos"
ALTER COLUMN "versao" SET NOT NULL;

ALTER TABLE "push_tentativas"
ADD COLUMN "versao_dispositivo" UUID;
