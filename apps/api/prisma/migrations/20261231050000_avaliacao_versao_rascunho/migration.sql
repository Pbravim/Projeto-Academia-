-- Sobe a cada gravação do rascunho da avaliação: quem salva ou publica pode dizer de qual versão
-- partiu, e a API recusa (409) em vez de gravar por cima do que outro aparelho salvou.
ALTER TABLE "avaliacoes" ADD COLUMN "versao_rascunho" INTEGER NOT NULL DEFAULT 1;
