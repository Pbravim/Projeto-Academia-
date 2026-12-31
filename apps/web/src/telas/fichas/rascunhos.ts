import type { Guarda } from '../../sessao/sessao';

import type { Rascunho } from './rascunho';

/** `localStorage`: além de ler e gravar, permite percorrer as chaves. */
export interface Armazenamento extends Guarda {
  readonly length: number;
  key(indice: number): string | null;
}

/** Muda quando o formato do rascunho mudar: os antigos deixam de ser lidos. */
const PREFIXO = 'academia.painel.ficha.v1';

/**
 * Rascunhos no navegador, um por conta, vínculo e ficha. Não vão ao servidor.
 * Armazenamento cheio ou bloqueado não derruba a tela: `guardar` devolve `false`.
 */
export class Rascunhos {
  constructor(private readonly guarda: Armazenamento, private readonly contaId: string) {}

  ler(vinculoId: string, prescricaoId?: string): Rascunho | null {
    try {
      const salvo: unknown = JSON.parse(this.bruto(vinculoId, prescricaoId) ?? 'null');
      return ehRascunho(salvo) ? salvo : null;
    } catch {
      return null;
    }
  }

  /** O texto guardado, para saber se ele mudou. */
  bruto(vinculoId: string, prescricaoId?: string): string | null {
    try {
      return this.guarda.getItem(this.chave(vinculoId, prescricaoId));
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

  /** Todos os rascunhos desta conta, de qualquer vínculo. */
  apagarDaConta(): void {
    const daConta = `${PREFIXO}.${this.contaId}.`;
    try {
      const chaves = Array.from({ length: this.guarda.length }, (_, indice) => this.guarda.key(indice));
      for (const chave of chaves) if (chave?.startsWith(daConta)) this.guarda.removeItem(chave);
    } catch { /* armazenamento bloqueado: não há o que apagar */ }
  }

  private chave(vinculoId: string, prescricaoId?: string): string {
    return `${PREFIXO}.${this.contaId}.${vinculoId}.${prescricaoId ?? 'nova'}`;
  }
}

const TIPOS: unknown[] = ['reps_load', 'reps_only', 'cardio', 'hold'];
const METODOS: unknown[] = ['', 'drop_set', 'piramide', 'rest_pause'];

const ehObjeto = (valor: unknown): valor is Record<string, unknown> =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor);
const opcional = (valor: unknown, tipo: 'string' | 'boolean') => valor === undefined || typeof valor === tipo;

function ehLinha(linha: unknown): boolean {
  return ehObjeto(linha) && typeof linha.id === 'string' && typeof linha.nome === 'string' && typeof linha.instrucoes === 'string' &&
    TIPOS.includes(linha.tipo) && METODOS.includes(linha.metodo) && typeof linha.agrupado === 'boolean' &&
    opcional(linha.proprio, 'boolean') && opcional(linha.temInstrucoes, 'boolean') &&
    ehObjeto(linha.campos) && Object.values(linha.campos).every((valor) => typeof valor === 'string');
}

function ehRascunho(valor: unknown): valor is Rascunho {
  return ehObjeto(valor) && typeof valor.nome === 'string' && opcional(valor.tentativaId, 'string') && opcional(valor.falha, 'string') &&
    (valor.versaoBase === undefined || Number.isInteger(valor.versaoBase)) &&
    Array.isArray(valor.exercicios) && valor.exercicios.every(ehLinha);
}
