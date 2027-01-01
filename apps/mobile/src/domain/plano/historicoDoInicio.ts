import type { BlocoDoTrecho, TrechoDoHistorico } from '@academia/contracts';

/** Os mesmos tetos da API: o app nunca manda o que ela recusaria. */
const MAXIMO_TRECHOS = 60;
const MAXIMO_BLOCOS = 20;
const MAXIMO_NOME = 255;
const MAXIMO_SEMANAS = 52;
const OBJETIVOS = ['hipertrofia', 'forca', 'resistencia', 'deload', 'livre'];
const DIAS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'];
/** Caractere nulo ou metade solta de um par (emoji cortado): o servidor recusa. */
const naoGuardavel = /\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

const DIA_MS = 86_400_000;
const numeroDoDia = (data: string) => Date.parse(`${data}T00:00:00.000Z`) / DIA_MS;
const textoDoDia = (numero: number) => new Date(numero * DIA_MS).toISOString().slice(0, 10);
const diaSeguinte = (data: string, dias = 1) => textoDoDia(numeroDoDia(data) + dias);
const dataValida = (data: unknown): data is string => typeof data === 'string' && /^(19|2\d)\d\d-\d\d-\d\d$/.test(data)
  && !Number.isNaN(numeroDoDia(data)) && textoDoDia(numeroDoDia(data)) === data;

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
 * Só os blocos vividos no trecho interessam ao relatório. Se ainda forem mais do que cabem (o aluno
 * acrescentou blocos por conta própria), o que sobra vira um só, com os dias previstos desconhecidos.
 */
function blocosDoTrecho(blocos: readonly BlocoDoTrecho[], inicio: string, ate: string): BlocoDoTrecho[] {
  const vividos: BlocoDoTrecho[] = [];
  let de: number | null = numeroDoDia(inicio);
  for (const { nome, objetivo, semanas, dias } of blocos) {
    if (de == null || de > numeroDoDia(ate)) break;
    const duracao = semanas == null ? null : Math.min(MAXIMO_SEMANAS, Math.max(1, Math.trunc(semanas)));
    vividos.push({
      nome: nome.slice(0, MAXIMO_NOME).replace(naoGuardavel, ''),
      objetivo: OBJETIVOS.includes(objetivo) ? objetivo : 'livre',
      semanas: duracao,
      dias: dias == null ? null : DIAS.filter((dia) => dias.includes(dia)),
    });
    de = duracao == null ? null : de + duracao * 7;
  }
  if (vividos.length <= MAXIMO_BLOCOS) return vividos;
  return [...vividos.slice(0, MAXIMO_BLOCOS - 1), { nome: '…', objetivo: 'livre', semanas: null, dias: null }];
}

/** O guardado no aparelho não tem formato garantido: um bloco estragado invalida o trecho dele. */
const blocoValido = (bloco: Partial<BlocoDoTrecho> | null) => typeof bloco?.nome === 'string'
  && (bloco.semanas == null || Number.isFinite(bloco.semanas)) && (bloco.dias == null || Array.isArray(bloco.dias));

/** No limite, o primeiro fica: é ele que diz quando o aluno começou. */
const limitar = (trechos: TrechoDoHistorico[]) => (
  trechos.length > MAXIMO_TRECHOS ? [trechos[0], ...trechos.slice(1 - MAXIMO_TRECHOS)] : trechos);

/**
 * O que pode subir para a conta: o mesmo que a API aceita. Trecho com data estragada, fora de ordem
 * ou sobreposto fica de fora do envio, para nunca travar a sincronização do plano.
 */
export function historicoEnviavel(historico: readonly TrechoDoHistorico[]): TrechoDoHistorico[] {
  const aceitos: TrechoDoHistorico[] = [];
  for (const trecho of historico) {
    const { de, ate, inicio, blocos } = trecho ?? {};
    if (!dataValida(de) || !dataValida(ate) || !dataValida(inicio) || !Array.isArray(blocos) || !blocos.every(blocoValido)) continue;
    const anterior = aceitos[aceitos.length - 1];
    if (ate < diaSeguinte(de, -1) || (anterior && de <= anterior.ate)) continue;
    aceitos.push({ de, ate, inicio, blocos: blocosDoTrecho(blocos, inicio, ate) });
  }
  return limitar(aceitos);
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
  const fim = de > ate ? diaSeguinte(de, -1) : ate;
  return limitar([...historico, { de, ate: fim, inicio, blocos: blocosDoTrecho(blocos, inicio, fim) }]);
}
