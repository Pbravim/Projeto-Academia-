import type { Guarda } from '../../sessao/sessao';

import type { Rascunho } from './rascunho';

/** `localStorage`: além de ler e gravar, permite percorrer as chaves. */
export interface Armazenamento extends Guarda {
  readonly length: number;
  key(indice: number): string | null;
}

/** Muda quando o formato do rascunho mudar: os antigos deixam de ser lidos. */
const PREFIXOS = { ficha: 'academia.painel.ficha.v1', plano: 'academia.painel.plano.v1' } as const;

/**
 * Rascunhos no navegador, um por conta, vínculo e conteúdo publicado. Não vão ao servidor.
 * Armazenamento cheio ou bloqueado não derruba a tela: `guardar` devolve `false`.
 */
export class RascunhosDe<T> {
  constructor(
    protected readonly guarda: Armazenamento,
    protected readonly contaId: string,
    private readonly tipo: keyof typeof PREFIXOS,
    private readonly valido: (valor: unknown) => valor is T,
  ) {}

  ler(vinculoId: string, publicadoId?: string): T | null {
    try {
      const salvo: unknown = JSON.parse(this.bruto(vinculoId, publicadoId) ?? 'null');
      if (!this.valido(salvo)) return null;
      // Sem a versão de origem, a edição passaria por cima de uma versão que o rascunho nunca viu.
      return publicadoId && (salvo as { versaoBase?: number }).versaoBase === undefined ? null : salvo;
    } catch {
      return null;
    }
  }

  /** O texto guardado, para saber se ele mudou. */
  bruto(vinculoId: string, publicadoId?: string): string | null {
    try {
      return this.guarda.getItem(this.chave(vinculoId, publicadoId));
    } catch {
      return null;
    }
  }

  guardar(rascunho: T, vinculoId: string, publicadoId?: string): boolean {
    try {
      this.guarda.setItem(this.chave(vinculoId, publicadoId), JSON.stringify(rascunho));
      return true;
    } catch {
      return false;
    }
  }

  apagar(vinculoId: string, publicadoId?: string): void {
    try {
      this.guarda.removeItem(this.chave(vinculoId, publicadoId));
    } catch { /* armazenamento bloqueado: não há o que apagar */ }
  }

  /** Todos os rascunhos desta conta, de fichas e de planos. */
  apagarDaConta(): void {
    const daConta = Object.values(PREFIXOS).map((prefixo) => `${prefixo}.${this.contaId}.`);
    try {
      const chaves = Array.from({ length: this.guarda.length }, (_, indice) => this.guarda.key(indice));
      for (const chave of chaves) if (chave && daConta.some((inicio) => chave.startsWith(inicio))) this.guarda.removeItem(chave);
    } catch { /* armazenamento bloqueado: não há o que apagar */ }
  }

  private chave(vinculoId: string, publicadoId?: string): string {
    return `${PREFIXOS[this.tipo]}.${this.contaId}.${vinculoId}.${publicadoId ?? 'nova'}`;
  }
}

/** Os rascunhos de ficha. */
export class Rascunhos extends RascunhosDe<Rascunho> {
  constructor(guarda: Armazenamento, contaId: string) {
    super(guarda, contaId, 'ficha', ehRascunho);
  }

  /** Os de plano, da mesma conta e no mesmo armazenamento. */
  dePlanos<T>(valido: (valor: unknown) => valor is T): RascunhosDe<T> {
    return new RascunhosDe(this.guarda, this.contaId, 'plano', valido);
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
    opcional(valor.objetivo, 'string') && opcional(valor.vigenciaInicio, 'string') && opcional(valor.vigenciaFim, 'string') &&
    (valor.versaoBase === undefined || Number.isInteger(valor.versaoBase)) &&
    Array.isArray(valor.exercicios) && valor.exercicios.every(ehLinha);
}
