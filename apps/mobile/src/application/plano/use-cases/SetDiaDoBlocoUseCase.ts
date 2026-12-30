import type { DiaSemana } from '../../../domain/plano/entities/DiaSemana';
import type { PlanoRepository } from '../../../domain/plano/repositories/PlanoRepository';
import type { PlanoSemanalRepository } from '../../../domain/plano/repositories/PlanoSemanalRepository';

/**
 * Muda um dia da semana modelo de um bloco. No bloco em uso isso é mudar o
 * Plano da Semana (com tudo o que ele já faz); nos outros, só a semana guardada.
 */
export class SetDiaDoBlocoUseCase {
  constructor(
    private readonly planoRepository: PlanoRepository,
    private readonly planoSemanalRepository: PlanoSemanalRepository,
  ) {}

  async execute(blocoId: string, dia: DiaSemana, treinoId: string | null): Promise<void> {
    const normalizado = typeof treinoId === 'string' && treinoId.trim() === '' ? null : treinoId;
    const plano = await this.planoRepository.getAtivo();
    if (plano?.blocoAplicadoId === blocoId) {
      await this.planoSemanalRepository.setDia(dia, normalizado);
      return;
    }
    await this.planoRepository.setDiaDoBloco(blocoId, dia, normalizado);
  }
}
