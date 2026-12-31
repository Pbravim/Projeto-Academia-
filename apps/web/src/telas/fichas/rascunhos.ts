import type { Guarda } from '../../sessao/sessao';

import type { Rascunho } from './rascunho';

/**
 * Rascunhos no navegador (localStorage), um por conta, vínculo e ficha. Não vão ao servidor.
 * Armazenamento cheio ou bloqueado não derruba a tela: `guardar` devolve `false`.
 */
export class Rascunhos {
  constructor(private readonly guarda: Guarda, private readonly contaId: string) {}

  ler(vinculoId: string, prescricaoId?: string): Rascunho | null {
    try {
      const salvo: unknown = JSON.parse(this.guarda.getItem(this.chave(vinculoId, prescricaoId)) ?? 'null');
      return ehRascunho(salvo) ? salvo : null;
    } catch {
      return null;
    }
  }

  guardar(rascunho: Rascunho, vinculoId: string, prescricaoId?: string): boolean {
    try {
      this.guarda.setItem(this.chave(vinculoId, prescricaoId), JSON.stringify(rascunho));
      return true;
    } catch {
      return false;
    }
  }

  apagar(vinculoId: string, prescricaoId?: string): void {
    try {
      this.guarda.removeItem(this.chave(vinculoId, prescricaoId));
    } catch { /* armazenamento bloqueado: não há o que apagar */ }
  }

  private chave(vinculoId: string, prescricaoId?: string): string {
    return `academia.painel.ficha.${this.contaId}.${vinculoId}.${prescricaoId ?? 'nova'}`;
  }
}

function ehRascunho(valor: unknown): valor is Rascunho {
  const rascunho = valor as Rascunho | null;
  return typeof rascunho?.nome === 'string' && Array.isArray(rascunho.exercicios) &&
    rascunho.exercicios.every((linha) => typeof linha?.id === 'string' && typeof linha.nome === 'string' &&
      typeof linha.tipo === 'string' && typeof linha.instrucoes === 'string' && typeof linha.campos === 'object' && linha.campos !== null);
}
