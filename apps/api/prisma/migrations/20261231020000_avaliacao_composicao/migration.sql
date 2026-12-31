-- P4: dobras cutâneas, sexo e nascimento (para o % de gordura) na avaliação do personal, e pose nas fotos.
ALTER TABLE "avaliacoes" ADD COLUMN "composicao" JSONB, ADD COLUMN "gordura" JSONB;
ALTER TABLE "revisoes_avaliacao" ADD COLUMN "composicao" JSONB, ADD COLUMN "gordura" JSONB;
ALTER TABLE "fotos_avaliacao" ADD COLUMN "pose" TEXT;
