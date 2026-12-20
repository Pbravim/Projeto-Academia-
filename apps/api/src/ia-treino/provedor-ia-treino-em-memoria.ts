import { Injectable } from '@nestjs/common';

import type { PedidoGeracaoTreinoIa, PropostaTreinoGerada, ProvedorIaTreino, RespostaIa } from './provedor-ia-treino';

type Resposta = RespostaIa<PropostaTreinoGerada>;
type Roteiro = Resposta | Error | ((pedido: PedidoGeracaoTreinoIa) => Resposta | Promise<Resposta>);

/** O que este adaptador responde quando nenhum teste roteirizou uma resposta. */
export class ProvedorIaNaoConfiguradoError extends Error {
  constructor() {
    super('Nenhum provedor de IA está configurado.');
  }
}

/**
 * Adaptador falso da porta de IA: responde o que o teste roteirizou e guarda os pedidos recebidos,
 * para o teste conferir exatamente o que saiu para o provedor. Enquanto o provedor real não é
 * escolhido, é ele que a aplicação usa — sem roteiro ele FALHA, então fora dos testes nenhuma
 * proposta inventada chega ao personal e nenhum Crédito de IA é consumido.
 */
@Injectable()
export class ProvedorIaTreinoEmMemoria implements ProvedorIaTreino {
  private readonly roteiro: Roteiro[] = [];
  readonly pedidos: PedidoGeracaoTreinoIa[] = [];

  /** Enfileira as próximas respostas, uma por chamada: um resultado, um erro ou uma função do pedido. */
  responder(...respostas: Roteiro[]): void {
    this.roteiro.push(...respostas);
  }

  limpar(): void {
    this.roteiro.length = 0;
    this.pedidos.length = 0;
  }

  async gerarTreino(pedido: PedidoGeracaoTreinoIa): Promise<Resposta> {
    this.pedidos.push(structuredClone(pedido));
    const proxima = this.roteiro.shift();
    if (!proxima) throw new ProvedorIaNaoConfiguradoError();
    if (proxima instanceof Error) throw proxima;
    return typeof proxima === 'function' ? proxima(pedido) : proxima;
  }
}
