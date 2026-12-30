/** Esforço alvo: repetições que sobram antes da falha (repetições na reserva). */
export const RIR_MINIMO = 0;
export const RIR_MAXIMO = 5;

export interface FaixaTexto { max: string; rir: string }
export interface FaixaValores { execucoesMaximas: number | null; rirAlvo: number | null }

const inteiro = (texto: string): number | null => {
  const limpo = texto.trim();
  if (!/^\d+$/.test(limpo)) return null;
  return Number.parseInt(limpo, 10);
};

/**
 * Lê os campos do editor. O teto só vale quando há piso e ele é maior que o piso
 * (8 a 8 é só "8"); o esforço só vale de 0 a 5. O que não vale vira `null`.
 */
export function interpretarFaixa(repsTexto: string, faixa: FaixaTexto): FaixaValores {
  const piso = inteiro(repsTexto);
  const teto = inteiro(faixa.max);
  const rir = inteiro(faixa.rir);
  return {
    execucoesMaximas: piso !== null && piso > 0 && teto !== null && teto > piso ? teto : null,
    rirAlvo: rir !== null && rir >= RIR_MINIMO && rir <= RIR_MAXIMO ? rir : null,
  };
}

export const faixaComoTexto = (valores: { execucoesMaximas?: number | null; rirAlvo?: number | null }): FaixaTexto => ({
  max: valores.execucoesMaximas != null ? String(valores.execucoesMaximas) : '',
  rir: valores.rirAlvo != null ? String(valores.rirAlvo) : '',
});

/** "8–12" quando há teto acima do piso; senão só o piso. */
export function formatFaixa(piso: number, teto: number | null | undefined): string {
  return teto != null && teto > piso ? `${piso}–${teto}` : String(piso);
}
