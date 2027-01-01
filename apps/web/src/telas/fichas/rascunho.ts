import type {
  ExercicioDePrescricao, MetodoPrescrito, PrescricaoRecebida, TipoExercicioPrescrito,
} from '@academia/contracts';

import { dadosDaFichaPublicada, type DadosEmRascunho } from './dados';

export type Campo = 'series' | 'repeticoes' | 'repeticoesMax' | 'cargaKg' | 'duracaoSegundos' | 'descansoSegundos';

/** Um exercício da ficha em montagem. Os números ficam como o personal digitou. */
export interface Linha {
  id: string;
  nome: string;
  tipo: TipoExercicioPrescrito;
  proprio?: boolean;
  instrucoes: string;
  /** A ficha publicada já trazia instruções: o campo continua na tela mesmo apagado. */
  temInstrucoes?: true;
  campos: Partial<Record<Campo, string>>;
  metodo: MetodoPrescrito | '';
  /** Feito em sequência com o anterior (bi-set, tri-set, circuito), como no aplicativo. */
  agrupado: boolean;
}

export interface Rascunho extends DadosEmRascunho {
  nome: string;
  exercicios: Linha[];
  /** Só na edição: a versão publicada sobre a qual o rascunho começou. */
  versaoBase?: number;
  /** Identificador da ficha nova: a mesma tentativa repetida não cria outra ficha. */
  tentativaId?: string;
  /** A recusa da última publicação, guardada para quem só voltar depois. */
  falha?: string;
}

export const MAXIMO_DE_EXERCICIOS = 50;

export function camposDoTipo(tipo: TipoExercicioPrescrito): Campo[] {
  if (tipo === 'reps_load') return ['series', 'repeticoes', 'repeticoesMax', 'cargaKg', 'descansoSegundos'];
  if (tipo === 'reps_only') return ['series', 'repeticoes', 'repeticoesMax', 'descansoSegundos'];
  return ['series', 'duracaoSegundos', 'descansoSegundos'];
}

/** Drop-set e pirâmide mexem na carga; rest-pause só precisa de repetições. Por tempo, nenhum. */
export function metodosDoTipo(tipo: TipoExercicioPrescrito): MetodoPrescrito[] {
  if (tipo === 'reps_load') return ['drop_set', 'piramide', 'rest_pause'];
  return tipo === 'reps_only' ? ['rest_pause'] : [];
}

const deRepeticoes = (tipo: TipoExercicioPrescrito) => tipo === 'reps_load' || tipo === 'reps_only';

export function podeAgrupar(linhas: readonly Pick<Linha, 'tipo'>[], indice: number): boolean {
  return indice > 0 && deRepeticoes(linhas[indice].tipo) && deRepeticoes(linhas[indice - 1].tipo);
}

export const rascunhoVazio = (): Rascunho => ({ nome: '', exercicios: [] });

export function rascunhoDaFicha(ficha: PrescricaoRecebida): Rascunho {
  const exercicios = ficha.exercicios.map((exercicio, indice): Linha => {
    const { id, nome, tipo, proprio, instrucoes, recomendacao } = exercicio;
    const anterior: ExercicioDePrescricao | undefined = ficha.exercicios[indice - 1];
    const campos = Object.fromEntries(camposDoTipo(tipo).flatMap((campo) => {
      const valor = recomendacao?.[campo];
      return valor === undefined ? [] : [[campo, String(valor).replace('.', ',')]];
    }));
    return {
      id, nome, tipo, ...(proprio ? { proprio } : {}), instrucoes: instrucoes ?? '', campos,
      ...(instrucoes ? { temInstrucoes: true as const } : {}),
      metodo: metodosDoTipo(tipo).find((metodo) => metodo === recomendacao?.metodo) ?? '',
      agrupado: podeAgrupar(ficha.exercicios, indice) && recomendacao?.grupo !== undefined &&
        anterior?.recomendacao?.grupo === recomendacao.grupo,
    };
  });
  return { nome: ficha.nome, ...dadosDaFichaPublicada(ficha), exercicios, versaoBase: ficha.versao };
}

/** Depois de mudar a lista, ninguém fica marcado onde não há com quem agrupar. */
function comListaAjustada(rascunho: Rascunho, exercicios: Linha[]): Rascunho {
  return {
    ...rascunho,
    exercicios: exercicios.map((linha, indice) =>
      (linha.agrupado && !podeAgrupar(exercicios, indice) ? { ...linha, agrupado: false } : linha)),
  };
}

export function adicionar(rascunho: Rascunho, exercicio: Pick<Linha, 'id' | 'nome' | 'tipo'>): Rascunho {
  if (rascunho.exercicios.length >= MAXIMO_DE_EXERCICIOS || rascunho.exercicios.some(({ id }) => id === exercicio.id)) return rascunho;
  const { id, nome, tipo } = exercicio;
  return { ...rascunho, exercicios: [...rascunho.exercicios, { id, nome, tipo, instrucoes: '', campos: {}, metodo: '', agrupado: false }] };
}

/** Tirar o primeiro de um grupo solta o seguinte, para ele não entrar no grupo de cima. */
export function remover(rascunho: Rascunho, id: string): Rascunho {
  const indice = rascunho.exercicios.findIndex((linha) => linha.id === id);
  if (indice < 0) return rascunho;
  const abriaOGrupo = !rascunho.exercicios[indice].agrupado;
  const exercicios = rascunho.exercicios.map((linha, i) => (i === indice + 1 && abriaOGrupo ? { ...linha, agrupado: false } : linha));
  exercicios.splice(indice, 1);
  return comListaAjustada(rascunho, exercicios);
}

/** Trechos de `[início, fim)`: um grupo inteiro ou um exercício solto. */
function blocos(linhas: readonly Linha[]): [number, number][] {
  const trechos: [number, number][] = [];
  linhas.forEach((linha, indice) => {
    if (linha.agrupado && trechos.length) trechos[trechos.length - 1][1] = indice + 1;
    else trechos.push([indice, indice + 1]);
  });
  return trechos;
}

/**
 * Mover nunca muda quem está agrupado com quem. Dentro do grupo, os exercícios trocam de ordem; na
 * borda dele, o grupo anda inteiro; um exercício solto pula o grupo vizinho inteiro.
 */
export function mover(rascunho: Rascunho, id: string, passo: -1 | 1): Rascunho {
  const linhas = rascunho.exercicios;
  const de = linhas.findIndex((linha) => linha.id === id);
  if (de < 0) return rascunho;
  const trechos = blocos(linhas);
  const atual = trechos.findIndex(([inicio, fim]) => de >= inicio && de < fim);
  const [inicio, fim] = trechos[atual];
  const para = de + passo;
  if (para >= inicio && para < fim) {
    const exercicios = [...linhas];
    exercicios[para] = { ...linhas[de], agrupado: linhas[para].agrupado };
    exercicios[de] = { ...linhas[para], agrupado: linhas[de].agrupado };
    return comListaAjustada(rascunho, exercicios);
  }
  const vizinho = atual + passo;
  if (vizinho < 0 || vizinho >= trechos.length) return rascunho;
  const partes = trechos.map(([a, b]) => linhas.slice(a, b));
  [partes[atual], partes[vizinho]] = [partes[vizinho], partes[atual]];
  return comListaAjustada(rascunho, partes.flat());
}

export function alterarLinha(rascunho: Rascunho, id: string, mudanca: Partial<Pick<Linha, 'instrucoes' | 'metodo' | 'agrupado'>>): Rascunho {
  return { ...rascunho, exercicios: rascunho.exercicios.map((linha) => (linha.id === id ? { ...linha, ...mudanca } : linha)) };
}

export function alterarCampo(rascunho: Rascunho, id: string, campo: Campo, valor: string): Rascunho {
  return {
    ...rascunho,
    exercicios: rascunho.exercicios.map((linha) => (linha.id === id ? { ...linha, campos: { ...linha.campos, [campo]: valor } } : linha)),
  };
}
