import type { ExercicioDePrescricao, PrescricaoRecebida } from '@academia/contracts';

import { Exercise } from '../../domain/exercises/entities/Exercise';
import type { ExerciseRepository } from '../../domain/exercises/repositories/ExerciseRepository';
import { SessaoExercicio } from '../../domain/sessoes/entities/SessaoExercicio';
import { SessaoTreino, type SessaoTreinoPrimitives } from '../../domain/sessoes/entities/SessaoTreino';
import type { SessaoExercicioRepository } from '../../domain/sessoes/repositories/SessaoExercicioRepository';
import type { SessaoTreinoRepository } from '../../domain/sessoes/repositories/SessaoTreinoRepository';
import type { TransactionPort } from '../../domain/shared/ports/TransactionPort';
import { normalizeText } from '../../shared/utils/normalizeText';
import { SessaoJaAtivaError } from '../sessoes/errors/SessaoJaAtivaError';
import { TreinoSemExerciciosError } from '../sessoes/errors/TreinoSemExerciciosError';

import { idLocalDoExercicioPrescrito } from './sessaoPrescritaNaSessaoNormal';

/** Grupo muscular do exercício criado para a ficha: a prescrição não informa o grupo. */
export const GRUPO_DO_EXERCICIO_PRESCRITO = 'Outros';

interface Dependencias {
  /** Abre a sessão prescrita (o registro que o personal recebe) e devolve a ficha em uso. */
  prescricoes: {
    iniciar(prescricaoId: string, sessaoId: string): Promise<{ id: string; ficha: PrescricaoRecebida }>;
    /** Limpa sessões da ficha deixadas abertas por uma sessão cancelada ou finalizada sem séries. */
    descartarAbertas(prescricaoId: string): Promise<void>;
  };
  sessaoTreinoRepository: SessaoTreinoRepository;
  sessaoExercicioRepository: SessaoExercicioRepository;
  exerciseRepository: ExerciseRepository;
  idGenerator: () => string;
  now: () => Date;
  database?: TransactionPort;
}

type Exercicios = Pick<ExerciseRepository, 'findById' | 'findByNormalizedName'>;

/**
 * Exercício do aparelho que representa um exercício da ficha, se já existir:
 * o do catálogo, o criado numa sessão anterior desta ficha ou um do aluno com
 * o mesmo nome (o nome é único no aparelho).
 */
export async function exercicioLocalDoPrescrito(exercicios: Exercicios, item: ExercicioDePrescricao): Promise<Exercise | null> {
  if (!item.proprio) {
    const doCatalogo = await exercicios.findById(item.id);
    if (doCatalogo) return doCatalogo;
  }
  return (await exercicios.findById(idLocalDoExercicioPrescrito(item.id)))
    ?? (await exercicios.findByNormalizedName(normalizeText(item.nome)));
}

/**
 * Inicia a ficha do personal como uma sessão normal: a mesma tela, o mesmo
 * histórico e a mesma evolução das fichas próprias. A sessão normal usa o id da
 * sessão prescrita, e é por ele que, ao finalizar, o resumo vai para o personal.
 */
export class IniciarSessaoPrescritaUseCase {
  constructor(private readonly dependencies: Dependencias) {}

  /**
   * @throws {SessaoJaAtivaError} já existe uma sessão em andamento
   * @throws {TreinoSemExerciciosError} a ficha não tem exercícios
   */
  async execute(prescricaoId: string): Promise<SessaoTreinoPrimitives> {
    const d = this.dependencies;
    // Antes de abrir a sessão prescrita: senão ela ficaria aberta sem sessão normal.
    if (await d.sessaoTreinoRepository.findAtiva()) throw new SessaoJaAtivaError();

    // Sem sessão normal em andamento, qualquer sessão aberta desta ficha ficou para trás.
    await d.prescricoes.descartarAbertas(prescricaoId);
    const { id, ficha } = await d.prescricoes.iniciar(prescricaoId, d.idGenerator());
    if (ficha.exercicios.length === 0) throw new TreinoSemExerciciosError();

    const agora = d.now();
    const sessao = SessaoTreino.create({ id, treinoId: null, treinoNomeSnapshot: ficha.nome, dataHoraInicio: agora });

    const salvar = async () => {
      await d.sessaoTreinoRepository.save(sessao);
      for (const [ordem, item] of ficha.exercicios.entries()) {
        let exercicio = await exercicioLocalDoPrescrito(d.exerciseRepository, item);
        if (!exercicio) {
          exercicio = Exercise.create({
            id: idLocalDoExercicioPrescrito(item.id), name: item.nome, groupMuscles: [GRUPO_DO_EXERCICIO_PRESCRITO],
            category: '', equipment: null, isCustom: true, trackingType: item.tipo, createdAt: agora,
          });
          await d.exerciseRepository.save(exercicio);
        }
        const ex = exercicio.toPrimitives();
        const recomendacao = item.recomendacao ?? {};
        await d.sessaoExercicioRepository.save(SessaoExercicio.create({
          id: d.idGenerator(),
          sessaoTreinoId: id,
          exercicioId: ex.id,
          ordem,
          // O nome é o que o personal escreveu, mesmo quando o exercício do aparelho tem outro.
          nomeSnapshot: item.nome,
          grupoMuscularSnapshot: ex.groupMuscles.join(', '),
          categoriaSnapshot: ex.category,
          equipamentoSnapshot: ex.equipment,
          musculoAlvoSnapshot: ex.musculoAlvo,
          movementPatternSnapshot: ex.movementPattern,
          realizado: false,
          seriesRecomendadas: recomendacao.series ?? null,
          execucoesRecomendadas: recomendacao.repeticoes ?? null,
          cargaPadrao: recomendacao.cargaKg ?? null,
          tempoDescansoSegundos: recomendacao.descansoSegundos ?? null,
          metodo: 'normal',
          grupoId: null,
          trackingTypeSnapshot: item.tipo,
          duracaoRecomendadaSegundos: recomendacao.duracaoSegundos ?? null,
          distanciaRecomendadaMetros: null,
          intensidadeRecomendada: null,
          substituidoPorExercicioId: null,
          substituicaoMotivo: null,
          nomeOriginalSnapshot: null,
        }));
      }
    };
    if (d.database) await d.database.withTransaction(salvar);
    else await salvar();

    return sessao.toPrimitives();
  }
}
