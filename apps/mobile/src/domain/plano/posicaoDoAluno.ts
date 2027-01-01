import type { PosicaoDoAlunoNoPlano } from '@academia/contracts';

const DIA_MS = 86_400_000;
/** Teto da semana num bloco sem fim; o mesmo da API. */
const MAXIMO_SEMANA_SEM_FIM = 520;

/**
 * A nova data de início que põe HOJE no bloco e na semana que o personal escolheu (issue #254).
 *
 * A semana do plano conta de sete em sete dias a partir da data de início (`posicaoNoPlano`), então a
 * data anda em semanas inteiras: o dia da semana em que as semanas viram e o dia em que o aluno está
 * dentro da semana continuam os mesmos.
 *
 * `null` = não há o que mudar: plano sem data de início, que ainda não começou, ou posição que não
 * existe nos blocos (nesses casos o aluno conta como antes).
 */
export function inicioParaPosicao(
  blocos: readonly { semanas: number | null }[], posicao: PosicaoDoAlunoNoPlano, dataInicio: string | null, hoje: Date,
): string | null {
  const partes = dataInicio ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(dataInicio) : null;
  if (!partes) return null;
  // Dias do calendário, sem horário: imune a fuso e a horário de verão.
  const inicio = Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3])) / DIA_MS;
  const dia = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()) / DIA_MS;
  const decorridos = dia - inicio;
  if (decorridos < 0) return null;

  const { bloco, semana } = posicao;
  if (!Number.isInteger(bloco) || bloco < 0 || bloco >= blocos.length) return null;
  if (!Number.isInteger(semana) || semana < 1 || semana > (blocos[bloco].semanas ?? MAXIMO_SEMANA_SEM_FIM)) return null;

  let anteriores = 0;
  for (const { semanas } of blocos.slice(0, bloco)) {
    // Depois de um bloco sem fim nada é alcançado.
    if (semanas == null) return null;
    anteriores += semanas;
  }
  return new Date((dia - (anteriores + semana - 1) * 7 - (decorridos % 7)) * DIA_MS).toISOString().slice(0, 10);
}
