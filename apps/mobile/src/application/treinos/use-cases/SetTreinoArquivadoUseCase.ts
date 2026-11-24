import type { TreinoRepository } from '../../../domain/treinos/repositories/TreinoRepository';

export class SetTreinoArquivadoUseCase {
  constructor(
    private readonly treinoRepository: TreinoRepository,
    private readonly now: () => Date,
  ) {}

  async execute(id: string, arquivado: boolean): Promise<void> {
    await this.treinoRepository.setArquivado(id, arquivado, this.now().toISOString());
  }
}
