import type { PrescricaoRecebida } from '@academia/contracts';

import { errosDoRascunho, montarConteudo } from './conteudo';
import { retomarDados, semApagarOVazio } from './dados';
import { gerarId } from './id';
import type { Montagem } from './montagem';
import { PublicacaoDe, type EstadoDaPublicacaoDe } from './publicacaoBase';
import { type Rascunho, rascunhoDaFicha, rascunhoVazio } from './rascunho';

export { mensagemDaRecusa } from './publicacaoBase';

export type EstadoDaPublicacao = EstadoDaPublicacaoDe<Rascunho>;

/** O rascunho de uma ficha (nova ou já publicada) até a publicação. */
export class Publicacao extends PublicacaoDe<Rascunho> {
  constructor(
    montagem: Montagem,
    vinculoId: string,
    readonly ficha?: PrescricaoRecebida,
    novoId: () => string = gerarId,
    lerFichas?: () => Promise<PrescricaoRecebida[]>,
  ) {
    super({
      reler: async () => (await lerFichas?.())?.find((atual) => atual.id === ficha?.id)?.versao,
      o: 'ficha', rascunhos: montagem.rascunhos, vinculoId, publicadoId: ficha?.id, aoEnviar: montagem.aoEnviar, novoId,
      inicial: () => (ficha ? rascunhoDaFicha(ficha) : rascunhoVazio()),
      retomar: (salvo) => retomarDados(salvo, ficha),
      enviar: (rascunho) => {
        const conteudo = semApagarOVazio(montarConteudo(rascunho), ficha);
        return ficha
          ? montagem.api.atualizar(ficha.id, { ...conteudo, versaoBase: rascunho.versaoBase ?? ficha.versao })
          : montagem.api.publicar({ ...conteudo, id: rascunho.tentativaId!, vinculoId });
      },
    });
  }

  protected erros(rascunho: Rascunho): string[] {
    return errosDoRascunho(rascunho);
  }
}
