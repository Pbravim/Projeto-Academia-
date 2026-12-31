import type { PlanoPrescritoRecebido, PosicaoDoAlunoNoPlano, PrescricaoRecebida } from '@academia/contracts';

import { ErroDaApi } from '../../api/cliente';
import { gerarId } from '../fichas/id';
import type { Montagem } from '../fichas/montagem';
import { PublicacaoDe } from '../fichas/publicacaoBase';

import {
  ehRascunhoDoPlano, errosDoPlano, montarPlano, mudancasNosBlocos, planoVazio, type RascunhoDoPlano, rascunhoDoPlano,
} from './rascunho';

export const rascunhosDePlano = (montagem: Montagem) => montagem.rascunhos.dePlanos(ehRascunhoDoPlano);

/** Só ficha que não foi retirada nem arquivada entra num dia do plano (regra da API). */
export const fichasDisponiveis = (fichas: PrescricaoRecebida[]) => fichas.filter((ficha) => !ficha.arquivada && !ficha.retiradaEm);

/** O rascunho de um plano (novo ou já publicado) até a publicação. */
export class PublicacaoDoPlano extends PublicacaoDe<RascunhoDoPlano> {
  /** Fichas do vínculo que podem ir para o plano; `null` enquanto não chegaram. */
  disponiveis: string[] | null = null;
  /** O plano publicado como foi lido por último. */
  publicado?: PlanoPrescritoRecebido;
  /** Onde o aluno continua, escolhido na confirmação; só vai à API quando os blocos mudam. */
  posicao: PosicaoDoAlunoNoPlano | null = null;
  /** A API recusou pedindo a posição (sua comparação dos blocos difere da da tela): daqui em diante ela é pedida. */
  servidorPediuPosicao = false;

  constructor(
    montagem: Montagem,
    vinculoId: string,
    readonly plano?: PlanoPrescritoRecebido,
    novoId: () => string = gerarId,
    lerPlanos?: () => Promise<PlanoPrescritoRecebido[]>,
  ) {
    super({
      reler: async () => {
        const atual = (await lerPlanos?.())?.find((item) => item.id === plano?.id);
        if (atual) this.publicado = atual;
        return atual?.versao;
      },
      o: 'plano', rascunhos: rascunhosDePlano(montagem), vinculoId, publicadoId: plano?.id, aoEnviar: montagem.aoEnviar, novoId,
      inicial: () => (plano ? rascunhoDoPlano(plano) : planoVazio()),
      enviar: (rascunho) => {
        const conteudo = montarPlano(rascunho);
        const posicaoDoAluno = this.pedePosicao(rascunho) ? this.posicao : null;
        return plano
          ? montagem.api.atualizarPlano(plano.id, {
            ...conteudo, versaoBase: rascunho.versaoBase ?? plano.versao, ...(posicaoDoAluno ? { posicaoDoAluno } : {}),
          })
          : montagem.api.publicarPlano({ ...conteudo, id: rascunho.tentativaId!, vinculoId });
      },
    });
    this.publicado = plano;
  }

  /** A versão nova remove, encurta, alonga ou reordena blocos da publicada (a mesma de onde o rascunho partiu). */
  pedePosicao(rascunho: RascunhoDoPlano): boolean {
    return this.servidorPediuPosicao || Boolean(this.publicado && this.publicado.versao === rascunho.versaoBase && mudancasNosBlocos(this.publicado, rascunho).length);
  }

  protected override podeConfirmar(rascunho: RascunhoDoPlano): boolean {
    const bloco = this.posicao?.bloco;
    return !this.pedePosicao(rascunho) || (bloco !== undefined && bloco < rascunho.blocos.length);
  }

  protected override pedeNovaConfirmacao(erro: unknown): boolean {
    if (!(erro instanceof ErroDaApi) || erro.code !== 'POSICAO_DO_ALUNO_OBRIGATORIA') return false;
    this.servidorPediuPosicao = true;
    return true;
  }

  protected erros(rascunho: RascunhoDoPlano): string[] {
    return errosDoPlano(rascunho, this.disponiveis);
  }
}
