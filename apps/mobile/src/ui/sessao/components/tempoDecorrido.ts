/** Quanto tempo de treino já passou, em minutos inteiros (nunca negativo). */
export function minutosDecorridos(dataHoraInicio: string, agora: number): number | null {
  const inicio = Date.parse(dataHoraInicio);
  if (!Number.isFinite(inicio)) return null;
  return Math.max(0, Math.floor((agora - inicio) / 60_000));
}

/**
 * Chave do texto de progresso da sessão: nada enquanto não há exercício (sessão
 * livre recém-aberta) e singular quando há um só.
 */
export function chaveProgresso(total: number): 'sessao.ativa.progresso' | 'sessao.ativa.progressoUm' | null {
  if (total <= 0) return null;
  return total === 1 ? 'sessao.ativa.progressoUm' : 'sessao.ativa.progresso';
}

export function formatDecorrido(minutos: number): string {
  if (minutos < 60) return `${minutos} min`;
  return `${Math.floor(minutos / 60)} h ${String(minutos % 60).padStart(2, '0')} min`;
}
