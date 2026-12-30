import { type PosicaoNoPlano, posicaoNoPlano } from '../../../domain/plano/entities/Plano';
import type { PlanoRepository } from '../../../domain/plano/repositories/PlanoRepository';

/**
 * Confere em que bloco do plano o aluno está hoje e, se o bloco mudou desde a
 * última vez, passa a usar a semana modelo do bloco novo. Devolve a posição no
 * plano (ou `null` sem plano).
 */
export class AplicarBlocoDoDiaUseCase {
  constructor(private readonly planoRepository: PlanoRepository) {}

  async execute(hoje: Date = new Date()): Promise<{ posicao: PosicaoNoPlano; trocouDeBloco: boolean } | null> {
    const plano = await this.planoRepository.getAtivo();
    if (!plano) return null;
    const posicao = posicaoNoPlano(plano, hoje);
    if (!posicao) return null;
    const trocouDeBloco = posicao.bloco.id !== plano.blocoAplicadoId
      ? await this.planoRepository.aplicarBloco(posicao.bloco.id)
      : false;
    return { posicao, trocouDeBloco };
  }
}
