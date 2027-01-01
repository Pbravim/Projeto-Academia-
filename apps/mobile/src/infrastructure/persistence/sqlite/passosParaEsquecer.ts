import { prefixoDaConta } from '../../plano/semanaEmUso';
import { chaveDaListagem } from '../../prescricoes/SQLitePrescricoesLocais';

import type { SQLiteDatabaseClient } from './SQLiteDatabaseClient';

/** O id da conta do último backup. `@sync/account` guarda o e-mail, que uma conta nova pode reaproveitar. */
export const CHAVE_ID_DO_BACKUP = '@sync/conta-id';

/** O que o aparelho não separa por conta e o backup envia: continua aqui, mas sem pendência de envio. */
const BIBLIOTECA = ['exercises', 'treinos', 'treino_exercicios', 'exercise_alternatives', 'planos', 'plano_blocos'];

const texto = (valor: string) => `'${valor.replace(/'/g, "''")}'`;
const comecaCom = (coluna: string, prefixo: string) => `substr(${coluna}, 1, ${prefixo.length}) = ${texto(prefixo)}`;

/**
 * Os comandos que apagam do aparelho o que é de uma conta excluída, fora os registros em uso (de quem cuida
 * `SQLiteDadosPorConta`). As tabelas são achadas pela coluna `conta_id`, então uma nova já entra na limpeza.
 */
export async function passosParaEsquecer(db: SQLiteDatabaseClient, conta: string, ajustes: readonly string[]): Promise<string[]> {
  const passos: string[] = [];

  // Plano do personal adotado por esta conta. Se era o que estava em uso, a semana esvazia e o plano próprio volta.
  const daConta = comecaCom('id', prefixoDaConta(conta));
  const blocos = `(SELECT id FROM plano_blocos WHERE ${comecaCom('plano_id', prefixoDaConta(conta))})`;
  passos.push(
    `UPDATE plano_semanal SET treino_id = NULL WHERE EXISTS (SELECT 1 FROM planos WHERE ${daConta} AND ativo = 1 AND deleted_at IS NULL)`,
    `DELETE FROM plano_bloco_dias_conectados WHERE bloco_id IN ${blocos}`,
    `DELETE FROM plano_bloco_dias WHERE bloco_id IN ${blocos}`,
    `DELETE FROM plano_blocos WHERE ${comecaCom('plano_id', prefixoDaConta(conta))}`,
    `DELETE FROM planos WHERE ${daConta}`,
    `UPDATE planos SET ativo = 1, deleted_at = NULL, bloco_aplicado_id = NULL
      WHERE NOT EXISTS (SELECT 1 FROM planos WHERE ativo = 1 AND deleted_at IS NULL)
        AND id = (SELECT id FROM planos WHERE NOT ${comecaCom('id', 'prescrito:')} ORDER BY deleted_at IS NOT NULL, updated_at DESC, id LIMIT 1)`,
  );

  const tabelas = await db.getAll<{ name: string }>(
    "SELECT m.name FROM sqlite_master m WHERE m.type = 'table' AND EXISTS (SELECT 1 FROM pragma_table_info(m.name) WHERE name = 'conta_id')");
  for (const { name } of tabelas) passos.push(`DELETE FROM "${name}" WHERE conta_id = ${texto(conta)}`);

  // Exercício criado aqui para executar uma ficha da conta; se um treino do aparelho o usa, ele fica com o treino.
  passos.push(`DELETE FROM exercises WHERE ${comecaCom('id', `prescrito-${conta}-`)} AND id NOT IN (SELECT exercicio_id FROM treino_exercicios)`);
  for (const chave of ajustes) passos.push(`DELETE FROM settings WHERE key = ${texto(`${chave}@${conta}`)}`);
  passos.push(`DELETE FROM settings WHERE key = ${texto(chaveDaListagem(conta))}`);
  return passos;
}

/** As pendências de envio do que o aparelho não separa por conta, quando são mesmo da conta excluída. */
export function passosDasPendencias(conta: string, email: string, chaveDoDono: string): string[] {
  // A marca de "última conta que fez backup" é o e-mail dela. Sem a marca, a próxima conta não saberia que o que está
  // pendente era de outra pessoa: as pendências saem junto. Mas não quando outra conta está em uso, ou fez o último
  // backup, com o mesmo e-mail (a pessoa excluiu e se cadastrou de novo): as pendências são dessa.
  const valorDe = (chave: string) => `COALESCE((SELECT value FROM settings WHERE key = ${texto(chave)}), '')`;
  const ultimaDoBackup = `${valorDe('@sync/account')} = ${texto(email)} AND ${valorDe(CHAVE_ID_DO_BACKUP)} IN (${texto(conta)}, '')
    AND ${valorDe(chaveDoDono)} IN (${texto(conta)}, '-', '')`;
  return [
    ...BIBLIOTECA.map((tabela) => `UPDATE ${tabela} SET dirty = 0 WHERE dirty = 1 AND ${ultimaDoBackup}`),
    `UPDATE treinos SET arquivado_dirty = 0 WHERE arquivado_dirty = 1 AND ${ultimaDoBackup}`,
    `DELETE FROM settings WHERE key = '@sync/account' AND ${ultimaDoBackup}`,
    `DELETE FROM settings WHERE key = ${texto(CHAVE_ID_DO_BACKUP)} AND value = ${texto(conta)}`,
  ];
}
