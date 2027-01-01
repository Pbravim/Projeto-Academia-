import { normalizeText } from '../../shared/utils/normalizeText';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

interface NomeDeExercicio {
  id: string;
  name: string;
  normalizedName: string;
}

interface NomeReservado {
  name: string;
  normalizedName: string;
  /** O nome de verdade, quando o exercício teve de ser gravado com outro. */
  sinonimo: string | null;
}

/**
 * `normalized_name` é UNIQUE também para linhas excluídas: um exercício do catálogo
 * novo ou renomeado pode bater num nome já em uso. Sem tratar, o erro desfaz a
 * transação inteira (carga do catálogo ou sync). Devolve o nome que dá para gravar:
 *
 * - dono excluído: cede o nome (fica com o ID no fim);
 * - dono é um personalizado ativo: fica intacto, e o do catálogo ganha "(catálogo)";
 * - dono é outro exercício do catálogo, ativo (só acontece se o usuário o renomeou ou
 *   se é de um catálogo antigo): na carga, cede o nome a quem já está instalado, e a
 *   própria carga devolve o dele em seguida; se quem chega não está instalado, nada
 *   muda aqui e o upsert reaproveita a linha. Vindo do servidor, quem chega ganha "(catálogo)".
 */
export async function reservarNomeDoCatalogo(
  database: SQLiteDatabaseClient,
  { id, name, normalizedName }: NomeDeExercicio,
  origem: 'carga' | 'servidor'
): Promise<NomeReservado> {
  const comONomeDele = { name, normalizedName, sinonimo: null };
  const dono = await donoDoNome(database, normalizedName, id);
  if (!dono) return comONomeDele;

  if (dono.deleted_at !== null) {
    await cederNome(database, dono.id);
    return comONomeDele;
  }
  if (origem === 'carga' && dono.is_custom === 0) {
    const instalado = await database.getFirst<{ id: string }>('SELECT id FROM exercises WHERE id = ?', [id]);
    if (instalado) await cederNome(database, dono.id);
    return comONomeDele;
  }

  const preferido = `${name} (catálogo)`;
  const ocupado = await donoDoNome(database, normalizeText(preferido), id);
  const alternativo = ocupado ? `${name} (catálogo ${id})` : preferido;
  return { name: alternativo, normalizedName: normalizeText(alternativo), sinonimo: name };
}

/** Acrescenta o nome de verdade aos sinônimos, sem repetir. */
export function comSinonimo(variacoes: string[], sinonimo: string | null): string[] {
  return sinonimo === null || variacoes.includes(sinonimo) ? variacoes : [...variacoes, sinonimo];
}

function donoDoNome(database: SQLiteDatabaseClient, normalizedName: string, excetoId: string) {
  return database.getFirst<{ id: string; is_custom: number; deleted_at: string | null }>(
    'SELECT id, is_custom, deleted_at FROM exercises WHERE normalized_name = ? AND id <> ?',
    [normalizedName, excetoId]
  );
}

async function cederNome(database: SQLiteDatabaseClient, id: string): Promise<void> {
  const sufixo = ` (${id})`;
  await database.run(
    'UPDATE exercises SET name = name || ?, normalized_name = normalized_name || ? WHERE id = ?',
    [sufixo, sufixo, id]
  );
}
