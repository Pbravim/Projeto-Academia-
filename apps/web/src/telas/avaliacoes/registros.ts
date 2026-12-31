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
  return [...registros.values()].sort(ordemDaLista);
}

/** Da data mais recente para a mais antiga; no mesmo dia, as suas primeiro e depois pela chave. */
function ordemDaLista(a: Registro, b: Registro): number {
  const peso = (registro: Registro) => (registro.tipo === 'propria' ? 0 : 1);
  return b.data.localeCompare(a.data) || peso(a) - peso(b) || a.chave.localeCompare(b.chave);
}

const idDaAvaliacao = (registro: Registro) => (registro.tipo === 'propria' ? registro.avaliacao.id : registro.item.id);

/**
 * Por que este registro não pode ser marcado agora. A cópia compartilhada de uma avaliação sua é a
 * mesma avaliação (numa revisão fixada): comparar as duas mostraria correção como mudança no corpo.
 */
export function impedimento(registro: Registro, marcados: Registro[]): 'mesma' | 'limite' | null {
  if (marcados.some(({ chave }) => chave === registro.chave)) return null;
  if (marcados.some((outro) => idDaAvaliacao(outro) === idDaAvaliacao(registro))) return 'mesma';
  return marcados.length >= 2 ? 'limite' : null;
}

/** Rascunho não se compara; foto avulsa não é avaliação. */
export const comparavel = (registro: Registro): boolean =>
  registro.tipo === 'compartilhada' || (registro.tipo === 'propria' && Boolean(registro.avaliacao.publicadaEm));

/** Só o que ainda está na lista continua escolhido: no máximo dois, e nunca a mesma avaliação duas vezes. */
export function escolhidos(registros: Registro[], chaves: string[]): Registro[] {
  const marcados: Registro[] = [];
  for (const chave of chaves) {
    const registro = registros.find((item) => item.chave === chave);
    if (registro && comparavel(registro) && !impedimento(registro, marcados)) marcados.push(registro);
  }
  return marcados;
}

export function alternarEscolha(chaves: string[], chave: string): string[] {
  if (chaves.includes(chave)) return chaves.filter((outra) => outra !== chave);
  return chaves.length < 2 ? [...chaves, chave] : chaves;
}

/**
 * A mais antiga primeiro, qualquer que seja a ordem dos cliques. No mesmo dia não há hora para
 * decidir: vale o inverso da lista (a compartilhada antes da sua).
 */
export const porAntiguidade = (a: Registro, b: Registro): [Registro, Registro] => (ordemDaLista(a, b) > 0 ? [a, b] : [b, a]);

export function resumoDaAvaliacao({ pesoKg, gordura, circunferencias, fotos }: Avaliacao): string {
  const contar = (total: number, um: string, varios: string) => (total ? `${total} ${total === 1 ? um : varios}` : null);
  return [
    pesoKg === undefined ? null : `${numero(pesoKg)} kg`,
    gordura ? `${numero(gordura.percentual)} % de gordura` : null,
    contar(circunferencias?.length ?? 0, 'circunferência', 'circunferências'),
    contar(fotos?.length ?? 0, 'foto', 'fotos'),
  ].filter(Boolean).join(' · ') || 'Sem medidas resumidas.';
}
