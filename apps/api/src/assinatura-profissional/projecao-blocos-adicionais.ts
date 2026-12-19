import { OFERTA_ASSINATURA_PROFISSIONAL } from './oferta-assinatura-profissional';
import { type EventoCobranca, projetarAssinatura, type TipoEventoCobranca } from './projecao-assinatura';

export type TipoEventoBlocoAdicional = 'CONTRATACAO' | 'RENOVACAO' | 'CANCELAMENTO' | 'EXPIRACAO';

/**
 * Evento de um bloco adicional de vagas, já traduzido pelo adaptador do provedor de cobrança.
 * `blocoId` identifica o bloco contratado no provedor: é ele, e não o evento, que soma vagas —
 * duas confirmações do mesmo bloco contam uma vez só.
 */
export interface EventoBlocoAdicional extends Omit<EventoCobranca, 'tipo'> {
  blocoId: string;
  tipo: TipoEventoBlocoAdicional;
}

export interface ProjecaoBlocoAdicional {
  provedor: string;
  blocoId: string;
  vigenciaInicio: Date | null;
  vigenciaFim: Date | null;
  canceladoEm: Date | null;
  ultimoEventoEm: Date;
}

/** O bloco segue a mesma história da assinatura: a contratação é a ativação dele. */
const NA_HISTORIA: Record<TipoEventoBlocoAdicional, TipoEventoCobranca> = {
  CONTRATACAO: 'ATIVACAO', RENOVACAO: 'RENOVACAO', CANCELAMENTO: 'CANCELAMENTO', EXPIRACAO: 'EXPIRACAO',
};

export function concedeVagas(tipo: TipoEventoBlocoAdicional): boolean {
  return tipo === 'CONTRATACAO' || tipo === 'RENOVACAO';
}

export const chaveDoBloco = ({ provedor, blocoId }: Pick<EventoBlocoAdicional, 'provedor' | 'blocoId'>) => `${provedor}\u0000${blocoId}`;

/**
 * Recalcula cada bloco a partir de TODOS os eventos conhecidos dele, com a mesma dobra da
 * assinatura: o resultado independe da ordem de chegada e de repetições.
 */
export function projetarBlocos(eventos: readonly EventoBlocoAdicional[]): ProjecaoBlocoAdicional[] {
  const porBloco = new Map<string, EventoBlocoAdicional[]>();
  for (const evento of eventos) porBloco.set(chaveDoBloco(evento), [...(porBloco.get(chaveDoBloco(evento)) ?? []), evento]);
  return [...porBloco.values()].map((doBloco) => {
    const { provedor, blocoId } = doBloco[0];
    const projecao = projetarAssinatura(doBloco.map((evento) => ({ ...evento, tipo: NA_HISTORIA[evento.tipo] })))!;
    return {
      provedor, blocoId, vigenciaInicio: projecao.vigenciaInicio, vigenciaFim: projecao.vigenciaFim,
      canceladoEm: projecao.canceladaEm, ultimoEventoEm: projecao.ultimoEventoEm,
    };
  });
}

/** O bloco soma vagas enquanto a vigência que uma contratação ou renovação concedeu não termina. */
export function blocoVigente(bloco: Pick<ProjecaoBlocoAdicional, 'vigenciaInicio' | 'vigenciaFim'>, agora: Date): boolean {
  return Boolean(bloco.vigenciaInicio && bloco.vigenciaFim && agora < bloco.vigenciaFim);
}

/** Capacidade da assinatura: as vagas da oferta mais as de cada bloco adicional vigente. */
export function capacidadeComBlocos(blocosVigentes: number): number {
  const { assinatura, blocoAdicional } = OFERTA_ASSINATURA_PROFISSIONAL;
  return assinatura.vagas + blocosVigentes * blocoAdicional.vagas;
}
