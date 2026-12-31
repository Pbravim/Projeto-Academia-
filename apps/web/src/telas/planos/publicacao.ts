import type { PlanoPrescritoRecebido, PrescricaoRecebida } from '@academia/contracts';

import { gerarId } from '../fichas/id';
import type { Montagem } from '../fichas/montagem';
import { PublicacaoDe } from '../fichas/publicacaoBase';

import { ehRascunhoDoPlano, errosDoPlano, montarPlano, planoVazio, type RascunhoDoPlano, rascunhoDoPlano } from './rascunho';

export const rascunhosDePlano = (montagem: Montagem) => montagem.rascunhos.dePlanos(ehRascunhoDoPlano);

/** Só ficha que não foi retirada nem arquivada entra num dia do plano (regra da API). */
export const fichasDisponiveis = (fichas: PrescricaoRecebida[]) => fichas.filter((ficha) => !ficha.arquivada && !ficha.retiradaEm);

/** O rascunho de um plano (novo ou já publicado) até a publicação. */
export class PublicacaoDoPlano extends PublicacaoDe<RascunhoDoPlano> {
  /** Fichas do vínculo que podem ir para o plano; `null` enquanto não chegaram. */
  disponiveis: string[] | null = null;
  /** O plano publicado como foi lido por último. */
  publicado?: PlanoPrescritoRecebido;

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
        return plano
          ? montagem.api.atualizarPlano(plano.id, { ...conteudo, versaoBase: rascunho.versaoBase ?? plano.versao })
          : montagem.api.publicarPlano({ ...conteudo, id: rascunho.tentativaId!, vinculoId });
      },
    });
    this.publicado = plano;
  }

  protected erros(rascunho: RascunhoDoPlano): string[] {
    return errosDoPlano(rascunho, this.disponiveis);
  }
}
