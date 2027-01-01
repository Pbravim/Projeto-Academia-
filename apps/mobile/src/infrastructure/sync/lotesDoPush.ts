import type { SyncChanges } from '@academia/contracts';

export interface LimitesDoLote {
  bytes: number;
  linhas: number;
}

/**
 * Bem abaixo dos 5 MB que a API aceita no sync. O teto de linhas existe porque a API grava uma a uma
 * numa transação de até 5 segundos: um lote com muitas linhas curtas caberia no pedido, mas não no tempo.
 */
const LIMITES: LimitesDoLote = { bytes: 200_000, linhas: 200 };

/** `since` e os nomes dos campos, que todo pedido leva. */
const BYTES_FIXOS = 512;

/** A mesma ordem em que a API grava: o pai nunca sai depois do filho. */
const ORDEM = [
  'exercises', 'treinos', 'treinoExercicios', 'sessaoTreinos', 'sessaoExercicios', 'seriesRegistradas',
  'serieSegmentos', 'registrosPeso', 'userSettings', 'exerciseAlternatives', 'medidasCorporais',
] as const satisfies readonly (keyof SyncChanges)[];

/** Bytes em UTF-8, que é como o servidor mede; acento ocupa mais de um. */
function bytesDe(valor: unknown): number {
  const texto = JSON.stringify(valor);
  let total = 0;
  for (let i = 0; i < texto.length; i += 1) {
    const codigo = texto.charCodeAt(i);
    if (codigo < 0x80) total += 1;
    else if (codigo < 0x800 || (codigo >= 0xd800 && codigo <= 0xdfff)) total += 2; // emoji: 2 metades de 2 bytes
    else total += 3;
  }
  return total;
}

function loteVazio(): SyncChanges {
  return {
    exercises: [], treinos: [], treinoExercicios: [], sessaoTreinos: [], sessaoExercicios: [],
    seriesRegistradas: [], serieSegmentos: [], registrosPeso: [], userSettings: [], exerciseAlternatives: [],
  };
}

/**
 * Divide o que há por enviar em pedidos que a API aceita, sempre pelo menos um (o pedido vazio busca
 * o que mudou no servidor). Medidas e plano só aparecem no lote que os leva: servidor antigo recusa
 * campo desconhecido. O plano vai inteiro com os blocos, para outro aparelho nunca receber um plano
 * pela metade; o que sozinho passa do limite vai num lote só seu.
 */
export function dividirEmLotes(pendentes: SyncChanges, limites: LimitesDoLote = LIMITES): SyncChanges[] {
  const lotes: SyncChanges[] = [loteVazio()];
  let bytes = BYTES_FIXOS;
  let linhas = 0;

  const loteCom = (maisBytes: number, maisLinhas: number): SyncChanges => {
    if (linhas > 0 && (bytes + maisBytes > limites.bytes || linhas + maisLinhas > limites.linhas)) {
      lotes.push(loteVazio());
      bytes = BYTES_FIXOS;
      linhas = 0;
    }
    bytes += maisBytes;
    linhas += maisLinhas;
    return lotes[lotes.length - 1];
  };

  for (const campo of ORDEM) {
    for (const linha of pendentes[campo] ?? []) {
      const lote = loteCom(bytesDe(linha) + 1, 1);
      ((lote[campo] ??= []) as unknown[]).push(linha);
    }
  }

  const { planos = [], planoBlocos = [] } = pendentes;
  if (planos.length + planoBlocos.length > 0) {
    Object.assign(loteCom(bytesDe({ planos, planoBlocos }), planos.length + planoBlocos.length), { planos, planoBlocos });
  }
  return lotes;
}
