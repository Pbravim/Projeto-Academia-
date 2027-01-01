import { gorduraCorporal, idadeEm, type PerfilCorporal } from '../../domain/medidas/gorduraCorporal';
import {
type ChaveDeMedida,   CHAVES_DE_MEDIDA, type MedidaCorporalPrimitives, VALOR_MAXIMO_DE_MEDIDA, type ValoresDeMedida,
} from '../../domain/medidas/medidas';
import { parseDecimalInput } from '../../shared/utils/parseDecimalInput';
import type { AppLocale } from '../shared/i18n/core';
import { formatCompactDate, formatFixedDecimal, formatMediumDate } from '../shared/i18n/formatters';

import type { MedidaDoPersonal } from './medidasDoPersonal';

/** O que o gráfico pode mostrar: uma medida ou o percentual de gordura. */
export type SerieDeMedida = ChaveDeMedida | 'gordura';

export interface MedidasViewModel {
  vazio: boolean;
  ultima: { data: string; gordura: string | null; protocolo: 'jp3' | 'jp7' | null } | null;
  series: { chave: SerieDeMedida; selecionada: boolean }[];
  pontos: { value: number; label: string }[];
  unidade: 'cm' | 'mm' | '%';
  /** `doPersonal` marca a linha que veio de uma avaliação publicada: só leitura. */
  historico: { id: string; data: string; quantidade: number; gordura: string | null; doPersonal?: true }[];
}

const percentual = (valor: number, locale: AppLocale) => `${formatFixedDecimal(valor, locale, 1)}%`;

export const unidadeDaSerie = (serie: SerieDeMedida): MedidasViewModel['unidade'] =>
  serie === 'gordura' ? '%' : serie.startsWith('dobra.') ? 'mm' : 'cm';

/** `medidas` vem da mais recente para a mais antiga, como o repositório entrega. */
export function buildMedidasViewModel(
  medidas: readonly MedidaCorporalPrimitives[],
  perfil: PerfilCorporal | null,
  locale: AppLocale,
  serieSelecionada: SerieDeMedida | null,
  /** Medidas das avaliações do personal: entram no gráfico e no histórico, sem edição. */
  doPersonal: readonly MedidaDoPersonal[] = [],
): MedidasViewModel {
  const proprias = medidas.map((medida) => ({
    medida: medida as Pick<MedidaCorporalPrimitives, 'id' | 'dataRegistro' | 'valores'>,
    gordura: gorduraCorporal(medida.valores, perfil, new Date(medida.dataRegistro)) as { percentual: number; protocolo: 'jp3' | 'jp7' } | null,
    doPersonal: false,
  }));
  const comGordura = doPersonal.length === 0 ? proprias : [
    ...proprias, ...doPersonal.map(({ gordura, ...medida }) => ({ medida, gordura, doPersonal: true })),
  ].sort((a, b) => b.medida.dataRegistro.localeCompare(a.medida.dataRegistro));
  const disponiveis: SerieDeMedida[] = [
    ...(comGordura.some((m) => m.gordura) ? ['gordura' as const] : []),
    ...CHAVES_DE_MEDIDA.filter((chave) => comGordura.some((m) => m.medida.valores[chave] != null)),
  ];
  const selecionada = serieSelecionada && disponiveis.includes(serieSelecionada) ? serieSelecionada : disponiveis[0] ?? null;
  const pontos = selecionada == null ? [] : [...comGordura].reverse().flatMap(({ medida, gordura }) => {
    const value = selecionada === 'gordura' ? gordura?.percentual : medida.valores[selecionada];
    return value == null ? [] : [{ value, label: formatCompactDate(medida.dataRegistro, locale) }];
  });
  const [primeira] = comGordura;
  return {
    vazio: comGordura.length === 0,
    ultima: primeira ? {
      data: formatMediumDate(primeira.medida.dataRegistro, locale),
      gordura: primeira.gordura ? percentual(primeira.gordura.percentual, locale) : null,
      protocolo: primeira.gordura?.protocolo ?? null,
    } : null,
    series: disponiveis.map((chave) => ({ chave, selecionada: chave === selecionada })),
    pontos,
    unidade: selecionada ? unidadeDaSerie(selecionada) : 'cm',
    historico: comGordura.map(({ medida, gordura, doPersonal: daAvaliacao }) => ({
      ...(daAvaliacao ? { doPersonal: true as const } : {}),
      id: medida.id,
      data: formatMediumDate(medida.dataRegistro, locale),
      quantidade: Object.keys(medida.valores).length,
      gordura: gordura ? percentual(gordura.percentual, locale) : null,
    })),
  };
}

export type CamposDeMedida = Partial<Record<ChaveDeMedida, string>>;

/** Lê o formulário: campo vazio fica de fora; o que não é número válido é devolvido em `invalidas`. */
export function lerFormulario(campos: CamposDeMedida): { valores: ValoresDeMedida; invalidas: ChaveDeMedida[] } {
  const valores: ValoresDeMedida = {};
  const invalidas: ChaveDeMedida[] = [];
  for (const chave of CHAVES_DE_MEDIDA) {
    const texto = campos[chave]?.trim();
    if (!texto) continue;
    const numero = /^\d+([.,]\d+)?$/.test(texto) ? parseDecimalInput(texto) : Number.NaN;
    if (Number.isFinite(numero) && numero > 0 && numero <= VALOR_MAXIMO_DE_MEDIDA) valores[chave] = numero;
    else invalidas.push(chave);
  }
  return { valores, invalidas };
}

/** Preenche o formulário com uma medição já guardada, para editar. */
export function camposDaMedida(valores: ValoresDeMedida, locale: AppLocale): CamposDeMedida {
  const campos: CamposDeMedida = {};
  for (const chave of CHAVES_DE_MEDIDA) {
    const valor = valores[chave];
    if (valor != null) campos[chave] = formatFixedDecimal(valor, locale, Number.isInteger(valor) ? 0 : 1);
  }
  return campos;
}

/** `DD/MM/AAAA` → `AAAA-MM-DD`; `null` se não for uma data de nascimento possível hoje. */
export function nascimentoDoTexto(texto: string, hoje: Date): string | null {
  const partes = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(texto.trim());
  if (!partes) return null;
  const [dia, mes, ano] = [Number(partes[1]), Number(partes[2]), Number(partes[3])];
  const data = new Date(ano, mes - 1, dia);
  if (data.getFullYear() !== ano || data.getMonth() !== mes - 1 || data.getDate() !== dia) return null;
  const iso = `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  return data.getTime() <= hoje.getTime() && idadeEm(iso, hoje) != null ? iso : null;
}

export function textoDoNascimento(iso: string): string {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : '';
}

/** Enquanto digita: só números, com as barras nos lugares. */
export function mascararNascimento(texto: string): string {
  const digitos = texto.replace(/\D/g, '').slice(0, 8);
  return [digitos.slice(0, 2), digitos.slice(2, 4), digitos.slice(4)].filter(Boolean).join('/');
}
