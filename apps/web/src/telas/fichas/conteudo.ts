import type { AtualizarPrescricao, ParametrosPrescricao, RecomendacaoPrescrita } from '@academia/contracts';

import { errosDosDados, montarDados } from './dados';
import { type Campo, camposDoTipo, type Linha, MAXIMO_DE_EXERCICIOS, metodosDoTipo, podeAgrupar, type Rascunho } from './rascunho';

export type ConteudoDaFicha = Omit<AtualizarPrescricao, 'versaoBase'>;

/** Rótulo e limites de cada número: os mesmos que o DTO da API declara. */
export const CAMPOS: Record<Campo, { rotulo: string; min: number; max: number; decimal?: true }> = {
  series: { rotulo: 'Séries', min: 1, max: 9999 },
  repeticoes: { rotulo: 'Repetições', min: 1, max: 9999 },
  // 999: teto que a sincronização da sessão do aluno aceita (o mesmo limite do aplicativo).
  repeticoesMax: { rotulo: 'Repetições, máximo da faixa', min: 2, max: 999 },
  cargaKg: { rotulo: 'Carga (kg)', min: 0, max: 9999, decimal: true },
  duracaoSegundos: { rotulo: 'Duração (s)', min: 1, max: 86400 },
  descansoSegundos: { rotulo: 'Descanso (s)', min: 0, max: 86400 },
};

/** `undefined` = vazio; `null` = não é um número dentro dos limites. */
export function lerNumero(campo: Campo, entrada: string | undefined): number | null | undefined {
  const texto = entrada?.trim();
  if (!texto) return undefined;
  const { min, max, decimal } = CAMPOS[campo];
  if (!(decimal ? /^\d+(?:[.,]\d+)?$/ : /^\d+$/).test(texto)) return null;
  const valor = Number(texto.replace(',', '.'));
  return valor < min || valor > max ? null : valor;
}

/**
 * O formato dos campos e a faixa de repetições (a recusa da API não diz o exercício). As demais
 * regras da ficha são da API, e a recusa dela aparece na tela.
 */
export function errosDoRascunho({ nome, exercicios, ...dados }: Rascunho): string[] {
  const erros: string[] = [];
  if (!nome.trim()) erros.push('Dê um nome à ficha.');
  if (nome.trim().length > 120) erros.push('O nome da ficha tem no máximo 120 caracteres.');
  erros.push(...Object.values(errosDosDados(dados)));
  if (!exercicios.length) erros.push('Adicione pelo menos um exercício.');
  if (exercicios.length > MAXIMO_DE_EXERCICIOS) erros.push(`A ficha tem no máximo ${MAXIMO_DE_EXERCICIOS} exercícios.`);
  for (const linha of exercicios) {
    for (const campo of camposDoTipo(linha.tipo)) {
      if (lerNumero(campo, linha.campos[campo]) !== null) continue;
      const { rotulo, min, max, decimal } = CAMPOS[campo];
      erros.push(`${linha.nome} · ${rotulo}: informe um número${decimal ? '' : ' inteiro'} de ${min} a ${max}.`);
    }
    if (faixaInvalida(linha)) {
      erros.push(`${linha.nome}: na faixa de repetições, informe o mínimo e um máximo maior que ele.`);
    }
  }
  return erros;
}

function faixaInvalida({ tipo, campos }: Linha): boolean {
  if (!camposDoTipo(tipo).includes('repeticoesMax')) return false;
  const minimo = lerNumero('repeticoes', campos.repeticoes);
  const maximo = lerNumero('repeticoesMax', campos.repeticoesMax);
  // Valor fora do formato já foi apontado no próprio campo.
  return typeof maximo === 'number' && minimo !== null && (minimo === undefined || maximo <= minimo);
}

/** Nomes dos exercícios sem séries, sem repetições e sem duração. Não impede publicar: a tela avisa antes. */
export function semSeriesNemRepeticoes(exercicios: readonly Linha[]): string[] {
  const quanto: Campo[] = ['series', 'repeticoes', 'duracaoSegundos'];
  return exercicios
    .filter(({ tipo, campos }) => camposDoTipo(tipo).every((campo) => !quanto.includes(campo) || lerNumero(campo, campos[campo]) === undefined))
    .map(({ nome }) => nome);
}

/** Numera os grupos na ordem da ficha, como o aplicativo faz. */
function gruposDasLinhas(linhas: readonly Linha[]): (number | undefined)[] {
  const grupos: (number | undefined)[] = [];
  let proximo = 0;
  linhas.forEach((linha, indice) => {
    if (!linha.agrupado || !podeAgrupar(linhas, indice)) return;
    grupos[indice - 1] ??= ++proximo;
    grupos[indice] = grupos[indice - 1];
  });
  return grupos;
}

/** O corpo enviado à API. Chame só quando `errosDoRascunho` não apontar nada. */
export function montarConteudo({ nome, exercicios, ...dados }: Rascunho): ConteudoDaFicha {
  const grupos = gruposDasLinhas(exercicios);
  const recomendacoes = exercicios.flatMap((linha, indice): RecomendacaoPrescrita[] => {
    const valores: ParametrosPrescricao = {};
    for (const campo of camposDoTipo(linha.tipo)) {
      const valor = lerNumero(campo, linha.campos[campo]);
      if (typeof valor === 'number') valores[campo] = valor;
    }
    if (linha.metodo && metodosDoTipo(linha.tipo).includes(linha.metodo)) valores.metodo = linha.metodo;
    if (grupos[indice] !== undefined) valores.grupo = grupos[indice];
    return Object.keys(valores).length ? [{ exercicioId: linha.id, ...valores }] : [];
  });
  const detalhesExercicios = exercicios.flatMap((linha) =>
    (linha.instrucoes.trim() ? [{ exercicioId: linha.id, instrucoes: linha.instrucoes.trim() }] : []));
  return {
    nome: nome.trim(),
    ...montarDados(dados),
    exercicioIds: exercicios.map(({ id }) => id),
    ...(recomendacoes.length ? { recomendacoes } : {}),
    ...(detalhesExercicios.length ? { detalhesExercicios } : {}),
  };
}
