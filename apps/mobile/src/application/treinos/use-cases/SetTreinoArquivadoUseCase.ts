import type { TreinoRepository } from '../../../domain/treinos/repositories/TreinoRepository';
import { TreinoNotFoundError } from '../errors/TreinoNotFoundError';

export class SetTreinoArquivadoUseCase {
  constructor(
    private readonly treinoRepository: TreinoRepository,
    private readonly now: () => Date,
  ) {}

  async execute(id: string, arquivado: boolean): Promise<void> {
    const existe = await this.treinoRepository.setArquivado(id, arquivado, this.now().toISOString());
    if (!existe) throw new TreinoNotFoundError(id);
  }
}
