-- Papel da conta (#195, fatia W1): quem é administrador passa a estar no banco.
-- Aditiva: uma coluna nova com padrão; nenhuma conta existente muda de papel.
-- As listas em variável de ambiente continuam valendo, para criar o primeiro administrador.
ALTER TABLE "users" ADD COLUMN "papel" TEXT NOT NULL DEFAULT 'usuario';
