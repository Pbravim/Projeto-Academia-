import type { TreinoExercicioSyncRow } from '@academia/contracts';

import { FLEXAO_ID, FLEXAO_ID_ANTIGO } from '../../domain/exercises/exercicioUnificado';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

interface ItemLocal {
  id: string;
  treino_id: string;
  exercicio_id: string;
  grupo_id: string | null;
  series_recomendadas: number | null;
  execucoes_recomendadas: number | null;
  carga_padrao: number | null;
  updated_at: string | null;
  deleted_at: string | null;
  dirty: number;
}

export interface GrupoDoTreino { treinoId: string; grupoId: string }

/** `gravar: null` = a linha recebida não entra, e a local fica como está. */
interface Decisao { gravar: TreinoExercicioSyncRow | null; grupo: GrupoDoTreino | null }

/**
 * A flexão já teve dois IDs, e um treino do servidor pode ter os dois, cada um com o seu item. Fica
 * um no ID atual; o outro vai para o antigo, excluído, e sobe assim. O que o usuário mudou aqui e
 * ainda não subiu, edição ou exclusão, vence a linha mais antiga do servidor.
 * Devolve também o grupo que perdeu um item, para `desfazerGruposDeUm`.
 */
export async function resolverItemDaFlexao(database: SQLiteDatabaseClient, r: TreinoExercicioSyncRow): Promise<Decisao> {
  const locais = await database.getAll<ItemLocal>(
    `SELECT id, treino_id, exercicio_id, grupo_id, series_recomendadas, execucoes_recomendadas, carga_padrao, updated_at, deleted_at, dirty
     FROM treino_exercicios WHERE id = ? OR (treino_id = ? AND exercicio_id IN (?, ?))`,
    [r.id, r.treinoId, FLEXAO_ID, FLEXAO_ID_ANTIGO]
  );
  const mesmo = locais.find((i) => i.id === r.id);
  if (mesmo && pendenteMaisNovo(mesmo, r)) return { gravar: null, grupo: null };
  const outro = locais.find((i) => i.id !== r.id && i.exercicio_id === FLEXAO_ID);
  if (!outro) return { gravar: r, grupo: null };

  // O ID antigo só tem lugar para um repetido por treino, e o que está lá pode ainda não ter subido.
  const repetido = locais.find((i) => i.id !== r.id && i.exercicio_id === FLEXAO_ID_ANTIGO);
  const semLugar = repetido?.dirty === 1;
  const perdeu = pendenteMaisNovo(outro, r) || vence(doLocal(outro), doServidor(r));
  if (semLugar && (perdeu || outro.dirty === 1)) return { gravar: null, grupo: null };
  if (repetido && !semLugar) await database.run('DELETE FROM treino_exercicios WHERE id = ?', [repetido.id]);

  const agora = new Date().toISOString();
  if (perdeu) {
    const emUso = r.deletedAt === null;
    return {
      gravar: { ...r, exercicioId: FLEXAO_ID_ANTIGO, updatedAt: emUso ? agora : r.updatedAt, deletedAt: r.deletedAt ?? agora },
      grupo: emUso ? grupoDe(r.treinoId, r.grupoId) : null,
    };
  }
  // `r` volta a ser o escolhido: sai do lugar do repetido antes de o outro entrar.
  if (mesmo) await database.run('DELETE FROM treino_exercicios WHERE id = ?', [r.id]);
  if (semLugar) await database.run('DELETE FROM treino_exercicios WHERE id = ?', [outro.id]);
  else await tirarDoTreino(database, outro.id, agora);
  return { gravar: r, grupo: outro.deleted_at === null ? grupoDe(outro.treino_id, outro.grupo_id) : null };
}

/** Como o app ao remover um exercício: grupo de um só não existe. O método do que ficou é mantido. */
export async function desfazerGruposDeUm(database: SQLiteDatabaseClient, grupos: GrupoDoTreino[]): Promise<void> {
  for (const { treinoId, grupoId } of grupos) {
    await database.run(
      `UPDATE treino_exercicios SET grupo_id = NULL, updated_at = ?, dirty = 1
       WHERE treino_id = ? AND grupo_id = ? AND deleted_at IS NULL
         AND (SELECT COUNT(*) FROM treino_exercicios WHERE treino_id = ? AND grupo_id = ? AND deleted_at IS NULL) = 1`,
      [new Date().toISOString(), treinoId, grupoId, treinoId, grupoId]
    );
  }
}

async function tirarDoTreino(database: SQLiteDatabaseClient, id: string, agora: string): Promise<void> {
  await database.run(
    `UPDATE treino_exercicios SET exercicio_id = ?,
       dirty = CASE WHEN deleted_at IS NULL THEN 1 ELSE dirty END,
       updated_at = CASE WHEN deleted_at IS NULL THEN ? ELSE updated_at END,
       deleted_at = COALESCE(deleted_at, ?)
     WHERE id = ?`,
    [FLEXAO_ID_ANTIGO, agora, agora, id]
  );
}

const grupoDe = (treinoId: string, grupoId: string | null): GrupoDoTreino | null => (grupoId === null ? null : { treinoId, grupoId });

/** Como no servidor: a exclusão leva a hora em `deletedAt`, e `updatedAt` pode estar atrasado. */
const momento = (atualizado: string | null, excluido: string | null): string => [atualizado ?? '', excluido ?? ''].sort()[1];

const pendenteMaisNovo = (local: ItemLocal, r: TreinoExercicioSyncRow): boolean =>
  local.dirty === 1 && momento(local.updated_at, local.deleted_at) > momento(r.updatedAt, r.deletedAt);

/** O mesmo desempate de `unificarFlexao.ts`, para todo aparelho escolher o mesmo item; muda um, muda o outro. */
type Criterios = [emUso: number, emGrupo: number, preenchidos: number, alterado: string];

const criterios = (excluido: string | null, grupo: string | null, prescricao: (number | null)[], alterado: string | null): Criterios =>
  [Number(excluido === null), Number(grupo !== null), prescricao.filter((v) => v !== null).length, alterado ?? ''];

const doLocal = (i: ItemLocal) => ({
  id: i.id, criterios: criterios(i.deleted_at, i.grupo_id, [i.series_recomendadas, i.execucoes_recomendadas, i.carga_padrao], i.updated_at),
});
const doServidor = (r: TreinoExercicioSyncRow) => ({
  id: r.id, criterios: criterios(r.deletedAt, r.grupoId, [r.seriesRecomendadas, r.execucoesRecomendadas, r.cargaPadrao], r.updatedAt),
});

function vence(a: { id: string; criterios: Criterios }, b: { id: string; criterios: Criterios }): boolean {
  const i = a.criterios.findIndex((valor, n) => valor !== b.criterios[n]);
  return i === -1 ? a.id < b.id : a.criterios[i] > b.criterios[i];
}
