import { Injectable } from '@nestjs/common';

import type {
  PedidoAvaliacaoTreinoIa, PedidoGeracaoTreinoIa, PropostaTreinoGerada, ProvedorIaTreino, RelatorioAvaliacaoGerado, RespostaIa,
} from './provedor-ia-treino';

type Roteiro<P, R> = RespostaIa<R> | Error | ((pedido: P) => RespostaIa<R> | Promise<RespostaIa<R>>);

/** O que este adaptador responde quando nenhum teste roteirizou uma resposta. */
export class ProvedorIaNaoConfiguradoError extends Error {
  constructor() {
    super('Nenhum provedor de IA está configurado.');
  }
}

/** Uma operação da porta: a fila das respostas roteirizadas e os pedidos que chegaram. */
class Operacao<P, R> {
  private readonly roteiro: Roteiro<P, R>[] = [];
  readonly pedidos: P[] = [];

  responder(respostas: Roteiro<P, R>[]): void {
    this.roteiro.push(...respostas);
  }

  limpar(): void {
    this.roteiro.length = 0;
    this.pedidos.length = 0;
  }

  async atender(pedido: P): Promise<RespostaIa<R>> {
    this.pedidos.push(structuredClone(pedido));
    const proxima = this.roteiro.shift();
    if (!proxima) throw new ProvedorIaNaoConfiguradoError();
    if (proxima instanceof Error) throw proxima;
    return typeof proxima === 'function' ? proxima(pedido) : proxima;
  }
}

/**
 * Adaptador falso da porta de IA: responde o que o teste roteirizou e guarda os pedidos recebidos,
 * para o teste conferir exatamente o que saiu para o provedor. Enquanto o provedor real não é
 * escolhido, é ele que a aplicação usa — sem roteiro ele FALHA, então fora dos testes nenhuma
 * proposta ou relatório inventado chega ao personal e nenhum Crédito de IA é consumido.
 */
@Injectable()
export class ProvedorIaTreinoEmMemoria implements ProvedorIaTreino {
  private readonly geracao = new Operacao<PedidoGeracaoTreinoIa, PropostaTreinoGerada>();
  private readonly avaliacao = new Operacao<PedidoAvaliacaoTreinoIa, RelatorioAvaliacaoGerado>();

  /** Pedidos de geração recebidos. */
  get pedidos(): PedidoGeracaoTreinoIa[] { return this.geracao.pedidos; }
  /** Pedidos de avaliação recebidos. */
  get pedidosAvaliacao(): PedidoAvaliacaoTreinoIa[] { return this.avaliacao.pedidos; }

  /** Enfileira as próximas respostas da geração, uma por chamada: um resultado, um erro ou uma função do pedido. */
  responder(...respostas: Roteiro<PedidoGeracaoTreinoIa, PropostaTreinoGerada>[]): void {
    this.geracao.responder(respostas);
  }

  /** O mesmo, para a avaliação. */
  responderAvaliacao(...respostas: Roteiro<PedidoAvaliacaoTreinoIa, RelatorioAvaliacaoGerado>[]): void {
    this.avaliacao.responder(respostas);
  }

  limpar(): void {
    this.geracao.limpar();
    this.avaliacao.limpar();
  }

  gerarTreino(pedido: PedidoGeracaoTreinoIa): Promise<RespostaIa<PropostaTreinoGerada>> {
    return this.geracao.atender(pedido);
  }

  avaliarTreino(pedido: PedidoAvaliacaoTreinoIa): Promise<RespostaIa<RelatorioAvaliacaoGerado>> {
    return this.avaliacao.atender(pedido);
  }
}
