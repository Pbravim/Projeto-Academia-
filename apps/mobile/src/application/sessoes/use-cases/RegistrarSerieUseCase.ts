import { ehCargaOpcional } from '../../../domain/exercises/cargaOpcional';
import { SerieRegistrada, type SerieRegistradaPrimitives } from '../../../domain/sessoes/entities/SerieRegistrada';
import { SerieSegmento } from '../../../domain/sessoes/entities/SerieSegmento';
import { SessaoExercicio, type SessaoExercicioPrimitives } from '../../../domain/sessoes/entities/SessaoExercicio';
import { SessaoValidationError } from '../../../domain/sessoes/errors/SessaoValidationError';
import type { SerieRegistradaRepository } from '../../../domain/sessoes/repositories/SerieRegistradaRepository';
import type { SerieSegmentoRepository } from '../../../domain/sessoes/repositories/SerieSegmentoRepository';
import type { SessaoExercicioRepository } from '../../../domain/sessoes/repositories/SessaoExercicioRepository';
import type { SessaoTreinoRepository } from '../../../domain/sessoes/repositories/SessaoTreinoRepository';
import type { TransactionPort } from '../../../domain/shared/ports/TransactionPort';
import type { TreinoExercicioRepository } from '../../../domain/treinos/repositories/TreinoExercicioRepository';
import { SessaoEncerradaError } from '../errors/SessaoEncerradaError';
import { SessaoExercicioNotFoundError } from '../errors/SessaoExercicioNotFoundError';

export interface RegistrarSerieSegmentoInput {
  cargaKg: number;
  repeticoes: number;
  descansoSegundos?: number;
}

export interface RegistrarSerieInput {
  /**
   * Id da série, quando quem chama pode precisar repetir o pedido: repetir com o mesmo id grava a mesma série
   * (com os valores do último pedido), nunca uma segunda.
   */
  id?: string;
  sessaoExercicioId: string;
  cargaKg?: number;
  repeticoes?: number;
  duracaoSegundos?: number;
  distanciaMetros?: number;
  intensidade?: number;
  tipoSerie?: 'valida' | 'aquecimento';
  observacao?: string;
  /** Degraus (drop set/rest-pause/piramide) criados junto com a serie-mae, ordem 2..n. */
  segmentos?: RegistrarSerieSegmentoInput[];
}

interface RegistrarSerieUseCaseDependencies {
  sessaoTreinoRepository: SessaoTreinoRepository;
  sessaoExercicioRepository: SessaoExercicioRepository;
  serieRegistradaRepository: SerieRegistradaRepository;
  serieSegmentoRepository: SerieSegmentoRepository;
  treinoExercicioRepository: TreinoExercicioRepository;
  idGenerator: () => string;
  database?: TransactionPort;
}

/** Registra uma serie em um exercicio da sessao ativa. */
export class RegistrarSerieUseCase {
  constructor(private readonly dependencies: RegistrarSerieUseCaseDependencies) {}

  /**
   * A ordem da serie e atribuida automaticamente (maior ordem ja usada + 1, dentro do sessaoExercicio).
   * @throws {SessaoExercicioNotFoundError} exercicio da sessao nao encontrado
   * @throws {SessaoEncerradaError} sessao pai ja foi finalizada
   * @throws {SerieValidationError} cargaKg < 0 ou repeticoes < 1
   */
  async execute(input: RegistrarSerieInput): Promise<SerieRegistradaPrimitives> {
    // A leitura também fica na transação: enquanto espera a vez, outra gravação pode mudar o exercício ou a sessão.
    const { database } = this.dependencies;
    return database ? database.withTransaction(() => this.registrar(input)) : this.registrar(input);
  }

  private async registrar(input: RegistrarSerieInput): Promise<SerieRegistradaPrimitives> {
    const sessaoExercicio = await this.dependencies.sessaoExercicioRepository.findById(
      input.sessaoExercicioId
    );
    if (!sessaoExercicio) throw new SessaoExercicioNotFoundError(input.sessaoExercicioId);

    const sessao = await this.dependencies.sessaoTreinoRepository.findById(
      sessaoExercicio.toPrimitives().sessaoTreinoId
    );
    if (!sessao?.isAtiva()) throw new SessaoEncerradaError();

    // Segmentos (degraus) so existem para reps_load — mesma invariante de
    // RegistrarSegmentoUseCase. Falha antes de gravar: nenhuma serie
    // deve ser gravada sob uma mae que nao aceita degrau (achado #3, revisao 1).
    if ((input.segmentos?.length ?? 0) > 0 && sessaoExercicio.toPrimitives().trackingTypeSnapshot !== 'reps_load') {
      throw new SessaoValidationError('Segmentos so existem para exercicios de carga x repeticoes.');
    }

    // MAX(ordem)+1, nao COUNT+1: deletar uma serie do meio (soft-delete) deixa um gap;
    // COUNT+1 reutilizaria um ordem ja existente e duplicaria a coluna `Serie` no CSV.
    const maxOrdem = await this.dependencies.serieRegistradaRepository.maxOrdemBySessaoExercicioId(
      input.sessaoExercicioId
    );
    // Pedido repetido que na verdade já tinha entrado: a série é a mesma, no mesmo lugar.
    const anterior = input.id ? await this.dependencies.serieRegistradaRepository.findById(input.id) : null;
    const sePrimitives = sessaoExercicio.toPrimitives();
    const serie = SerieRegistrada.create({
      id: input.id ?? this.dependencies.idGenerator(),
      sessaoExercicioId: input.sessaoExercicioId,
      tipoSerie: input.tipoSerie ?? 'valida',
      ordem: anterior?.toPrimitives().ordem ?? maxOrdem + 1,
      cargaKg: input.cargaKg,
      repeticoes: input.repeticoes,
      duracaoSegundos: input.duracaoSegundos,
      distanciaMetros: input.distanciaMetros,
      intensidade: input.intensidade,
      observacao: input.observacao,
      trackingType: sePrimitives.trackingTypeSnapshot as 'reps_load' | 'cardio' | 'hold' | 'reps_only',
      cargaOpcional: ehCargaOpcional(sePrimitives.exercicioId),
    });
    await this.dependencies.serieRegistradaRepository.save(serie);
    if (anterior) await this.dependencies.serieSegmentoRepository.deleteBySerieIds([serie.toPrimitives().id]);

    for (const [index, segmentoInput] of (input.segmentos ?? []).entries()) {
      const segmento = SerieSegmento.create({
        id: this.dependencies.idGenerator(),
        serieId: serie.toPrimitives().id,
        ordem: index + 2,
        cargaKg: segmentoInput.cargaKg,
        repeticoes: segmentoInput.repeticoes,
        descansoSegundos: segmentoInput.descansoSegundos,
      });
      await this.dependencies.serieSegmentoRepository.save(segmento);
    }

    // Move atualizarCargaSeNecessario inside transaction for atomicity
    const gravada = { ...input, cargaKg: serie.toPrimitives().cargaKg ?? undefined };
    await this.atualizarCargaSeNecessario(gravada, sePrimitives, sessao.toPrimitives().treinoId);

    return serie.toPrimitives();
  }

  private async atualizarCargaSeNecessario(
    input: RegistrarSerieInput,
    se: SessaoExercicioPrimitives,
    treinoId: string | null
  ): Promise<void> {
    if (input.repeticoes == null || input.cargaKg == null) return;
    if (se.execucoesRecomendadas == null) return;
    if (input.repeticoes < se.execucoesRecomendadas) return;
    if (se.cargaPadrao != null && input.cargaKg <= se.cargaPadrao) return;

    // Atualiza snapshot da sessao para refletir imediatamente na UI
    const seAtualizado = SessaoExercicio.restore({ ...se, cargaPadrao: input.cargaKg });
    await this.dependencies.sessaoExercicioRepository.save(seAtualizado);

    // Sessao sem treino (#33): nao ha template para pre-preencher — o snapshot
    // da sessao ja foi atualizado acima, e e o suficiente para essa sessao.
    if (treinoId == null) return;

    // Atualiza template do treino para pre-preencher proximas sessoes
    const te = await this.dependencies.treinoExercicioRepository.findByTreinoIdAndExercicioId(
      treinoId,
      se.exercicioId
    );
    if (!te) return;

    const tep = te.toPrimitives();
    await this.dependencies.treinoExercicioRepository.updateRecomendacoes(
      tep.id,
      tep.seriesRecomendadas,
      tep.execucoesRecomendadas,
      input.cargaKg,
      tep.tempoDescansoSegundos
    );
  }
}
