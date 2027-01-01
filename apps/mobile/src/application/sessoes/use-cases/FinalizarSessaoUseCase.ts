import type { SessaoTreinoPrimitives } from '../../../domain/sessoes/entities/SessaoTreino';
import type { SessaoTreinoRepository } from '../../../domain/sessoes/repositories/SessaoTreinoRepository';
import type { TransactionPort } from '../../../domain/shared/ports/TransactionPort';
import { naTransacao } from '../../shared/naTransacao';
import { SessaoEncerradaError } from '../errors/SessaoEncerradaError';
import { SessaoNotFoundError } from '../errors/SessaoNotFoundError';

interface FinalizarSessaoUseCaseDependencies {
  sessaoTreinoRepository: SessaoTreinoRepository;
  now: () => Date;
  /** A transação cobre só ler e salvar a sessão; `aoFinalizar` fala com a rede e fica fora. */
  database?: TransactionPort;
  /**
   * Chamado depois de a sessão estar salva como finalizada (ex.: mandar o resumo
   * da ficha prescrita ao personal). Uma falha aqui nunca desfaz a finalização.
   */
  aoFinalizar?: (sessao: SessaoTreinoPrimitives) => Promise<void>;
  registrarErro?: (erro: unknown) => void;
}

/** Encerra uma sessao de treino ativa, registrando dataHoraFim e mudando status para "finalizada". */
export class FinalizarSessaoUseCase {
  constructor(private readonly dependencies: FinalizarSessaoUseCaseDependencies) {}

  /** @throws {SessaoNotFoundError} sessao nao encontrada */
  async execute(sessaoId: string): Promise<SessaoTreinoPrimitives> {
    const primitivos = await naTransacao(this.dependencies.database, async () => {
      const sessao = await this.dependencies.sessaoTreinoRepository.findById(sessaoId);
      if (!sessao) throw new SessaoNotFoundError(sessaoId);
      if (!sessao.isAtiva()) throw new SessaoEncerradaError();

      const finalizada = sessao.finalizar(this.dependencies.now());
      await this.dependencies.sessaoTreinoRepository.save(finalizada);
      return finalizada.toPrimitives();
    });
    try {
      await this.dependencies.aoFinalizar?.(primitivos);
    } catch (erro) {
      this.dependencies.registrarErro?.(erro);
    }
    return primitivos;
  }
}
