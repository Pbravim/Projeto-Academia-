import type { TreinoRepository } from '../../../domain/treinos/repositories/TreinoRepository';
import { TreinoNotFoundError } from '../errors/TreinoNotFoundError';

export class SetTreinoArquivadoUseCase {
  constructor(private readonly treinoRepository: TreinoRepository) {}

  async execute(id: string, arquivado: boolean): Promise<void> {
    const existe = await this.treinoRepository.setArquivado(id, arquivado);
    if (!existe) throw new TreinoNotFoundError(id);
  }
}
