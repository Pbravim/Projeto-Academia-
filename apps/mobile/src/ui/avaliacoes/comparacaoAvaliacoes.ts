import type { Avaliacao, DobraAvaliacao, FotoAvaliacao, PoseFotoAvaliacao } from '@academia/contracts';

import { dobras, poses } from './avaliacaoFormulario';

export type MedidaComparada =
  | { tipo: 'peso' }
  | { tipo: 'altura' }
  | { tipo: 'gordura' }
  | { tipo: 'dobra'; dobra: DobraAvaliacao }
  | { tipo: 'circunferencia'; nome: string };

export interface LinhaComparada {
  chave: string;
  medida: MedidaComparada;
  unidade: 'kg' | 'cm' | 'mm' | '%';
  antes?: number;
  depois?: number;
  /** `depois − antes`, quando as duas avaliações têm a medida. */
  diferenca?: number;
}

export interface FotosDaPose { pose: PoseFotoAvaliacao; antes?: FotoAvaliacao; depois?: FotoAvaliacao }

const arredondar = (valor: number) => Math.round(valor * 100) / 100;
const chaveDoNome = (nome: string) => nome.trim().toLocaleLowerCase();

function linha(chave: string, medida: MedidaComparada, unidade: LinhaComparada['unidade'], antes?: number, depois?: number): LinhaComparada | null {
  if (antes === undefined && depois === undefined) return null;
  return {
    chave, medida, unidade,
    ...(antes === undefined ? {} : { antes }), ...(depois === undefined ? {} : { depois }),
    ...(antes === undefined || depois === undefined ? {} : { diferenca: arredondar(depois - antes) }),
  };
}

/**
 * As medidas que pelo menos uma das duas avaliações tem, na ordem: peso, altura, gordura, dobras
 * e circunferências. Circunferências casam pelo nome, sem diferenciar maiúsculas nem espaços nas
 * pontas; a ordem é a da avaliação mais antiga, depois as que só a mais nova tem.
 */
export function compararAvaliacoes(antes: Avaliacao, depois: Avaliacao): LinhaComparada[] {
  const linhas: (LinhaComparada | null)[] = [
    linha('peso', { tipo: 'peso' }, 'kg', antes.pesoKg, depois.pesoKg),
    linha('altura', { tipo: 'altura' }, 'cm', antes.alturaCm, depois.alturaCm),
    linha('gordura', { tipo: 'gordura' }, '%', antes.gordura?.percentual, depois.gordura?.percentual),
    ...dobras.map((dobra) => linha(`dobra:${dobra}`, { tipo: 'dobra', dobra }, 'mm', antes.composicao?.dobrasMm?.[dobra], depois.composicao?.dobrasMm?.[dobra])),
  ];
  const nomes = new Map<string, string>();
  for (const { nome } of [...(antes.circunferencias ?? []), ...(depois.circunferencias ?? [])]) {
    if (!nomes.has(chaveDoNome(nome))) nomes.set(chaveDoNome(nome), nome.trim());
  }
  const valor = (avaliacao: Avaliacao, chave: string) => avaliacao.circunferencias?.find(({ nome }) => chaveDoNome(nome) === chave)?.valorCm;
  for (const [chave, nome] of nomes) {
    linhas.push(linha(`circunferencia:${chave}`, { tipo: 'circunferencia', nome }, 'cm', valor(antes, chave), valor(depois, chave)));
  }
  return linhas.filter((item): item is LinhaComparada => item !== null);
}

/** Para cada pose que alguma das duas avaliações fotografou, a primeira foto dessa pose de cada uma. */
export function fotosPorPose(antes: Avaliacao, depois: Avaliacao): FotosDaPose[] {
  const daPose = (avaliacao: Avaliacao, pose: PoseFotoAvaliacao) => avaliacao.fotos?.find((foto) => foto.pose === pose);
  return poses
    .map((pose) => ({ pose, antes: daPose(antes, pose), depois: daPose(depois, pose) }))
    .filter((par) => par.antes || par.depois);
}
