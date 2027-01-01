import type { DadosDaFicha } from '@academia/contracts';
import { BadRequestException } from '@nestjs/common';
import type { VersaoPrescricao } from '@prisma/client';

type DadosGravados = Pick<VersaoPrescricao, 'objetivo' | 'vigenciaInicio' | 'vigenciaFim'>;
/** Para exibir, a falta de um campo só o esconde; para gravar a próxima versão, todos são obrigatórios. */
export type DadosDaVersao = Partial<DadosGravados>;

/** Data de calendário neste século: um ano digitado pela metade (`0020`) não passa. */
export const dataDaFicha = /^20\d{2}-\d{2}-\d{2}$/;

const gravada = (data: string) => new Date(`${data}T00:00:00.000Z`);
const lida = (data: Date | null | undefined) => data ? data.toISOString().slice(0, 10) : undefined;

/** O que a versão grava. Campo que o pedido não traz fica como na versão anterior; `null` tira o valor. */
export function dadosDaVersao({ objetivo, vigenciaInicio, vigenciaFim }: DadosDaFicha, anterior?: DadosGravados): DadosGravados {
  const data = (pedida: string | null | undefined, mantida: Date | null | undefined) =>
    pedida === undefined ? mantida ?? null : pedida ? gravada(pedida) : null;
  const dados = {
    objetivo: objetivo === undefined ? anterior?.objetivo ?? null : objetivo || null,
    vigenciaInicio: data(vigenciaInicio, anterior?.vigenciaInicio),
    vigenciaFim: data(vigenciaFim, anterior?.vigenciaFim),
  };
  if (dados.vigenciaInicio && dados.vigenciaFim && dados.vigenciaFim < dados.vigenciaInicio) {
    throw new BadRequestException('O fim do período da ficha não pode ser antes do início.');
  }
  return dados;
}

/** Os campos com valor, como a API os devolve. */
export function dadosRecebidos({ objetivo, vigenciaInicio, vigenciaFim }: DadosDaVersao) {
  const inicio = lida(vigenciaInicio);
  const fim = lida(vigenciaFim);
  return {
    ...(objetivo ? { objetivo } : {}), ...(inicio ? { vigenciaInicio: inicio } : {}), ...(fim ? { vigenciaFim: fim } : {}),
  };
}

/** A versão gravada é a deste pedido? Campo que o pedido não traz veio da versão anterior, e não conta. */
export function mesmosDados(versao: DadosGravados, pedido: DadosDaFicha) {
  const gravados: DadosDaFicha = dadosRecebidos(versao);
  return (['objetivo', 'vigenciaInicio', 'vigenciaFim'] as const)
    .every((campo) => pedido[campo] === undefined || (pedido[campo] || undefined) === gravados[campo]);
}
