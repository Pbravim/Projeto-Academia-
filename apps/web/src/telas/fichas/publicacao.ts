import type { PrescricaoRecebida } from '@academia/contracts';

import { ErroDaApi } from '../../api/cliente';

import { errosDoRascunho, montarConteudo } from './conteudo';
import { gerarId } from './id';
import type { Montagem } from './montagem';
import { type Rascunho, rascunhoDaFicha, rascunhoVazio } from './rascunho';

export interface EstadoDaPublicacao {
  rascunho: Rascunho;
  fase: 'editando' | 'confirmando' | 'enviando' | 'publicada';
  falha: string | null;
  /** `intacto`: nada foi mudado; `falhou`: o navegador não deixou guardar. */
  guardado: 'intacto' | 'guardado' | 'falhou';
}

export function mensagemDaRecusa(erro: unknown): string {
  if (erro instanceof ErroDaApi) {
    if (erro.status === 0) return 'Sem resposta do servidor. A ficha pode ter sido publicada mesmo assim: antes de mudar algo e tentar de novo, ' +
      'volte ao aluno e confira em Fichas publicadas.';
    if (erro.status === 401) return 'Sua sessão acabou. Entre de novo.';
    if (erro.status >= 400 && erro.status < 500) return erro.message;
  }
  return 'Não foi possível publicar a ficha. Tente de novo.';
}

/** O rascunho de uma ficha (nova ou já publicada) até a publicação. */
export class Publicacao {
  private estadoAtual: EstadoDaPublicacao;
  private readonly ouvintes = new Set<() => void>();

  constructor(
    private readonly montagem: Montagem,
    private readonly vinculoId: string,
    readonly ficha?: PrescricaoRecebida,
    private readonly novoId: () => string = gerarId,
  ) {
    const salvo = montagem.rascunhos.ler(vinculoId, ficha?.id);
    const { falha, ...rascunho } = salvo ?? (ficha ? rascunhoDaFicha(ficha) : rascunhoVazio());
    this.estadoAtual = { rascunho, fase: 'editando', falha: falha ?? null, guardado: salvo ? 'guardado' : 'intacto' };
  }

  get estado(): EstadoDaPublicacao { return this.estadoAtual; }

  acompanhar = (ouvinte: () => void): (() => void) => {
    this.ouvintes.add(ouvinte);
    return () => { this.ouvintes.delete(ouvinte); };
  };

  alterar = (mudanca: (atual: Rascunho) => Rascunho): void => {
    const { fase, rascunho } = this.estadoAtual;
    if (fase === 'enviando' || fase === 'publicada') return;
    // Conteúdo mudado é outra tentativa, como no aplicativo.
    const { tentativaId: _anterior, falha: _recusa, ...novo } = mudanca(rascunho);
    this.mudar({ rascunho: novo, fase: 'editando', falha: null, guardado: this.guardar(novo) });
  };

  /** Ficha nova é enviada; sobre uma já publicada, primeiro vem o aviso. */
  publicar = async (): Promise<void> => {
    const { fase, rascunho } = this.estadoAtual;
    if (fase !== 'editando' || errosDoRascunho(rascunho).length) return;
    if (this.ficha) return this.mudar({ ...this.estadoAtual, fase: 'confirmando', falha: null });
    await this.enviar();
  };

  confirmar = async (): Promise<void> => {
    if (this.estadoAtual.fase === 'confirmando') await this.enviar();
  };

  cancelar = (): void => {
    if (this.estadoAtual.fase === 'confirmando') this.mudar({ ...this.estadoAtual, fase: 'editando' });
  };

  descartar = (): void => {
    this.montagem.rascunhos.apagar(this.vinculoId, this.ficha?.id);
  };

  private async enviar(): Promise<void> {
    const { api, rascunhos, aoEnviar } = this.montagem;
    let { rascunho, guardado } = this.estadoAtual;
    this.mudar({ rascunho, guardado, fase: 'enviando', falha: null });
    aoEnviar?.(true);
    let noEnvio: string | null = null;
    // Só mexe no que está guardado se ninguém mudou desde o envio (outra aba, saída da conta).
    const intocado = () => noEnvio !== null && rascunhos.bruto(this.vinculoId, this.ficha?.id) === noEnvio;
    try {
      // O id vai guardado antes de enviar: se a resposta se perder, repetir não duplica a ficha.
      if (!this.ficha && !rascunho.tentativaId) rascunho = { ...rascunho, tentativaId: this.novoId() };
      guardado = this.guardar(rascunho);
      noEnvio = rascunhos.bruto(this.vinculoId, this.ficha?.id);
      const conteudo = montarConteudo(rascunho);
      if (this.ficha) await api.atualizar(this.ficha.id, { ...conteudo, versaoBase: rascunho.versaoBase ?? this.ficha.versao });
      else await api.publicar({ ...conteudo, id: rascunho.tentativaId!, vinculoId: this.vinculoId });
      if (intocado()) rascunhos.apagar(this.vinculoId, this.ficha?.id);
      this.mudar({ rascunho, guardado: 'intacto', fase: 'publicada', falha: null });
    } catch (erro) {
      const falha = mensagemDaRecusa(erro);
      // Sessão vencida não é recusa da ficha: a mensagem não faria sentido depois de entrar de novo.
      if (intocado() && !(erro instanceof ErroDaApi && erro.status === 401)) this.guardar({ ...rascunho, falha });
      this.mudar({ rascunho, guardado, fase: 'editando', falha });
    } finally {
      aoEnviar?.(false);
    }
  }

  private guardar(rascunho: Rascunho): 'guardado' | 'falhou' {
    return this.montagem.rascunhos.guardar(rascunho, this.vinculoId, this.ficha?.id) ? 'guardado' : 'falhou';
  }

  private mudar(estado: EstadoDaPublicacao): void {
    this.estadoAtual = estado;
    for (const ouvinte of this.ouvintes) ouvinte();
  }
}
