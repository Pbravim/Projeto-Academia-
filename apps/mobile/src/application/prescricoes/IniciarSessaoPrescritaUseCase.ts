import type { ExercicioDePrescricao, PrescricaoRecebida } from '@academia/contracts';

import { ehProvisorio, Exercise } from '../../domain/exercises/entities/Exercise';
import type { ExerciseRepository } from '../../domain/exercises/repositories/ExerciseRepository';
import { SessaoExercicio } from '../../domain/sessoes/entities/SessaoExercicio';
import { SessaoTreino, type SessaoTreinoPrimitives } from '../../domain/sessoes/entities/SessaoTreino';
import type { SessaoExercicioRepository } from '../../domain/sessoes/repositories/SessaoExercicioRepository';
import type { SessaoTreinoRepository } from '../../domain/sessoes/repositories/SessaoTreinoRepository';
import type { TransactionPort } from '../../domain/shared/ports/TransactionPort';
import { METODOS_EXERCICIO } from '../../domain/treinos/entities/TreinoExercicio';
import { normalizeText } from '../../shared/utils/normalizeText';
import { SessaoJaAtivaError } from '../sessoes/errors/SessaoJaAtivaError';
import { TreinoSemExerciciosError } from '../sessoes/errors/TreinoSemExerciciosError';

import { gruposDaFicha } from './gruposDaFicha';
import { idDoExercicioNaSessao, idLocalDoExercicioPrescrito } from './sessaoPrescritaNaSessaoNormal';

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
export async function exercicioLocalDoPrescrito(exercicios: Exercicios, contaId: string, item: ExercicioDePrescricao): Promise<Exercise | null> {
  if (!item.proprio) {
    const doCatalogo = await exercicios.findById(item.id);
    // O provisório não tem o nome, o grupo nem o tipo de registro certos: vale como ausente.
    if (doCatalogo && !ehProvisorio(doCatalogo.toPrimitives())) return doCatalogo;
  }
  return (await exercicios.findById(idLocalDoExercicioPrescrito(contaId, item.id)))
    ?? (await exercicios.findByNormalizedName(normalizeText(item.nome)));
}

/**
 * Inicia a ficha do personal como uma sessão normal: a mesma tela, o mesmo
 * histórico e a mesma evolução das fichas próprias. A sessão normal usa o id da
 * sessão prescrita, e é por ele que, ao finalizar, o resumo vai para o personal.
 */
export class IniciarSessaoPrescritaUseCase {
  private emCurso: { prescricaoId: string; sessao: Promise<SessaoTreinoPrimitives> } | null = null;

  constructor(private readonly dependencies: Dependencias) {}

  /**
   * @throws {SessaoJaAtivaError} já existe uma sessão em andamento
   * @throws {TreinoSemExerciciosError} a ficha não tem exercícios
   */
  async execute(prescricaoId: string): Promise<SessaoTreinoPrimitives> {
    // Um segundo pedido descartaria a sessão prescrita que o primeiro acabou de abrir: o da mesma ficha recebe o
    // resultado do primeiro, e o de outra espera por ele.
    const anterior = this.emCurso;
    if (anterior?.prescricaoId === prescricaoId) return anterior.sessao;
    const sessao = (anterior?.sessao.catch(() => undefined) ?? Promise.resolve()).then(() => this.iniciar(prescricaoId));
    const atual = { prescricaoId, sessao };
    this.emCurso = atual;
    try {
      return await sessao;
    } finally {
      if (this.emCurso === atual) this.emCurso = null;
    }
  }

  private async iniciar(prescricaoId: string): Promise<SessaoTreinoPrimitives> {
    const d = this.dependencies;
    // Antes de abrir a sessão prescrita: senão ela ficaria aberta sem sessão normal.
    if (await d.sessaoTreinoRepository.findAtiva()) throw new SessaoJaAtivaError();

    // Sem sessão normal em andamento, qualquer sessão aberta desta ficha ficou para trás.
    await d.prescricoes.descartarAbertas(prescricaoId);
    const { id, ficha } = await d.prescricoes.iniciar(prescricaoId, d.idGenerator());
    if (ficha.exercicios.length === 0) throw new TreinoSemExerciciosError();

    const agora = d.now();
    const sessao = SessaoTreino.create({ id, treinoId: null, treinoNomeSnapshot: ficha.nome, dataHoraInicio: agora });

    const grupos = gruposDaFicha(ficha.exercicios);
    const salvar = async () => {
      // De novo, agora na transação: outra sessão pode ter começado enquanto a ficha era consultada.
      if (await d.sessaoTreinoRepository.findAtiva()) throw new SessaoJaAtivaError();
      await d.sessaoTreinoRepository.save(sessao);
      for (const [ordem, item] of ficha.exercicios.entries()) {
        const exercicio = (await exercicioLocalDoPrescrito(d.exerciseRepository, ficha.aluno.id, item))
          ?? (await this.criarExercicio(ficha, item, agora));
        const ex = exercicio.toPrimitives();
        const recomendacao = item.recomendacao ?? {};
        const grupo = grupos[ordem];
        // A tela de grupo lê séries e descanso do primeiro exercício: o grupo inteiro leva o mesmo valor.
        const doGrupo = grupo === undefined ? [recomendacao]
          : ficha.exercicios.filter((_, i) => grupos[i] === grupo).map((e) => e.recomendacao ?? {});
        const series = doGrupo.find((r) => r.series != null)?.series ?? null;
        const descanso = doGrupo.find((r) => r.descansoSegundos != null)?.descansoSegundos ?? null;
        // Método pede carga no segundo degrau; em grupo, exercício sem carga travaria o registro.
        const metodo = grupo !== undefined && item.tipo !== 'reps_load' ? 'normal'
          : METODOS_EXERCICIO.find((m) => m === recomendacao.metodo) ?? 'normal';
        await d.sessaoExercicioRepository.save(SessaoExercicio.create({
          id: idDoExercicioNaSessao(id, item.id),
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
          seriesRecomendadas: series,
          execucoesRecomendadas: recomendacao.repeticoes ?? null,
          cargaPadrao: recomendacao.cargaKg ?? null,
          tempoDescansoSegundos: descanso,
          metodo,
          grupoId: grupo === undefined ? null : `${id}:grupo-${grupo}`,
          // 999 é o teto da sincronização do aluno; acima disso a faixa não é levada.
          ...(recomendacao.repeticoesMax != null && recomendacao.repeticoes != null && recomendacao.repeticoesMax > recomendacao.repeticoes
            && recomendacao.repeticoesMax <= 999
            ? { execucoesMaximas: recomendacao.repeticoesMax } : {}),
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

  /**
   * Cria no aparelho o exercício da ficha. O nome é único no aparelho e um
   * exercício apagado continua ocupando o nome dele; nesse caso o exercício
   * novo leva o nome do personal (ou, ainda colidindo, um trecho do id).
   */
  private async criarExercicio(ficha: PrescricaoRecebida, item: ExercicioDePrescricao, agora: Date): Promise<Exercise> {
    const nomes = [item.nome, `${item.nome} (${ficha.autor.nome})`, `${item.nome} (${item.id.slice(0, 8)})`];
    let falha: unknown;
    for (const name of nomes) {
      const exercicio = Exercise.create({
        id: idLocalDoExercicioPrescrito(ficha.aluno.id, item.id), name, groupMuscles: [GRUPO_DO_EXERCICIO_PRESCRITO],
        category: '', equipment: null, isCustom: true, trackingType: item.tipo, createdAt: agora,
      });
      try {
        await this.dependencies.exerciseRepository.save(exercicio);
        return exercicio;
      } catch (erro) {
        falha = erro;
      }
    }
    throw falha;
  }
}
