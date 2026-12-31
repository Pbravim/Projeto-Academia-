import type { TrechoDoHistorico } from '@academia/contracts';

/** Os mesmos tetos da API. */
const MAXIMO_TRECHOS = 60;
const MAXIMO_BLOCOS = 100;
const MAXIMO_NOME = 255;

const DIA_MS = 86_400_000;
const diaSeguinte = (data: string, dias = 1) => new Date(Date.parse(`${data}T00:00:00.000Z`) + dias * DIA_MS).toISOString().slice(0, 10);

/** Lê o que está guardado no aparelho; texto ausente ou estragado vale como sem histórico. */
export function lerHistorico(texto: string | null | undefined): TrechoDoHistorico[] {
  if (!texto) return [];
  try {
    const lido: unknown = JSON.parse(texto);
    return Array.isArray(lido) ? (lido as TrechoDoHistorico[]) : [];
  } catch {
    return [];
  }
}

/**
 * Fecha, na véspera de `hoje`, o trecho que vinha sendo contado a partir de `inicio`. O começo de um
 * trecho é o dia seguinte ao anterior; o do primeiro é o dia em que o aluno de fato começou, e nunca
 * muda. Duas mudanças no mesmo dia viram um trecho só.
 */
export function fecharTrecho(
  historico: readonly TrechoDoHistorico[], inicio: string, blocos: TrechoDoHistorico['blocos'], hoje: string,
): TrechoDoHistorico[] {
  const anterior = historico[historico.length - 1];
  const de = anterior ? diaSeguinte(anterior.ate) : inicio;
  const ate = diaSeguinte(hoje, -1);
  if (anterior && de > ate) return [...historico];
  const trecho = {
    de, ate: de > ate ? diaSeguinte(de, -1) : ate, inicio,
    blocos: blocos.slice(0, MAXIMO_BLOCOS).map((bloco) => ({ ...bloco, nome: bloco.nome.slice(0, MAXIMO_NOME) })),
  };
  const todos = [...historico, trecho];
  // No limite, o primeiro fica: é ele que diz quando o aluno começou.
  return todos.length > MAXIMO_TRECHOS ? [todos[0], ...todos.slice(1 - MAXIMO_TRECHOS)] : todos;
}
