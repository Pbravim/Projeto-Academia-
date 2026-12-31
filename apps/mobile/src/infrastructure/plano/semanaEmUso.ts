import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

export interface PlanoEmUso { id: string; bloco_aplicado_id: string | null; prescrito_conta_id?: string | null }

const PREFIXO_PRESCRITO = 'prescrito:';
export const prefixoDaConta = (contaId: string) => `${PREFIXO_PRESCRITO}${contaId}:`;
/** Plano do personal adotado por outra conta deste aparelho: não é da conta atual e não sobe para ela. */
export const planoDeOutraConta = (planoId: string, contaId: string | null) =>
  planoId.startsWith(PREFIXO_PRESCRITO) && !(contaId && planoId.startsWith(prefixoDaConta(contaId)));

/** O plano em uso. Só deve haver um ativo; se houver mais, vale o mais antigo — a mesma escolha em todo o app. */
export const PLANO_ATIVO = `SELECT id, bloco_aplicado_id, prescrito_conta_id FROM planos
  WHERE ativo = 1 AND deleted_at IS NULL ORDER BY created_at, id LIMIT 1`;

/**
 * Guarda no bloco os dias da semana em uso ligados a fichas do personal. Com `contaId`, só os
 * dessa conta (os das outras ficam onde estão); sem ela, os de todas as contas do aparelho.
 */
export async function guardarDiasConectados(db: SQLiteDatabaseClient, blocoId: string, contaId: string | null): Promise<void> {
  await db.run('DELETE FROM plano_bloco_dias_conectados WHERE bloco_id = ? AND (? IS NULL OR conta_id = ?)', [blocoId, contaId, contaId]);
  await db.run(
    `INSERT INTO plano_bloco_dias_conectados (bloco_id, conta_id, dia_semana, prescricao_id, nome, estado_rev)
     SELECT ?, conta_id, dia_semana, prescricao_id, COALESCE(nome, ''), estado_rev_aplicado
     FROM dias_plano_conectado WHERE prescricao_id IS NOT NULL AND (? IS NULL OR conta_id = ?)`,
    [blocoId, contaId, contaId],
  );
}

/**
 * Fichas do personal na troca de bloco. Em plano do personal, cada bloco tem as suas: as do bloco
 * que sai são guardadas nele e a semana em uso fica com as do bloco que entra. Em plano do próprio
 * aluno os dias ligados a fichas não dependem do bloco e ficam onde estão; só há o que carregar
 * quando o plano acabou de voltar a ser usado, e aí voltam todas as que ele tinha, em qualquer bloco.
 */
export async function trocarDiasConectados(db: SQLiteDatabaseClient, plano: PlanoEmUso, entraId: string): Promise<void> {
  const dono = plano.prescrito_conta_id ?? null;
  if (dono && plano.bloco_aplicado_id) await guardarDiasConectados(db, plano.bloco_aplicado_id, dono);
  const [origem, chave] = dono
    ? ['bloco_id = ?', entraId]
    : ['bloco_id IN (SELECT id FROM plano_blocos WHERE plano_id = ?)', plano.id];
  const contas = new Set((await db.getAll<{ conta_id: string }>(
    `SELECT DISTINCT conta_id FROM plano_bloco_dias_conectados WHERE ${origem}`, [chave],
  )).map((linha) => linha.conta_id));
  if (dono) contas.add(dono);
  for (const contaId of contas) await db.run('DELETE FROM dias_plano_conectado WHERE conta_id = ?', [contaId]);
  await db.run(
    `INSERT OR REPLACE INTO dias_plano_conectado (conta_id, dia_semana, prescricao_id, nome, estado_rev_aplicado)
     SELECT conta_id, dia_semana, prescricao_id, nome, estado_rev FROM plano_bloco_dias_conectados WHERE ${origem}`,
    [chave],
  );
  // As fichas agora moram na semana em uso; voltam para o bloco quando ele sair.
  await db.run(`DELETE FROM plano_bloco_dias_conectados WHERE ${origem}`, [chave]);
}

/**
 * O plano vai sair de uso: a semana em uso e os dias ligados a fichas (de todas as contas do
 * aparelho) passam para o bloco aplicado dele, de onde voltam se o plano for usado de novo.
 * `paraSync: false` não marca o bloco para subir (plano que não é da conta atual).
 */
export async function guardarSemanaEmUso(db: SQLiteDatabaseClient, plano: PlanoEmUso, agora: string, paraSync = true): Promise<void> {
  if (!plano.bloco_aplicado_id) return;
  await db.run(
    `INSERT INTO plano_bloco_dias (bloco_id, dia_semana, treino_id)
     SELECT ?, dia_semana, treino_id FROM plano_semanal WHERE true
     ON CONFLICT (bloco_id, dia_semana) DO UPDATE SET treino_id = excluded.treino_id`,
    [plano.bloco_aplicado_id],
  );
  await guardarDiasConectados(db, plano.bloco_aplicado_id, null);
  if (paraSync) await db.run('UPDATE plano_blocos SET updated_at = ?, dirty = 1 WHERE id = ?', [agora, plano.bloco_aplicado_id]);
}

/** Nenhum plano tem bloco aplicado: a semana em uso fica vazia até o bloco do dia ser carregado. */
export async function esvaziarSemanaEmUso(db: SQLiteDatabaseClient): Promise<void> {
  await db.run('UPDATE plano_semanal SET treino_id = NULL');
  await db.run('DELETE FROM dias_plano_conectado');
}
