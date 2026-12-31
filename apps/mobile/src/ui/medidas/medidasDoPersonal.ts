import type { Avaliacao } from '@academia/contracts';

import { type Circunferencia, CIRCUNFERENCIAS, DOBRAS, type ValoresDeMedida } from '../../domain/medidas/medidas';
import { type AppLocale, translate } from '../shared/i18n/core';

/** Medidas de uma avaliação publicada pelo personal, na forma que o gráfico do aluno usa. Só leitura. */
export interface MedidaDoPersonal {
  id: string;
  dataRegistro: string;
  valores: ValoresDeMedida;
  /** O percentual que o servidor calculou com o sexo e o nascimento informados na avaliação. */
  gordura: { percentual: number; protocolo: 'jp3' | 'jp7' } | null;
}

const normalizar = (texto: string) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Nome da região, como o app a chama em qualquer idioma → chave da circunferência. */
const IDIOMAS: readonly AppLocale[] = ['pt-BR', 'en-US'];
const circunferenciaPeloNome: ReadonlyMap<string, Circunferencia> = new Map(
  IDIOMAS.flatMap((locale) => CIRCUNFERENCIAS.map((local) => [normalizar(translate(locale, `medidas.circ.${local}`)), local] as const)),
);

/** Meio-dia local do dia da avaliação: a data não muda de dia em nenhum fuso. */
export function instanteDoDia(data: string): string {
  const [ano, mes, dia] = data.slice(0, 10).split('-').map(Number);
  return new Date(ano, mes - 1, dia, 12).toISOString();
}

/** Avaliação datada no futuro (erro de digitação do personal) não entra: viraria o valor "atual" do aluno. */
function ateHoje(avaliacoes: readonly Avaliacao[], hoje: Date): readonly Avaliacao[] {
  const dia = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
  return avaliacoes.filter((avaliacao) => avaliacao.data.slice(0, 10) <= dia);
}

/**
 * Dobras e circunferências das avaliações, com as mesmas chaves do registro do aluno. O personal
 * dá nome livre às circunferências: só entram as que têm o nome de uma região do app ("Cintura",
 * "Braço direito"); as outras continuam visíveis na própria avaliação. Avaliação sem nenhuma
 * dessas medidas nem percentual de gordura fica de fora.
 */
export function medidasDoPersonal(avaliacoes: readonly Avaliacao[], hoje: Date = new Date()): MedidaDoPersonal[] {
  return ateHoje(avaliacoes, hoje).flatMap((avaliacao) => {
    const valores: ValoresDeMedida = {};
    for (const { nome, valorCm } of avaliacao.circunferencias ?? []) {
      const local = circunferenciaPeloNome.get(normalizar(nome));
      if (local && valores[`circ.${local}`] === undefined) valores[`circ.${local}`] = valorCm;
    }
    for (const dobra of DOBRAS) {
      const valor = avaliacao.composicao?.dobrasMm?.[dobra];
      if (valor !== undefined) valores[`dobra.${dobra}`] = valor;
    }
    const gordura = avaliacao.gordura ?? null;
    if (!gordura && Object.keys(valores).length === 0) return [];
    return [{ id: `avaliacao:${avaliacao.id}`, dataRegistro: instanteDoDia(avaliacao.data), valores, gordura }];
  });
}

/** Pesos das avaliações, para o gráfico de peso do aluno. */
export function pesosDoPersonal(avaliacoes: readonly Avaliacao[], hoje: Date = new Date()): { id: string; dataRegistro: string; pesoKg: number }[] {
  return ateHoje(avaliacoes, hoje).flatMap((avaliacao) => (avaliacao.pesoKg === undefined
    ? [] : [{ id: `avaliacao:${avaliacao.id}`, dataRegistro: instanteDoDia(avaliacao.data), pesoKg: avaliacao.pesoKg }]));
}
