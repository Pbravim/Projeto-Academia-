/**
 * A cópia do relatório que vai ao personal não tem campo para dizer o que cada linha "por bloco" é,
 * então isso vai como uma marca no fim do nome, sem palavras: cada tela a traduz no idioma dela.
 * O painel web tem as mesmas marcas (`apps/web/src/telas/planos/posicao.ts`).
 */
export const MARCAS_DO_BLOCO = {
  /** Vivido antes de o personal mudar a posição do aluno. */
  anterior: ' ↩',
  /** Idem, sem saber os dias previstos: a aderência que depende dele não existe. */
  anteriorSemPrevistos: ' ↩?',
  /** Bloco do plano atual que ficou antes de onde o aluno continuou. */
  antesDaPosicao: ' ⤼',
  /**
   * Bloco do plano atual que, na conta do personal, começou antes de o aluno começar. Vem seguida de
   * quantas semanas do bloco ficaram antes (`⇤4`): sem isso a semana atual não se sabe.
   */
  comecouAntes: ' ⇤',
} as const;

export type MarcaDoBloco = keyof typeof MARCAS_DO_BLOCO;

export function lerNomeDoBloco(nome: string): { nome: string; marca: MarcaDoBloco | null; semanasAntes?: number } {
  const cortado = / ⇤(\d{1,4})$/.exec(nome);
  if (cortado) return { nome: nome.slice(0, cortado.index), marca: 'comecouAntes', semanasAntes: Number(cortado[1]) };
  for (const [marca, sufixo] of Object.entries(MARCAS_DO_BLOCO) as [MarcaDoBloco, string][]) {
    if (nome.endsWith(sufixo)) return { nome: nome.slice(0, -sufixo.length), marca };
  }
  return { nome, marca: null };
}

/** O nome sem um fim que seria lido como marca: o nome que o usuário digitou nunca vale como uma. */
export function semMarcas(nome: string): string {
  let limpo = nome;
  for (let lido = lerNomeDoBloco(limpo); lido.marca; lido = lerNomeDoBloco(limpo)) limpo = lido.nome.trim();
  return limpo;
}

/** Há trecho sem dias previstos? Então os totais de aderência da cópia não são um número. */
export const temPrevistoDesconhecido = (blocos: readonly { nome: string }[]) =>
  blocos.some((bloco) => lerNomeDoBloco(bloco.nome).marca === 'anteriorSemPrevistos');

/** Uma semana sem percentual dentro de um trecho desses é "não disponível", não "nada previsto". */
export const semanaSemPrevisto = (blocos: readonly { nome: string; semanaInicial: number; semanaFinal: number | null }[], numero: number) =>
  blocos.some((b) => lerNomeDoBloco(b.nome).marca === 'anteriorSemPrevistos' && numero >= b.semanaInicial && numero <= (b.semanaFinal ?? numero));
