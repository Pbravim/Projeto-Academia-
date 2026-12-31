import type { Avaliacao, ItemCompartilhado } from '@academia/contracts';

import { numero } from '../alunos/formato';

import { hoje } from './formulario';

export type Registro = { chave: string; data: string } & (
  | { tipo: 'propria'; avaliacao: Avaliacao }
  | { tipo: 'compartilhada'; item: ItemCompartilhado; tambemSua: boolean }
  | { tipo: 'foto'; item: ItemCompartilhado }
);

export const ORIGEM: Record<Registro['tipo'], string> = {
  propria: 'Registrada por você', compartilhada: 'Compartilhada pelo aluno', foto: 'Compartilhada pelo aluno',
};

/**
 * Junta as avaliações do personal (a API manda todas) com o que o aluno compartilhou até a página já
 * carregada, da data mais recente para a mais antiga. As páginas seguem a data do compartilhamento,
 * não a da avaliação: por isso tudo é reordenado a cada página. A foto compartilhada não traz data
 * própria e entra no dia em que foi compartilhada.
 */
export function juntarRegistros(proprias: Avaliacao[], itens: ItemCompartilhado[]): Registro[] {
  const suas = new Set(proprias.map(({ id }) => id));
  const registros = new Map<string, Registro>();
  for (const avaliacao of proprias) {
    registros.set(`propria/${avaliacao.id}`, { chave: `propria/${avaliacao.id}`, data: avaliacao.data, tipo: 'propria', avaliacao });
  }
  for (const item of itens) {
    const chave = `${item.tipo}/${item.id}`;
    registros.set(chave, item.tipo === 'foto'
      ? { chave, data: hoje(new Date(item.concedidoEm)), tipo: 'foto', item }
      : { chave, data: item.data ?? '', tipo: 'compartilhada', item, tambemSua: suas.has(item.id) });
  }
  // No mesmo dia, as suas primeiro; o resto pela chave, para a ordem não mudar entre renderizações.
  const peso = (registro: Registro) => (registro.tipo === 'propria' ? 0 : 1);
  return [...registros.values()].sort((a, b) => b.data.localeCompare(a.data) || peso(a) - peso(b) || a.chave.localeCompare(b.chave));
}

/** Rascunho não se compara; foto avulsa não é avaliação. */
export const comparavel = (registro: Registro): boolean =>
  registro.tipo === 'compartilhada' || (registro.tipo === 'propria' && Boolean(registro.avaliacao.publicadaEm));

/** Só o que ainda está na lista continua escolhido, no máximo dois. */
export function escolhidos(registros: Registro[], chaves: string[]): Registro[] {
  return chaves.flatMap((chave) => registros.filter((registro) => registro.chave === chave && comparavel(registro))).slice(0, 2);
}

export function alternarEscolha(chaves: string[], chave: string): string[] {
  if (chaves.includes(chave)) return chaves.filter((outra) => outra !== chave);
  return chaves.length < 2 ? [...chaves, chave] : chaves;
}

/** A mais antiga primeiro, qualquer que seja a ordem dos cliques (no empate, o inverso da lista). */
export const porAntiguidade = (a: Registro, b: Registro): [Registro, Registro] =>
  ((a.data.localeCompare(b.data) || b.chave.localeCompare(a.chave)) <= 0 ? [a, b] : [b, a]);

export function resumoDaAvaliacao({ pesoKg, gordura, circunferencias, fotos }: Avaliacao): string {
  const contar = (total: number, um: string, varios: string) => (total ? `${total} ${total === 1 ? um : varios}` : null);
  return [
    pesoKg === undefined ? null : `${numero(pesoKg)} kg`,
    gordura ? `${numero(gordura.percentual)} % de gordura` : null,
    contar(circunferencias?.length ?? 0, 'circunferência', 'circunferências'),
    contar(fotos?.length ?? 0, 'foto', 'fotos'),
  ].filter(Boolean).join(' · ') || 'Sem medidas resumidas.';
}
