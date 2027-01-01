import { VERSAO_PROVISORIA } from '../../../domain/exercises/entities/Exercise';
import { FLEXAO_ID, FLEXAO_ID_ANTIGO } from '../../../domain/exercises/exercicioUnificado';

const ANTIGO = `'${FLEXAO_ID_ANTIGO}'`;
const ATUAL = `'${FLEXAO_ID}'`;
const AGORA = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;
const trocado = (coluna: string) => `CASE ${coluna} WHEN ${ANTIGO} THEN ${ATUAL} ELSE ${coluna} END`;
/** Linhas de alternativas que citam o antigo, sem o par que viraria o exercício apontando para si. */
const PARES = `(exercicio_id = ${ANTIGO} OR alternativa_id = ${ANTIGO}) AND ${trocado('exercicio_id')} <> ${trocado('alternativa_id')}`;
const ALTERNATIVAS_DO_CATALOGO = ['exercise_equivalent_alternatives', 'exercise_muscle_group_alternatives'];

/** O que o 045 provisório recebe do 007, além do nome. A mídia fica de fora: a que ele já tem vale. */
const DADOS = ['group_muscle', 'category', 'equipment', 'load_unit', 'musculo_alvo', 'movement_pattern', 'stabilizers', 'execution_type',
  'name_variations', 'primary_equipment', 'secondary_equipment', 'catalog_version', 'tracking_type'];

/**
 * O histórico passa para o exercício atual. Não marca para envio: numa linha já gravada o servidor
 * ignora `exercicioId`, embora grave `substituidoPorExercicioId` quando ela sobe por outra edição.
 * A que voltar dele com o ID antigo é trocada de novo na entrada.
 */
export const PASSOS_DAS_SESSOES = ['exercicio_id', 'substituido_por_exercicio_id']
  .map((coluna) => `UPDATE sessao_exercicios SET ${coluna} = ${ATUAL} WHERE ${coluna} = ${ANTIGO}`);

/**
 * Junta os dois IDs da flexão de braço no do catálogo. O antigo fica como linha excluída e sem o
 * nome: o item repetido de um treino aponta para ela até subir como excluído (chave estrangeira).
 */
export const migracaoUnificarFlexao = [
  // O atual nasce da linha antiga quando não existe, inclusive excluído, se o usuário a excluiu.
  // Se existe só como provisório ("Exercício indisponível"), recebe os dados dela.
  `INSERT INTO exercises (id, name, normalized_name, is_custom, created_at, updated_at, media_online, media_local, deleted_at, dirty, ${DADOS.join(', ')})
   SELECT ${ATUAL}, name || ' (${FLEXAO_ID})', normalized_name || ' (${FLEXAO_ID})', is_custom, created_at, updated_at, media_online, media_local, deleted_at, dirty, ${DADOS.join(', ')}
   FROM exercises WHERE id = ${ANTIGO} AND NOT EXISTS (SELECT 1 FROM exercises WHERE id = ${ATUAL} AND catalog_version <> ${VERSAO_PROVISORIA})
   ON CONFLICT(id) DO UPDATE SET ${['name', 'normalized_name', ...DADOS].map((c) => `${c} = excluded.${c}`).join(', ')}`,
  // Mídia preenche só o que falta. Quem excluiu um dos dois repetidos continua usando a flexão.
  `UPDATE exercises SET
     media_online = COALESCE(media_online, (SELECT media_online FROM exercises WHERE id = ${ANTIGO})),
     media_local = COALESCE(media_local, (SELECT media_local FROM exercises WHERE id = ${ANTIGO})),
     deleted_at = CASE WHEN EXISTS (SELECT 1 FROM exercises WHERE id = ${ANTIGO} AND deleted_at IS NULL) THEN NULL ELSE deleted_at END
   WHERE id = ${ATUAL}`,
  `UPDATE exercises SET name = name || ' (${FLEXAO_ID_ANTIGO})', normalized_name = normalized_name || ' (${FLEXAO_ID_ANTIGO})'
   WHERE id = ${ANTIGO} AND normalized_name NOT LIKE '% (${FLEXAO_ID_ANTIGO})'`,
  `UPDATE exercises SET name = REPLACE(name, ' (${FLEXAO_ID})', ''), normalized_name = REPLACE(normalized_name, ' (${FLEXAO_ID})', '')
   WHERE id = ${ATUAL} AND normalized_name LIKE '% (${FLEXAO_ID})'
     AND NOT EXISTS (SELECT 1 FROM exercises o WHERE o.normalized_name = REPLACE(exercises.normalized_name, ' (${FLEXAO_ID})', ''))`,
  `UPDATE exercises SET name = 'Flexao de Braco', normalized_name = 'flexao de braco'
   WHERE id = ${ATUAL} AND normalized_name LIKE 'flexao de braco (%'
     AND NOT EXISTS (SELECT 1 FROM exercises WHERE normalized_name = 'flexao de braco')`,

  // Treino com os dois: UNIQUE(treino_id, exercicio_id) só deixa um, e o outro sobe como excluído. Fica,
  // nesta ordem, o que está em uso, em grupo (o bi-set que o usuário montou), com mais de séries,
  // repetições e carga preenchidas, de menor ID. A data da alteração não entra: um aparelho que ainda não
  // baixou a última edição escolheria outro item, e cada um excluiria o do outro. O sync usa o mesmo
  // desempate (`itemRepetidoDaFlexao.ts`); muda um, muda o outro.
  `CREATE TABLE _itens_da_flexao AS SELECT * FROM treino_exercicios
   WHERE exercicio_id IN (${ANTIGO}, ${ATUAL}) AND treino_id IN (SELECT treino_id FROM treino_exercicios WHERE exercicio_id = ${ANTIGO})`,
  'DELETE FROM treino_exercicios WHERE id IN (SELECT id FROM _itens_da_flexao)',
  `UPDATE _itens_da_flexao SET exercicio_id = CASE WHEN id = (
     SELECT i.id FROM _itens_da_flexao i WHERE i.treino_id = _itens_da_flexao.treino_id
     ORDER BY i.deleted_at IS NOT NULL, i.grupo_id IS NULL,
       (i.series_recomendadas IS NULL) + (i.execucoes_recomendadas IS NULL) + (i.carga_padrao IS NULL),
       i.id LIMIT 1
   ) THEN ${ATUAL} ELSE ${ANTIGO} END`,
  `UPDATE _itens_da_flexao SET deleted_at = ${AGORA}, updated_at = ${AGORA}, dirty = 1 WHERE exercicio_id = ${ANTIGO} AND deleted_at IS NULL`,
  'INSERT INTO treino_exercicios SELECT * FROM _itens_da_flexao',
  // Como o app ao remover um exercício: grupo de um só não existe. O método do que ficou é mantido.
  `UPDATE treino_exercicios SET grupo_id = NULL, updated_at = ${AGORA}, dirty = 1
   WHERE deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM _itens_da_flexao i WHERE i.exercicio_id = ${ANTIGO} AND i.treino_id = treino_exercicios.treino_id AND i.grupo_id = treino_exercicios.grupo_id)
     AND (SELECT COUNT(*) FROM treino_exercicios o WHERE o.treino_id = treino_exercicios.treino_id AND o.grupo_id = treino_exercicios.grupo_id AND o.deleted_at IS NULL) = 1`,
  'DROP TABLE _itens_da_flexao',

  ...PASSOS_DAS_SESSOES,

  `INSERT INTO exercise_alternatives (exercicio_id, alternativa_id, updated_at, deleted_at, dirty, server_rev)
   SELECT ${trocado('exercicio_id')}, ${trocado('alternativa_id')}, updated_at, deleted_at, dirty, server_rev FROM exercise_alternatives WHERE ${PARES}
   ON CONFLICT(exercicio_id, alternativa_id) DO UPDATE SET
     updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, dirty = excluded.dirty, server_rev = excluded.server_rev
   WHERE COALESCE(excluded.updated_at, '') > COALESCE(exercise_alternatives.updated_at, '')`,
  ...ALTERNATIVAS_DO_CATALOGO.map((tabela) => `INSERT OR IGNORE INTO ${tabela} (exercicio_id, alternativa_id)
   SELECT ${trocado('exercicio_id')}, ${trocado('alternativa_id')} FROM ${tabela} WHERE ${PARES}`),
  ...['exercise_alternatives', ...ALTERNATIVAS_DO_CATALOGO].map((tabela) => `DELETE FROM ${tabela} WHERE exercicio_id = ${ANTIGO} OR alternativa_id = ${ANTIGO}`),

  `UPDATE exercises SET deleted_at = ${AGORA} WHERE id = ${ANTIGO} AND deleted_at IS NULL`,
].join(';\n');
