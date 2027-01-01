import { VERSAO_PROVISORIA } from '../../domain/exercises/entities/Exercise';
import { normalizeText } from '../../shared/utils/normalizeText';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

/** Limite do nome na API: acima dele o lote inteiro do sync é recusado. */
const MAXIMO_NOME = 255;

interface NomeDeExercicio {
  id: string;
  name: string;
  normalizedName: string;
  /** Só na linha do servidor: a exclusão que ela traz. */
  deletedAt?: string | null;
}

interface DonoDoNome {
  id: string;
  name: string;
  is_custom: number;
  updated_at: string;
  deleted_at: string | null;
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
 * - dono é do usuário (criado ou editado por ele) e ativo: o do catálogo fica com o nome, e o do
 *   usuário ganha o primeiro "(2)", "(3)"... livre, com aviso pendente (#277). Se quem chega está
 *   excluído, ninguém o vê: o do usuário fica intacto e o do catálogo ganha "(catálogo)";
 * - dono é outro exercício do catálogo, ativo:
 *   - a mesma carga também o grava (`idsDaCarga`): cede, e recebe o nome dele em seguida;
 *   - só existe no aparelho (catálogo antigo) e quem chega não está instalado: nada muda
 *     aqui, e o upsert da carga reaproveita a linha;
 *   - nos demais casos fica intacto, e quem chega ganha "(catálogo)".
 */
export async function reservarNomeDoCatalogo(
  database: SQLiteDatabaseClient,
  chegando: NomeDeExercicio,
  origem: 'servidor' | { idsDaCarga: ReadonlySet<string> }
): Promise<NomeReservado> {
  const { id, name, normalizedName } = chegando;
  const comONomeDele = { name, normalizedName, sinonimo: null };
  const dono = await donoDoNome(database, normalizedName, id);
  if (!dono) return comONomeDele;

  if (dono.deleted_at !== null) {
    await cederNome(database, dono.id);
    return comONomeDele;
  }
  const donoEhDoUsuario = dono.is_custom === 1 || await foiEditadoPeloUsuario(database, dono.id);
  if (donoEhDoUsuario && !(await chegaExcluido(database, chegando, origem))) {
    await renomearDoUsuario(database, dono);
    return comONomeDele;
  }
  if (origem !== 'servidor' && !donoEhDoUsuario) {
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
  return database.getFirst<DonoDoNome>(
    'SELECT id, name, is_custom, updated_at, deleted_at FROM exercises WHERE normalized_name = ? AND id <> ?',
    [normalizedName, excetoId]
  );
}

/** Exercício do catálogo com a marca de edição (#277). */
export async function foiEditadoPeloUsuario(database: SQLiteDatabaseClient, id: string): Promise<boolean> {
  return (await database.getFirst('SELECT id FROM exercises WHERE id = ? AND is_custom = 0 AND editado_pelo_usuario = 1', [id])) !== null;
}

/** A carga não traz de volta o que o usuário excluiu (fora o provisório); o servidor diz na própria linha. */
async function chegaExcluido(
  database: SQLiteDatabaseClient, { id, deletedAt }: NomeDeExercicio, origem: 'servidor' | object
): Promise<boolean> {
  if (origem === 'servidor') return (deletedAt ?? null) !== null;
  const linha = await database.getFirst(
    `SELECT id FROM exercises WHERE id = ? AND deleted_at IS NOT NULL AND catalog_version <> ${VERSAO_PROVISORIA}`, [id]
  );
  return linha !== null;
}

/**
 * O primeiro "(2)", "(3)"... livre. Conta também os excluídos, porque a coluna é UNIQUE para eles, e ignora
 * `excetoId`, o próprio exercício. Nome no limite da API perde o fim, nunca o sufixo.
 */
export async function comSufixoLivre(database: SQLiteDatabaseClient, name: string, excetoId: string): Promise<{ name: string; normalizedName: string }> {
  for (let n = 2; ; n += 1) {
    const sufixo = ` (${n})`;
    // O corte não pode deixar meio par substituto (emoji) no fim.
    const base = name.slice(0, MAXIMO_NOME - sufixo.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd();
    const candidato = base + sufixo;
    const normalizedName = normalizeText(candidato);
    if (!(await donoDoNome(database, normalizedName, excetoId))) return { name: candidato, normalizedName };
  }
}

/**
 * A data de uma renomeação automática: 1 ms depois da versão em que ela se baseia. O sync compara a linha
 * inteira pela data; com a hora atual, um aparelho atrasado venceria uma edição (ou exclusão) mais nova feita
 * em outro. Assim ela vence só a própria base, e dois aparelhos que renomeiam sozinhos chegam à mesma linha.
 * Data ilegível vira a mais antiga possível: perde para qualquer edição de verdade.
 */
export function logoDepoisDe(updatedAt: string | null): string {
  const base = Date.parse(updatedAt ?? '');
  return new Date(Number.isNaN(base) ? 0 : base + 1).toISOString();
}

/**
 * Renomeação com `dirty`: o nome novo sobe para a conta. Treinos e histórico apontam pelo ID, e o nome
 * gravado em sessões já feitas não muda. O nome antigo fica guardado até o aviso ser dispensado.
 */
async function renomearDoUsuario(database: SQLiteDatabaseClient, { id, name, updated_at }: DonoDoNome): Promise<void> {
  const novo = await comSufixoLivre(database, name, id);
  // Renomeado de novo antes de o aviso ser visto: vale o nome que o usuário conhecia.
  await database.run(
    `UPDATE exercises SET nome_antes_do_catalogo = COALESCE(nome_antes_do_catalogo, name),
       name = ?, normalized_name = ?, updated_at = ?, dirty = 1 WHERE id = ?`,
    [novo.name, novo.normalizedName, logoDepoisDe(updated_at), id]
  );
}

export async function cederNome(database: SQLiteDatabaseClient, id: string): Promise<void> {
  const sufixo = ` (${id})`;
  await database.run(
    'UPDATE exercises SET name = name || ?, normalized_name = normalized_name || ? WHERE id = ?',
    [sufixo, sufixo, id]
  );
}
