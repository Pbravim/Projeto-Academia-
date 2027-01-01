import type { ExercisePrimitives } from '../../domain/exercises/entities/Exercise';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

/**
 * `normalized_name` é UNIQUE também para linhas excluídas: um exercício do
 * catálogo que muda de nome, ou que é novo, pode bater num que o usuário criou.
 * Sem tratar, o erro desfaz a transação da carga e o aparelho não recebe NADA
 * do catálogo novo. Devolve o exercício com o nome que dá para gravar:
 *
 * - dono do nome excluído: a linha excluída cede o nome (fica com o ID no fim);
 * - dono ativo e exercício já instalado: o do usuário fica intacto, o do catálogo
 *   mantém o nome que já tinha e ganha o nome novo como sinônimo;
 * - dono ativo e exercício ainda não instalado: nada muda aqui; o upsert decide.
 */
export async function reservarNomeDoCatalogo(
  database: SQLiteDatabaseClient,
  exercicio: ExercisePrimitives
): Promise<ExercisePrimitives> {
  const dono = await database.getFirst<{ id: string; is_custom: number; deleted_at: string | null }>(
    'SELECT id, is_custom, deleted_at FROM exercises WHERE normalized_name = ? AND id <> ?',
    [exercicio.normalizedName, exercicio.id]
  );
  if (!dono) return exercicio;

  const instalado = await database.getFirst<{ name: string; normalized_name: string }>(
    'SELECT name, normalized_name FROM exercises WHERE id = ?',
    [exercicio.id]
  );

  if (dono.deleted_at !== null && (instalado || dono.is_custom === 1)) {
    const sufixo = ` (${dono.id})`;
    await database.run(
      'UPDATE exercises SET name = name || ?, normalized_name = normalized_name || ? WHERE id = ?',
      [sufixo, sufixo, dono.id]
    );
    return exercicio;
  }
  if (!instalado) return exercicio;

  return {
    ...exercicio,
    name: instalado.name,
    normalizedName: instalado.normalized_name,
    nameVariations: [...exercicio.nameVariations, exercicio.name],
  };
}
