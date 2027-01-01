import { useEffect, useMemo, useSyncExternalStore } from 'react';

import { ErroDaApi } from '../../api/cliente';

export interface EstadoDaConsulta<T> {
  dados: T | null;
  carregando: boolean;
  falha: string | null;
}

export const CONSULTA_INICIAL = { dados: null, carregando: true, falha: null } as const;

/** 403 e 404 são recusas da API (acesso ou vínculo): a mensagem dela explica melhor que a genérica. */
export function mensagemDaFalha(erro: unknown): string {
  if (erro instanceof ErroDaApi) {
    if (erro.status === 0) return 'Sem resposta do servidor. Confira a conexão e tente de novo.';
    if (erro.status === 401) return 'Sua sessão acabou. Entre de novo.';
    if (erro.status === 403 || erro.status === 404 || erro.status === 429) return erro.message;
  }
  return 'Não foi possível consultar. Tente de novo.';
}

/** Uma leitura da API com seu estado. Resposta de um pedido já superado é ignorada. */
export class Consulta<T> {
  private estadoAtual: EstadoDaConsulta<T> = CONSULTA_INICIAL;
  private readonly ouvintes = new Set<() => void>();
  private pedido = 0;

  constructor(private readonly ler: () => Promise<T>) {}

  get estado(): EstadoDaConsulta<T> { return this.estadoAtual; }

  acompanhar = (ouvinte: () => void): (() => void) => {
    this.ouvintes.add(ouvinte);
    return () => { this.ouvintes.delete(ouvinte); };
  };

  carregar = (): Promise<void> => this.pedir(this.ler, null);

  /** Junta a próxima página ao que já está na tela; se falhar, a tela fica como estava. */
  mais = (proxima: (atuais: T) => Promise<T>): Promise<void> => {
    const { dados, carregando } = this.estadoAtual;
    return dados === null || carregando ? Promise.resolve() : this.pedir(() => proxima(dados), dados);
  };

  private async pedir(ler: () => Promise<T>, mantidos: T | null): Promise<void> {
    const atual = ++this.pedido;
    this.mudar({ dados: mantidos, carregando: true, falha: null });
    try {
      const dados = await ler();
      if (atual === this.pedido) this.mudar({ dados, carregando: false, falha: null });
    } catch (erro) {
      // Acesso recusado (vínculo encerrado, compartilhamento desligado): o que já estava na tela sai.
      const recusado = erro instanceof ErroDaApi && (erro.status === 403 || erro.status === 404);
      if (atual === this.pedido) this.mudar({ dados: recusado ? null : mantidos, carregando: false, falha: mensagemDaFalha(erro) });
    }
  }

  private mudar(estado: EstadoDaConsulta<T>): void {
    this.estadoAtual = estado;
    for (const ouvinte of this.ouvintes) ouvinte();
  }
}

/** `ler` precisa ser estável (useCallback): quando muda, a consulta recomeça. */
export function useConsulta<T>(ler: () => Promise<T>) {
  const consulta = useMemo(() => new Consulta(ler), [ler]);
  const estado = useSyncExternalStore(consulta.acompanhar, () => consulta.estado, () => consulta.estado);
  useEffect(() => { void consulta.carregar(); }, [consulta]);
  return { estado, carregar: consulta.carregar, mais: consulta.mais };
}
