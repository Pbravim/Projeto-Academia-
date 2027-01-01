import type { ExercicioEvolucao } from '../../domain/dashboard/repositories/DashboardRepository';
import { VERSAO_PROVISORIA } from '../../domain/exercises/entities/Exercise';
import type { TreinosDoCiclo, TreinosDoCicloRepository } from '../../domain/plano/repositories/TreinosDoCicloRepository';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

/**
 * Treinos de um ciclo inteiro. A tela de evolução guarda só as 10 últimas sessões de cada
 * exercício e ignora sessão sem carga; o relatório do ciclo precisa de todas, por isso lê por conta própria.
 */
export class SQLiteTreinosDoCicloRepository implements TreinosDoCicloRepository {
  constructor(private readonly database: Pick<SQLiteDatabaseClient, 'getAll'>) {}

  async desde(inicioIso: string): Promise<TreinosDoCiclo> {
    const sessoes = await this.database.getAll<{ data_hora_inicio: string }>(
      `SELECT data_hora_inicio
         FROM sessao_treinos
        WHERE status = 'finalizada' AND arquivado = 0 AND deleted_at IS NULL AND data_hora_inicio >= ?
        ORDER BY data_hora_inicio ASC`,
      [inicioIso],
    );
    const series = await this.database.getAll<{
      exercicio_id: string; exercicio_nome: string; group_muscle: string; sessao_id: string;
      data_hora_inicio: string; carga_kg: number; repeticoes: number;
    }>(
      `SELECT
         se.exercicio_id,
         COALESCE(e.name, se.nome_snapshot) AS exercicio_nome,
         se.grupo_muscular_snapshot AS group_muscle,
         st.id                      AS sessao_id,
         st.data_hora_inicio,
         sr.carga_kg,
         sr.repeticoes
       FROM sessao_treinos st
       JOIN sessao_exercicios se ON se.sessao_treino_id = st.id AND se.deleted_at IS NULL
       LEFT JOIN exercises e ON e.id = se.exercicio_id AND e.deleted_at IS NULL AND e.catalog_version <> ${VERSAO_PROVISORIA}
       JOIN series_registradas sr ON sr.sessao_exercicio_id = se.id AND sr.deleted_at IS NULL
       WHERE st.status = 'finalizada' AND st.arquivado = 0 AND st.deleted_at IS NULL AND st.data_hora_inicio >= ?
         AND sr.tipo_serie = 'valida'
         AND sr.carga_kg IS NOT NULL AND sr.repeticoes IS NOT NULL
       ORDER BY st.data_hora_inicio ASC, sr.ordem ASC`,
      [inicioIso],
    );

    const porExercicio = new Map<string, ExercicioEvolucao>();
    for (const linha of series) {
      let exercicio = porExercicio.get(linha.exercicio_id);
      if (!exercicio) {
        exercicio = { exercicioId: linha.exercicio_id, exercicioNome: linha.exercicio_nome, groupMuscle: linha.group_muscle, sessoes: [] };
        porExercicio.set(linha.exercicio_id, exercicio);
      }
      let sessao = exercicio.sessoes.find((s) => s.sessaoId === linha.sessao_id);
      if (!sessao) {
        sessao = { sessaoId: linha.sessao_id, dataHoraInicio: linha.data_hora_inicio, melhorOrm: 0, series: [] };
        exercicio.sessoes.push(sessao);
      }
      sessao.series.push({ cargaKg: linha.carga_kg, repeticoes: linha.repeticoes });
    }
    return { sessoes: sessoes.map((s) => ({ dataHoraInicio: s.data_hora_inicio })), exercicios: [...porExercicio.values()] };
  }
}
