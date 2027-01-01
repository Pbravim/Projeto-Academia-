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
 * - dono é outro exercício do catálogo, ativo:
 *   - a mesma carga também o grava (`idsDaCarga`): cede, e recebe o nome dele em seguida;
 *   - só existe no aparelho (catálogo antigo) e quem chega não está instalado: nada muda
 *     aqui, e o upsert da carga reaproveita a linha;
 *   - nos demais casos fica intacto, e quem chega ganha "(catálogo)".
 */
export async function reservarNomeDoCatalogo(
  database: SQLiteDatabaseClient,
  { id, name, normalizedName }: NomeDeExercicio,
  origem: 'servidor' | { idsDaCarga: ReadonlySet<string> }
): Promise<NomeReservado> {
  const comONomeDele = { name, normalizedName, sinonimo: null };
  const dono = await donoDoNome(database, normalizedName, id);
  if (!dono) return comONomeDele;

  if (dono.deleted_at !== null) {
    await cederNome(database, dono.id);
    return comONomeDele;
  }
  if (origem !== 'servidor' && dono.is_custom === 0) {
    if (origem.idsDaCarga.has(dono.id)) {
      await cederNome(database, dono.id);
      return comONomeDele;
    }
    if (!(await database.getFirst('SELECT id FROM exercises WHERE id = ?', [id]))) return comONomeDele;
  }

  const preferido = `${name} (catálogo)`;
  const ocupado = await donoDoNome(database, normalizeText(preferido), id);
  const alternativo = ocupado ? `${name} (catálogo ${id})` : preferido;
  return { name: alternativo, normalizedName: normalizeText(alternativo), sinonimo: name };
}

/**
 * O desfazer do "(catálogo)": `normalizedName` acabou de ser largado por quem o usava
 * (excluído ou renomeado), e o exercício do catálogo que tinha cedido o nome o recebe de volta.
 */
export async function devolverNomeAoCatalogo(database: SQLiteDatabaseClient, normalizedName: string): Promise<void> {
  const semNome = await database.getFirst<{ id: string; name: string; name_variations: string | null }>(
    `SELECT id, name, name_variations FROM exercises
     WHERE is_custom = 0 AND normalized_name IN (? || ' (catalogo)', ? || ' (catalogo ' || LOWER(id) || ')')`,
    [normalizedName, normalizedName]
  );
  if (!semNome) return;
  const dono = await donoDoNome(database, normalizedName, semNome.id);
  if (dono && dono.deleted_at === null) return;
  if (dono) await cederNome(database, dono.id);

  const variacoes = (JSON.parse(semNome.name_variations ?? '[]') as string[]).filter((v) => normalizeText(v) !== normalizedName);
  await database.run(
    'UPDATE exercises SET name = ?, normalized_name = ?, name_variations = ? WHERE id = ?',
    [semNome.name.replace(/ \(catálogo[^)]*\)$/, ''), normalizedName, JSON.stringify(variacoes), semNome.id]
  );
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
