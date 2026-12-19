import { Injectable } from '@nestjs/common';

import type { EventoCobranca } from './projecao-assinatura';
import type { EventoBlocoAdicional } from './projecao-blocos-adicionais';
import type { ProvedorCobranca } from './provedor-cobranca';

/**
 * Adaptador falso da porta de cobrança: guarda em memória os eventos publicados por testes.
 * Enquanto o canal real não é integrado, é ele que a aplicação usa — sem nenhuma rota que
 * publique eventos, a restauração nunca encontra uma assinatura fora dos testes.
 */
@Injectable()
export class ProvedorCobrancaEmMemoria implements ProvedorCobranca {
  private readonly eventos: EventoCobranca[] = [];
  private readonly eventosDeBlocos: EventoBlocoAdicional[] = [];
  private falha: Error | null = null;

  publicar(...eventos: EventoCobranca[]): void {
    this.eventos.push(...eventos);
  }

  publicarDeBlocos(...eventos: EventoBlocoAdicional[]): void {
    this.eventosDeBlocos.push(...eventos);
  }

  /** Faz a próxima consulta falhar, como um provedor fora do ar. */
  falharNaProximaConsulta(erro: Error = new Error('Provedor de cobrança indisponível')): void {
    this.falha = erro;
  }

  limpar(): void {
    this.eventos.length = 0;
    this.eventosDeBlocos.length = 0;
    this.falha = null;
  }

  consultarEventos(userId: string): Promise<EventoCobranca[]> {
    if (this.falha) {
      const erro = this.falha;
      this.falha = null;
      return Promise.reject(erro);
    }
    return Promise.resolve(this.eventos.filter((evento) => evento.userId === userId));
  }

  consultarEventosDeBlocos(userId: string): Promise<EventoBlocoAdicional[]> {
    return Promise.resolve(this.eventosDeBlocos.filter((evento) => evento.userId === userId));
  }
}
