import { ErroDaApi } from '../../api/cliente';

import type { RascunhosDe } from './rascunhos';

interface RascunhoPublicavel {
  /** Identificador do conteúdo novo: a mesma tentativa repetida não publica outro. */
  tentativaId?: string;
  /** A recusa da última publicação, guardada para quem só voltar depois. */
  falha?: string;
}

export interface EstadoDaPublicacaoDe<T> {
  rascunho: T;
  fase: 'editando' | 'confirmando' | 'enviando' | 'publicada';
  falha: string | null;
  /** A versão publicada agora, relida depois de um conflito. */
  versaoPublicada?: number;
  /** `intacto`: nada foi mudado; `falhou`: o navegador não deixou guardar. */
  guardado: 'intacto' | 'guardado' | 'falhou';
}

const TEXTOS = {
  ficha: {
    conferir: 'A ficha pode ter sido publicada mesmo assim: antes de mudar algo e tentar de novo, volte ao aluno e confira em Fichas publicadas.',
    falha: 'Não foi possível publicar a ficha. Tente de novo.',
  },
  plano: {
    conferir: 'O plano pode ter sido publicado mesmo assim: antes de mudar algo e tentar de novo, volte ao aluno e confira em Plano publicado.',
    falha: 'Não foi possível publicar o plano. Tente de novo.',
  },
};

/** Como uma API de antes dos campos os recusa. */
const RECUSA_DOS_DADOS = /^property (objetivo|vigenciaInicio|vigenciaFim) should not exist$/;
const SERVIDOR_SEM_DADOS =
  'O servidor ainda não aceita objetivo e período. Apague esses campos para publicar agora, ou tente de novo quando ele for atualizado.';

/** Só culpa o servidor quando não há outro motivo; havendo, é ele que a pessoa precisa resolver. */
function motivoDaRecusa({ status, message, motivos }: ErroDaApi): string {
  if (status !== 400 || !motivos.some((motivo) => RECUSA_DOS_DADOS.test(motivo))) return message;
  return motivos.find((motivo) => !RECUSA_DOS_DADOS.test(motivo)) ?? SERVIDOR_SEM_DADOS;
}

export function mensagemDaRecusa(erro: unknown, o: keyof typeof TEXTOS = 'ficha'): string {
  if (erro instanceof ErroDaApi) {
    // Sem resposta, ou um intermediário desistiu dela: o pedido pode ter chegado.
    if ([0, 502, 503, 504].includes(erro.status)) return `Sem resposta do servidor. ${TEXTOS[o].conferir}`;
    if (erro.status === 401) return 'Sua sessão acabou. Entre de novo.';
    if (erro.status >= 400 && erro.status < 500) return motivoDaRecusa(erro);
  }
  return TEXTOS[o].falha;
}

interface Opcoes<T> {
  o: keyof typeof TEXTOS;
  rascunhos: RascunhosDe<T>;
  vinculoId: string;
  /** Só quando se publica uma versão nova sobre o que já está publicado. */
  publicadoId?: string;
  inicial: () => T;
  /** Ajusta o rascunho guardado ao que a tela sabe hoje. */
  retomar?: (salvo: T) => T;
  enviar: (rascunho: T) => Promise<unknown>;
  novoId: () => string;
  aoEnviar?: (enviando: boolean) => void;
  /** Relê o que está publicado e devolve a versão de agora. */
  reler?: () => Promise<number | undefined>;
}

/** O ciclo de um rascunho até a publicação: guardar, confirmar a versão nova, enviar uma vez só. */
export abstract class PublicacaoDe<T extends RascunhoPublicavel> {
  private estadoAtual: EstadoDaPublicacaoDe<T>;
  private readonly ouvintes = new Set<() => void>();

  constructor(private readonly opcoes: Opcoes<T>) {
    const salvo = opcoes.rascunhos.ler(opcoes.vinculoId, opcoes.publicadoId);
    const { falha, ...rascunho } = salvo ? opcoes.retomar?.(salvo) ?? salvo : opcoes.inicial();
    this.estadoAtual = { rascunho: rascunho as T, fase: 'editando', falha: falha ?? null, guardado: salvo ? 'guardado' : 'intacto' };
  }

  protected abstract erros(rascunho: T): string[];

  /** Falta alguma escolha da confirmação da versão nova? */
  protected podeConfirmar(_rascunho: T): boolean { return true; }

  /** A recusa se resolve com uma escolha na confirmação? Então ela volta a abrir. */
  protected pedeNovaConfirmacao(_erro: unknown): boolean { return false; }

  get estado(): EstadoDaPublicacaoDe<T> { return this.estadoAtual; }

  acompanhar = (ouvinte: () => void): (() => void) => {
    this.ouvintes.add(ouvinte);
    return () => { this.ouvintes.delete(ouvinte); };
  };

  alterar = (mudanca: (atual: T) => T): void => {
    const { fase, rascunho } = this.estadoAtual;
    if (fase === 'enviando' || fase === 'publicada') return;
    const mudado = mudanca(rascunho);
    if (mudado === rascunho) return;
    // Conteúdo mudado é outra tentativa, como no aplicativo.
    const novo: T = { ...mudado };
    delete novo.tentativaId;
    delete novo.falha;
    this.mudar({ rascunho: novo, fase: 'editando', falha: null, guardado: this.guardar(novo) });
  };

  /** Conteúdo novo é enviado; sobre um já publicado, primeiro vem o aviso. */
  publicar = async (): Promise<void> => {
    const { fase, rascunho } = this.estadoAtual;
    if (fase !== 'editando' || this.erros(rascunho).length) return;
    if (this.opcoes.publicadoId) return this.mudar({ ...this.estadoAtual, fase: 'confirmando', falha: null });
    await this.enviar();
  };

  confirmar = async (): Promise<void> => {
    if (this.estadoAtual.fase === 'confirmando' && this.podeConfirmar(this.estadoAtual.rascunho)) await this.enviar();
  };

  cancelar = (): void => {
    if (this.estadoAtual.fase === 'confirmando') this.mudar({ ...this.estadoAtual, fase: 'editando' });
  };

  descartar = (): void => {
    this.opcoes.rascunhos.apagar(this.opcoes.vinculoId, this.opcoes.publicadoId);
  };

  private async enviar(): Promise<void> {
    const { o, rascunhos, vinculoId, publicadoId, aoEnviar, novoId } = this.opcoes;
    let { rascunho, guardado } = this.estadoAtual;
    this.mudar({ rascunho, guardado, fase: 'enviando', falha: null });
    aoEnviar?.(true);
    let noEnvio: string | null = null;
    let conflito = false;
    // Só mexe no que está guardado se ninguém mudou desde o envio (outra aba, saída da conta).
    const intocado = () => noEnvio !== null && rascunhos.bruto(vinculoId, publicadoId) === noEnvio;
    try {
      // O id vai guardado antes de enviar: se a resposta se perder, repetir não duplica.
      if (!publicadoId && !rascunho.tentativaId) rascunho = { ...rascunho, tentativaId: novoId() };
      guardado = this.guardar(rascunho);
      noEnvio = rascunhos.bruto(vinculoId, publicadoId);
      await this.opcoes.enviar(rascunho);
      if (intocado()) rascunhos.apagar(vinculoId, publicadoId);
      this.mudar({ rascunho, guardado: 'intacto', fase: 'publicada', falha: null });
    } catch (erro) {
      const falha = mensagemDaRecusa(erro, o);
      conflito = erro instanceof ErroDaApi && erro.status === 409 && Boolean(publicadoId);
      // Sessão vencida não é recusa do conteúdo: a mensagem não faria sentido depois de entrar de novo.
      if (intocado() && !(erro instanceof ErroDaApi && erro.status === 401)) this.guardar({ ...rascunho, falha });
      this.mudar({ rascunho, guardado, fase: this.pedeNovaConfirmacao(erro) ? 'confirmando' : 'editando', falha });
    } finally {
      aoEnviar?.(false);
    }
    if (conflito) await this.relerPublicado();
  }

  /** O rascunho fica; a tela passa a avisar que ele começou em uma versão anterior. */
  private async relerPublicado(): Promise<void> {
    try {
      const versaoPublicada = await this.opcoes.reler?.();
      if (versaoPublicada !== undefined) this.mudar({ ...this.estadoAtual, versaoPublicada });
    } catch { /* a recusa já está na tela */ }
  }

  private guardar(rascunho: T): 'guardado' | 'falhou' {
    const { rascunhos, vinculoId, publicadoId } = this.opcoes;
    return rascunhos.guardar(rascunho, vinculoId, publicadoId) ? 'guardado' : 'falhou';
  }

  private mudar(estado: EstadoDaPublicacaoDe<T>): void {
    this.estadoAtual = { ...this.estadoAtual, ...estado };
    for (const ouvinte of this.ouvintes) ouvinte();
  }
}
