import type { AcessoAssinaturaProfissional, EstadoAssinaturaProfissional } from '@academia/contracts';

import { PRAZO_TOLERANCIA_DIAS } from './oferta-assinatura-profissional';

export type TipoEventoCobranca = 'ATIVACAO' | 'RENOVACAO' | 'RESTAURACAO' | 'CANCELAMENTO' | 'EXPIRACAO';

/** Evento do provedor de cobrança, já traduzido pelo adaptador para o vocabulário do domínio. */
export interface EventoCobranca {
  provedor: string;
  /** Identificador do evento no provedor; com `provedor`, é a chave de idempotência. */
  eventoId: string;
  userId: string;
  tipo: TipoEventoCobranca;
  /**
   * Instante ORIGINAL em que o fato ocorreu no provedor; ordena a história, não a chegada.
   * Nunca o instante da consulta ou da entrega: uma restauração devolvida com `ocorridoEm = agora`
   * passaria à frente de um cancelamento ou de uma expiração posteriores à compra e os apagaria.
   */
  ocorridoEm: Date;
  vigenciaInicio: Date | null;
  vigenciaFim: Date | null;
}

export interface ProjecaoAssinatura {
  provedor: string;
  vigenciaInicio: Date | null;
  vigenciaFim: Date | null;
  canceladaEm: Date | null;
  ultimoEventoEm: Date;
}

const CONCEDEM_ACESSO: ReadonlySet<TipoEventoCobranca> = new Set(['ATIVACAO', 'RENOVACAO', 'RESTAURACAO']);

export function concedeAcesso(tipo: TipoEventoCobranca): boolean {
  return CONCEDEM_ACESSO.has(tipo);
}

const instante = (data: Date | null) => data?.getTime() ?? 0;

/**
 * Ordem da história: instante do fato; no empate, quem encerra vem antes de quem concede e,
 * entre os que restam, o de maior fim de vigência é aplicado por último (prevalece).
 */
function ordemDaHistoria(a: EventoCobranca, b: EventoCobranca): number {
  return a.ocorridoEm.getTime() - b.ocorridoEm.getTime()
    || Number(concedeAcesso(a.tipo)) - Number(concedeAcesso(b.tipo))
    || instante(a.vigenciaFim) - instante(b.vigenciaFim)
    || a.provedor.localeCompare(b.provedor)
    || a.eventoId.localeCompare(b.eventoId);
}

function semRepetidos(eventos: readonly EventoCobranca[]): EventoCobranca[] {
  const unicos = new Map<string, EventoCobranca>();
  for (const evento of eventos) {
    const chave = `${evento.provedor}\u0000${evento.eventoId}`;
    if (!unicos.has(chave)) unicos.set(chave, evento);
  }
  return [...unicos.values()];
}

function aplicar(projecao: ProjecaoAssinatura | null, evento: EventoCobranca): ProjecaoAssinatura {
  const anterior = projecao ?? {
    provedor: evento.provedor, vigenciaInicio: null, vigenciaFim: null, canceladaEm: null, ultimoEventoEm: evento.ocorridoEm,
  };
  const base = { ...anterior, ultimoEventoEm: evento.ocorridoEm };
  if (concedeAcesso(evento.tipo)) {
    return {
      ...base, provedor: evento.provedor,
      vigenciaInicio: evento.vigenciaInicio, vigenciaFim: evento.vigenciaFim, canceladaEm: null,
    };
  }
  if (evento.tipo === 'CANCELAMENTO') {
    // Cancelar a renovação preserva o período pago; só um fim explícito (estorno) o encurta.
    return { ...base, canceladaEm: evento.ocorridoEm, vigenciaFim: evento.vigenciaFim ?? base.vigenciaFim };
  }
  // A expiração só confirma ou antecipa o fim: nunca alonga uma vigência que já terminava antes.
  const fimInformado = evento.vigenciaFim ?? evento.ocorridoEm;
  const vigenciaFim = base.vigenciaFim && base.vigenciaFim < fimInformado ? base.vigenciaFim : fimInformado;
  return { ...base, vigenciaFim };
}

/**
 * Recalcula a assinatura a partir de TODOS os eventos conhecidos da conta. Por ser uma dobra
 * sobre a história ordenada pelo instante do fato, o resultado independe da ordem de chegada
 * e de repetições.
 */
export function projetarAssinatura(eventos: readonly EventoCobranca[]): ProjecaoAssinatura | null {
  return semRepetidos(eventos).sort(ordemDaHistoria).reduce<ProjecaoAssinatura | null>(aplicar, null);
}

export function estadoDaAssinatura(projecao: Pick<ProjecaoAssinatura, 'vigenciaFim' | 'canceladaEm'> | null, agora: Date): EstadoAssinaturaProfissional {
  if (!projecao) return 'sem-assinatura';
  if (!projecao.vigenciaFim || projecao.vigenciaFim <= agora) return 'expirada';
  return projecao.canceladaEm ? 'cancelada' : 'ativa';
}

/** A assinatura confere capacidade enquanto a vigência adquirida não termina. */
export function acessoVigente(projecao: Pick<ProjecaoAssinatura, 'vigenciaFim' | 'canceladaEm'> | null, agora: Date): boolean {
  const estado = estadoDaAssinatura(projecao, agora);
  return estado === 'ativa' || estado === 'cancelada';
}

const DIA_EM_MS = 24 * 60 * 60 * 1_000;

/** `sem-assinatura`: a conta nunca teve vigência concedida; tolerância e consulta não incidem sobre ela. */
export type AcessoAssinatura = AcessoAssinaturaProfissional | 'sem-assinatura';
export type VigenciaAssinatura = Pick<ProjecaoAssinatura, 'vigenciaInicio' | 'vigenciaFim'>;

/** Data-limite do Prazo de tolerância: o fim da vigência mais os dias configurados na oferta. */
export function fimDaTolerancia(vigenciaFim: Date): Date {
  return new Date(vigenciaFim.getTime() + PRAZO_TOLERANCIA_DIAS * DIA_EM_MS);
}

/**
 * Acesso conferido pela assinatura. Só quem TEVE vigência concedida entra em tolerância ou em
 * consulta: sem projeção, ou com projeção que nunca recebeu um evento que concede acesso (só
 * cancelamento ou expiração avulsos), a conta segue `sem-assinatura` — caso dos profissionais
 * do piloto, cuja transição é regra de #112.
 */
export function acessoDaAssinatura(projecao: Partial<VigenciaAssinatura> | null | undefined, agora: Date): AcessoAssinatura {
  if (!projecao?.vigenciaInicio || !projecao.vigenciaFim) return 'sem-assinatura';
  if (agora < projecao.vigenciaFim) return 'vigente';
  return agora < fimDaTolerancia(projecao.vigenciaFim) ? 'em-tolerancia' : 'em-consulta';
}
