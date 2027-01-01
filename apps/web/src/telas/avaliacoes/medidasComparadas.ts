/**
 * Portado de `apps/mobile/src/ui/avaliacoes/comparacaoAvaliacoes.ts`: mesmas medidas, mesma ordem,
 * mesma diferença (só absoluta, a duas casas) e mesmo pareamento de fotos por pose.
 */
import type { Avaliacao, DobraAvaliacao, FotoAvaliacao, PoseFotoAvaliacao } from '@academia/contracts';

import { dobras, poses, ROTULOS_DAS_DOBRAS } from './formulario';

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
  /** Nome que aparece mais de uma vez dentro de uma das avaliações: vale o primeiro valor. */
  repetida?: true;
}

export interface FotosDaPose { pose: PoseFotoAvaliacao; antes?: FotoAvaliacao; depois?: FotoAvaliacao }

/** O que a comparação lê; as fotos de uma avaliação compartilhada vêm da lista de itens, não dela. */
export type Comparavel = Pick<Avaliacao, 'data' | 'pesoKg' | 'alturaCm' | 'circunferencias' | 'composicao' | 'gordura' | 'fotos'>;

// `|| 0` troca o zero negativo (que apareceria como "-0") por zero.
const arredondar = (valor: number) => Math.round(valor * 100) / 100 || 0;
// Como no aplicativo, sem maiúsculas nem espaços nas pontas; o NFC iguala o acento composto ao separado.
const nomeNormal = (nome: string) => nome.normalize('NFC').trim();
const chaveDoNome = (nome: string) => nomeNormal(nome).toLocaleLowerCase();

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
export function compararAvaliacoes(antes: Comparavel, depois: Comparavel): LinhaComparada[] {
  const linhas: (LinhaComparada | null)[] = [
    linha('peso', { tipo: 'peso' }, 'kg', antes.pesoKg, depois.pesoKg),
    linha('altura', { tipo: 'altura' }, 'cm', antes.alturaCm, depois.alturaCm),
    linha('gordura', { tipo: 'gordura' }, '%', antes.gordura?.percentual, depois.gordura?.percentual),
    ...dobras.map((dobra) => linha(`dobra:${dobra}`, { tipo: 'dobra', dobra }, 'mm', antes.composicao?.dobrasMm?.[dobra], depois.composicao?.dobrasMm?.[dobra])),
  ];
  const nomes = new Map<string, string>();
  for (const { nome } of [...(antes.circunferencias ?? []), ...(depois.circunferencias ?? [])]) {
    if (!nomes.has(chaveDoNome(nome))) nomes.set(chaveDoNome(nome), nomeNormal(nome));
  }
  const valor = (avaliacao: Comparavel, chave: string) => avaliacao.circunferencias?.find(({ nome }) => chaveDoNome(nome) === chave)?.valorCm;
  for (const [chave, nome] of nomes) {
    const nova = linha(`circunferencia:${chave}`, { tipo: 'circunferencia', nome }, 'cm', valor(antes, chave), valor(depois, chave));
    const repete = (avaliacao: Comparavel) => (avaliacao.circunferencias ?? []).filter((item) => chaveDoNome(item.nome) === chave).length > 1;
    linhas.push(nova && (repete(antes) || repete(depois)) ? { ...nova, repetida: true } : nova);
  }
  return linhas.filter((item): item is LinhaComparada => item !== null);
}

/** Para cada pose que alguma das duas avaliações fotografou, a primeira foto dessa pose de cada uma. */
export function fotosPorPose(antes: Comparavel, depois: Comparavel): FotosDaPose[] {
  const daPose = (avaliacao: Comparavel, pose: PoseFotoAvaliacao) => avaliacao.fotos?.find((foto) => foto.pose === pose);
  return poses
    .map((pose) => ({ pose, antes: daPose(antes, pose), depois: daPose(depois, pose) }))
    .filter((par) => par.antes || par.depois);
}

/** Os rótulos de `CompararAvaliacoes.tsx`. */
export function nomeDaMedida({ medida }: Pick<LinhaComparada, 'medida'>): string {
  if (medida.tipo === 'peso') return 'Peso';
  if (medida.tipo === 'altura') return 'Altura';
  if (medida.tipo === 'gordura') return 'Gordura corporal';
  if (medida.tipo === 'dobra') return `Dobra: ${ROTULOS_DAS_DOBRAS[medida.dobra].toLowerCase()}`;
  return medida.nome;
}
