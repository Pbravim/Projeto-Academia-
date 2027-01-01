import { SerieRegistrada } from '../../../domain/sessoes/entities/SerieRegistrada';
import { SerieSegmento } from '../../../domain/sessoes/entities/SerieSegmento';
import type { SerieRegistradaRepository } from '../../../domain/sessoes/repositories/SerieRegistradaRepository';
import type { SerieSegmentoRepository } from '../../../domain/sessoes/repositories/SerieSegmentoRepository';
import type { SessaoExercicioRepository } from '../../../domain/sessoes/repositories/SessaoExercicioRepository';
import type { SessaoTreinoRepository } from '../../../domain/sessoes/repositories/SessaoTreinoRepository';
import type { TransactionPort } from '../../../domain/shared/ports/TransactionPort';
import { SessaoEncerradaError } from '../errors/SessaoEncerradaError';
import { SessaoExercicioNotFoundError } from '../errors/SessaoExercicioNotFoundError';

import type { SerieComSegmentos } from './GetSessaoDetalheUseCase';

interface RestaurarSerieUseCaseDependencies {
  serieRegistradaRepository: SerieRegistradaRepository;
  serieSegmentoRepository: SerieSegmentoRepository;
  sessaoExercicioRepository: SessaoExercicioRepository;
  sessaoTreinoRepository: SessaoTreinoRepository;
  database?: TransactionPort;
}

/** Desfaz a exclusão de uma série: regrava o retrato tirado antes de apagar, com os mesmos ids e `ordem`. */
export class RestaurarSerieUseCase {
  constructor(private readonly dependencies: RestaurarSerieUseCaseDependencies) {}

  /**
   * @throws {SessaoExercicioNotFoundError} exercicio da sessao nao encontrado
   * @throws {SessaoEncerradaError} sessao pai ja foi finalizada
   */
  async execute({ segmentos, ...serie }: SerieComSegmentos): Promise<void> {
    const sessaoExercicio = await this.dependencies.sessaoExercicioRepository.findById(serie.sessaoExercicioId);
    if (!sessaoExercicio) throw new SessaoExercicioNotFoundError(serie.sessaoExercicioId);

    const sessao = await this.dependencies.sessaoTreinoRepository.findById(
      sessaoExercicio.toPrimitives().sessaoTreinoId,
    );
    if (!sessao?.isAtiva()) throw new SessaoEncerradaError();

    const regravar = async () => {
      await this.dependencies.serieRegistradaRepository.save(SerieRegistrada.restore(serie));
      for (const segmento of segmentos ?? []) {
        await this.dependencies.serieSegmentoRepository.save(SerieSegmento.restore(segmento));
      }
    };

    if (this.dependencies.database) {
      await this.dependencies.database.withTransaction(regravar);
    } else {
      await regravar();
    }
  }
}
