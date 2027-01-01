import type { CodigoTreino } from '@academia/contracts';

import { normalizarCodigo } from '../../domain/treinos/codigo/codigoTreino';
import { CodigoTreinoError, type MotivoCodigoTreino } from '../../domain/treinos/codigo/CodigoTreinoError';
import { problemaDoTreino } from '../../domain/treinos/codigo/limitesDoCodigo';
import type { TreinoJsonV1 } from '../../domain/treinos/treino-json/TreinoJsonSchema';
import { CodigosTreinoApiError,type CodigosTreinoClient } from '../../infrastructure/treinos/CodigosTreinoApi';
import { falhaDeRede } from '../../shared/utils/falhaDeRede';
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
  return new CodigoTreinoError(falhaDeRede(erro) ? 'sem_internet' : 'falha');
}

/** O pedido pode ter chegado ao servidor: sem resposta, não se sabe se o código foi criado. */
function semResposta(erro: unknown): boolean {
  if (erro instanceof CodigosTreinoApiError) return erro.status === 0 || erro.status === 408 || erro.status >= 500;
  return falhaDeRede(erro);
}

function codigoNovo(ativos: CodigoTreino[], antes: Set<string>, nome: string) {
  return ativos.find((item) => !antes.has(item.codigo) && item.nome === nome);
}

/**
 * Treino compartilhado por código curto. Nada do que é recebido é guardado, e toda falha sai como
 * `CodigoTreinoError`, sem o código nem o conteúdo.
 */
export class CodigosTreino {
  /** Gerações que ficaram sem resposta, para não criar um segundo código na próxima tentativa. */
  private readonly pendentes = new Map<string, { documento: string; antes: Set<string> }>();

  constructor(private readonly deps: CodigosTreinoDependencies) {}

  /** Gera um código para uma cópia do treino como está agora: o mesmo conteúdo do arquivo de exportação. */
  async gerar(treinoId: string): Promise<CodigoTreino> {
    return this.comConta(async (api, contaId) => {
      const { conteudo } = await this.deps.exportarTreino.execute(treinoId);
      const documento = JSON.parse(conteudo) as TreinoJsonV1;
      const problema = problemaDoTreino(documento);
      if (problema) throw new CodigoTreinoError('treino_invalido', problema);
      return this.enviar(api, `${contaId}:${treinoId}`, conteudo, documento.nome.trim().replace(/\s+/g, ' '));
    }, { 400: 'treino_invalido', 409: 'limite' });
  }

  /** Cria o código uma vez só: se a resposta se perder, procura o que foi criado na lista. */
  private async enviar(api: CodigosTreinoClient, chave: string, documento: string, nome: string): Promise<CodigoTreino> {
    const ativos = await api.listar();
    const pendente = this.pendentes.get(chave);
    const mesmaCopia = pendente?.documento === documento ? pendente : undefined;
    const jaCriado = mesmaCopia && codigoNovo(ativos, mesmaCopia.antes, nome);
    if (jaCriado) {
      this.pendentes.delete(chave);
      return jaCriado;
    }
    const antes = mesmaCopia?.antes ?? new Set(ativos.map((item) => item.codigo));
    try {
      const gerado = await api.gerar(documento);
      this.pendentes.delete(chave);
      return gerado;
    } catch (erro) {
      if (!semResposta(erro)) throw erro;
      this.pendentes.set(chave, { documento, antes });
      const criado = codigoNovo(await api.listar().catch(() => []), antes, nome);
      if (!criado) throw erro;
      this.pendentes.delete(chave);
      return criado;
    }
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

  private async comConta<T>(operacao: (api: CodigosTreinoClient, contaId: string) => Promise<T>, recusas: Recusas = {}): Promise<T> {
    const contaId = this.deps.contaAtual();
    if (!contaId) throw new CodigoTreinoError('sem_conta');
    const conferirConta = () => {
      if (this.deps.contaAtual() !== contaId) throw new CodigoTreinoError('sem_conta');
    };
    try {
      await this.deps.garantirConta();
      conferirConta();
      const resultado = await operacao(this.deps.api(contaId), contaId);
      conferirConta();
      return resultado;
    } catch (erro) {
      throw traduzir(erro, recusas);
    }
  }
}
