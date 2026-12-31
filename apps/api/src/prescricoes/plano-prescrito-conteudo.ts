import type {
  BlocoPrescrito, ConteudoPlanoPrescrito, DiaDaSemana, DiaDoPlanoPrescrito, ObjetivoBlocoPrescrito, PlanoPrescritoRecebido, RegraBlocoPrescrito,
} from '@academia/contracts';
import { BadRequestException } from '@nestjs/common';

export const diasDaSemana: readonly DiaDaSemana[] = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'];
export const objetivosDoBloco: readonly ObjetivoBlocoPrescrito[] = ['hipertrofia', 'forca', 'resistencia', 'deload', 'livre'];
export const regrasDoBloco: readonly RegraBlocoPrescrito[] = ['dupla', 'linear', 'deload', 'livre'];
export const MAXIMO_BLOCOS = 20;
export const MAXIMO_SEMANAS_DO_BLOCO = 52;

/** O plano como fica guardado: nomes aparados e os sete dias de cada bloco na ordem da semana. */
export function conteudoNormalizado({ nome, blocos }: ConteudoPlanoPrescrito): ConteudoPlanoPrescrito {
  return {
    nome: nome.trim(),
    blocos: blocos.map((bloco) => ({
      nome: bloco.nome.trim(), objetivo: bloco.objetivo, semanas: bloco.semanas, regra: bloco.regra,
      dias: diasDaSemana.map((dia) => ({ dia, prescricaoId: bloco.dias.find((item) => item.dia === dia)?.prescricaoId ?? null })),
    })),
  };
}

/**
 * Regras que atravessam os campos (cada campo, sozinho, já passou pelo DTO): os sete dias de cada
 * bloco, sem repetir, e bloco sem fim só no último lugar, senão os seguintes ficariam inalcançáveis.
 */
export function validarPlano({ blocos }: ConteudoPlanoPrescrito) {
  blocos.forEach((bloco, indice) => {
    // Lista dentro de lista passa pelo DTO sem ser olhada: aqui só vale bloco e dia de verdade.
    const dias: unknown = (bloco as Partial<BlocoPrescrito> | undefined)?.dias;
    if (Array.isArray(bloco) || !Array.isArray(dias) || dias.length !== diasDaSemana.length
      || !diasDaSemana.every((dia) => dias.some((item: { dia?: unknown } | null) => !Array.isArray(item) && item?.dia === dia))) {
      throw new BadRequestException('Envie os sete dias da semana em cada bloco.');
    }
    if (bloco.semanas === null && indice < blocos.length - 1) {
      throw new BadRequestException('Só o último bloco pode ficar sem duração.');
    }
  });
}

export function fichasDoPlano({ blocos }: ConteudoPlanoPrescrito): string[] {
  return [...new Set(blocos.flatMap(({ dias }) => dias.flatMap(({ prescricaoId }) => prescricaoId ? [prescricaoId] : [])))].sort();
}

export const mesmoPlano = (a: ConteudoPlanoPrescrito, b: ConteudoPlanoPrescrito) =>
  JSON.stringify(conteudoNormalizado(a)) === JSON.stringify(conteudoNormalizado(b));

export interface PlanoGuardado {
  id: string; versao: number; vinculoId: string; nomePersonal: string; publicadoEm: Date; nome: string; blocos: unknown;
}
export interface FichaDoVinculo { id: string; nome: string | null; estadoRev: number; disponivel: boolean }

export const conteudoGuardado = (plano: PlanoGuardado): ConteudoPlanoPrescrito =>
  ({ nome: plano.nome, blocos: plano.blocos as BlocoPrescrito[] });

/** A versão guardada com o estado ATUAL de cada ficha: nome de hoje, revisão de hoje, e o aviso de ficha que saiu. */
export function respostaDoPlano(plano: PlanoGuardado, fichas: ReadonlyMap<string, FichaDoVinculo>): PlanoPrescritoRecebido {
  const dia = ({ dia: nome, prescricaoId }: { dia: DiaDaSemana; prescricaoId: string | null }): DiaDoPlanoPrescrito => {
    if (!prescricaoId) return { dia: nome, prescricaoId: null, nome: null };
    const ficha = fichas.get(prescricaoId);
    if (!ficha?.disponivel || !ficha.nome) return { dia: nome, prescricaoId, nome: ficha?.nome ?? null, indisponivel: true };
    return { dia: nome, prescricaoId, nome: ficha.nome, ...(ficha.estadoRev ? { estadoRev: ficha.estadoRev } : {}) };
  };
  return {
    id: plano.id, vinculoId: plano.vinculoId, nomePersonal: plano.nomePersonal, versao: plano.versao,
    publicadoEm: plano.publicadoEm.toISOString(), nome: plano.nome,
    blocos: conteudoGuardado(plano).blocos.map(({ dias, ...bloco }) => ({ ...bloco, dias: dias.map(dia) })),
  };
}
