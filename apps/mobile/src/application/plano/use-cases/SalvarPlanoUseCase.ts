import { dataLocalIso, type EstruturaPlano, precisaDeDataInicio } from '../../../domain/plano/entities/EstruturaPlano';
import { type Plano, type PosicaoNoPlano, posicaoNoPlano } from '../../../domain/plano/entities/Plano';
import type { PlanoRepository } from '../../../domain/plano/repositories/PlanoRepository';

/**
 * Grava a estrutura do plano e já deixa em uso a semana do bloco em que o aluno
 * está hoje. Plano que anda no calendário e veio sem data começa hoje.
 */
export class SalvarPlanoUseCase {
  constructor(private readonly planoRepository: PlanoRepository) {}

  async execute(estrutura: EstruturaPlano, hoje: Date = new Date()): Promise<{ plano: Plano; posicao: PosicaoNoPlano | null }> {
    const dataInicio = estrutura.dataInicio ?? (precisaDeDataInicio(estrutura.blocos) ? dataLocalIso(hoje) : null);
    const salvo = await this.planoRepository.salvarEstrutura({ ...estrutura, dataInicio });
    const posicao = posicaoNoPlano(salvo, hoje);
    if (posicao && posicao.bloco.id !== salvo.blocoAplicadoId) {
      await this.planoRepository.aplicarBloco(posicao.bloco.id);
      return { plano: { ...salvo, blocoAplicadoId: posicao.bloco.id }, posicao };
    }
    return { plano: salvo, posicao };
  }
}
