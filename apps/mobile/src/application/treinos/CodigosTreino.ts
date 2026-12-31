import type { CodigoTreino } from '@academia/contracts';

import { normalizarCodigo } from '../../domain/treinos/codigo/codigoTreino';
import { CodigoTreinoError, type MotivoCodigoTreino } from '../../domain/treinos/codigo/CodigoTreinoError';
import type { TreinoJsonV1 } from '../../domain/treinos/treino-json/TreinoJsonSchema';
import { CodigosTreinoApiError,type CodigosTreinoClient } from '../../infrastructure/treinos/CodigosTreinoApi';
import { NotAuthenticatedError } from '../auth/AuthSession';

import type { ExportarTreinoUseCase } from './use-cases/ExportarTreinoUseCase';

interface CodigosTreinoDependencies {
  exportarTreino: Pick<ExportarTreinoUseCase, 'execute'>;
  contaAtual: () => string | null;
  /** Garante que os dados em uso no aparelho são os da conta conectada. */
  garantirConta: () => Promise<unknown>;
  /** Cliente preso a uma conta: não usa o token de outra. */
  api: (contaId: string) => CodigosTreinoClient;
}

const MOTIVO_DO_STATUS: Record<number, MotivoCodigoTreino> = {
  0: 'sem_internet',
  408: 'sem_internet',
  429: 'muitas_tentativas',
};

/** Recusas que só fazem sentido numa operação. */
type Recusas = Partial<Record<number, MotivoCodigoTreino>>;

function traduzir(erro: unknown, recusas: Recusas): CodigoTreinoError {
  if (erro instanceof CodigoTreinoError) return erro;
  if (erro instanceof NotAuthenticatedError) return new CodigoTreinoError('sem_conta');
  if (erro instanceof CodigosTreinoApiError) {
    return new CodigoTreinoError(recusas[erro.status] ?? MOTIVO_DO_STATUS[erro.status] ?? 'falha');
  }
  // O fetch sem rede rejeita com TypeError.
  return new CodigoTreinoError(erro instanceof TypeError ? 'sem_internet' : 'falha');
}

/**
 * Treino compartilhado por código curto. Nada do que é recebido é guardado, e toda falha sai como
 * `CodigoTreinoError`, sem o código nem o conteúdo.
 */
export class CodigosTreino {
  constructor(private readonly deps: CodigosTreinoDependencies) {}

  /** Gera um código para uma cópia do treino como está agora: o mesmo conteúdo do arquivo de exportação. */
  async gerar(treinoId: string): Promise<CodigoTreino> {
    return this.comConta(async (api) => {
      const { conteudo } = await this.deps.exportarTreino.execute(treinoId);
      const { nome, exercicios } = JSON.parse(conteudo) as TreinoJsonV1;
      if (nome.trim().length < 2 || exercicios.length < 1 || exercicios.length > 100) {
        throw new CodigoTreinoError('treino_invalido');
      }
      return api.gerar(conteudo);
    }, { 400: 'treino_invalido', 409: 'limite' });
  }

  async listar(): Promise<CodigoTreino[]> {
    return this.comConta((api) => api.listar());
  }

  async cancelar(codigo: string): Promise<void> {
    await this.comConta((api) => api.cancelar(codigo), { 404: 'nao_encontrado' });
  }

  /** O documento do código, como texto: segue para a importação como um JSON colado. */
  async buscar(digitado: string): Promise<string> {
    const codigo = normalizarCodigo(digitado);
    if (!codigo) throw new CodigoTreinoError('formato');
    return this.comConta(async (api) => JSON.stringify(await api.abrir(codigo)), { 404: 'nao_encontrado' });
  }

  private async comConta<T>(operacao: (api: CodigosTreinoClient) => Promise<T>, recusas: Recusas = {}): Promise<T> {
    const contaId = this.deps.contaAtual();
    if (!contaId) throw new CodigoTreinoError('sem_conta');
    const conferirConta = () => {
      if (this.deps.contaAtual() !== contaId) throw new CodigoTreinoError('sem_conta');
    };
    try {
      await this.deps.garantirConta();
      conferirConta();
      const resultado = await operacao(this.deps.api(contaId));
      conferirConta();
      return resultado;
    } catch (erro) {
      throw traduzir(erro, recusas);
    }
  }
}
