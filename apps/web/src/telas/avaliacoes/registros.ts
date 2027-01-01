import type { Avaliacao, FotoAvaliacao, ItemCompartilhado } from '@academia/contracts';

import { numero } from '../alunos/formato';

import { hoje } from './formulario';

export type Registro = { chave: string; data: string } & (
  | { tipo: 'propria'; avaliacao: Avaliacao }
  | { tipo: 'compartilhada'; item: ItemCompartilhado; tambemSua: boolean; fotos: ItemCompartilhado[] }
  /** Fotos de uma avaliação que não está na lista como compartilhada: só pose e data. */
  | { tipo: 'fotos'; itens: ItemCompartilhado[]; avaliacaoId?: string; tambemSua: boolean }
  /** Foto sem data nem pose: API anterior. */
  | { tipo: 'foto'; item: ItemCompartilhado }
);

export const ORIGEM: Record<Registro['tipo'], string> = {
  propria: 'Registrada por você', compartilhada: 'Compartilhada pelo aluno', fotos: 'Compartilhada pelo aluno', foto: 'Compartilhada pelo aluno',
};

/**
 * Junta as avaliações do personal (a API manda todas) com o que o aluno compartilhou até a página já
 * carregada, da data mais recente para a mais antiga. As páginas seguem a data do compartilhamento,
 * não a da avaliação: por isso tudo é reordenado a cada página. A foto fica junto da avaliação dela,
 * quando esta também foi compartilhada; senão, junto das outras fotos da mesma data.
 */
export function juntarRegistros(proprias: Avaliacao[], itens: ItemCompartilhado[]): Registro[] {
  const suas = new Set(proprias.map(({ id }) => id));
  const registros = new Map<string, Registro>();
  for (const avaliacao of proprias) {
    registros.set(`propria/${avaliacao.id}`, { chave: `propria/${avaliacao.id}`, data: avaliacao.data, tipo: 'propria', avaliacao });
  }
  for (const item of itens) {
    if (item.tipo === 'foto') continue;
    const chave = `avaliacao/${item.id}`;
    registros.set(chave, { chave, data: item.data ?? '', tipo: 'compartilhada', item, tambemSua: suas.has(item.id), fotos: [] });
  }
  const donaDaFoto = new Map(proprias.flatMap(({ id, fotos }) => (fotos ?? []).map((foto) => [foto.id, id] as const)));
  const fotos = new Map(itens.filter(({ tipo }) => tipo === 'foto').map((item) => [item.id, item]));
  for (const item of fotos.values()) juntarFoto(registros, item, item.avaliacaoId ?? donaDaFoto.get(item.id), suas);
  return [...registros.values()].sort(ordemDaLista);
}

function juntarFoto(registros: Map<string, Registro>, item: ItemCompartilhado, avaliacaoId: string | undefined, suas: Set<string>): void {
  if (!item.data) {
    registros.set(`foto/${item.id}`, { chave: `foto/${item.id}`, data: hoje(new Date(item.concedidoEm)), tipo: 'foto', item });
    return;
  }
  const avaliacao = registros.get(`avaliacao/${avaliacaoId}`);
  if (avaliacao?.tipo === 'compartilhada') {
    avaliacao.fotos.push(item);
    return;
  }
  const chave = `fotos/${avaliacaoId ?? item.data}`;
  const grupo = registros.get(chave);
  if (grupo?.tipo === 'fotos') grupo.itens.push(item);
  else registros.set(chave, { chave, data: item.data, tipo: 'fotos', itens: [item], avaliacaoId, tambemSua: avaliacaoId !== undefined && suas.has(avaliacaoId) });
}

/** As fotos concedidas que acompanham este registro. */
export function fotosConcedidas(registro: Registro): ItemCompartilhado[] {
  if (registro.tipo === 'compartilhada') return registro.fotos;
  return registro.tipo === 'fotos' ? registro.itens : [];
}

/** O item da lista no formato que a comparação pareia. */
export const fotosParaComparar = (registro: Registro): FotoAvaliacao[] => fotosConcedidas(registro).map(({ id, formato, tamanho, pose }) =>
  ({ id, tipo: formato ?? 'image/jpeg', tamanho: tamanho ?? 0, ...(pose ? { pose } : {}) }));

/** Da data mais recente para a mais antiga; no mesmo dia, as suas primeiro e depois pela chave. */
function ordemDaLista(a: Registro, b: Registro): number {
  const peso = (registro: Registro) => (registro.tipo === 'propria' ? 0 : 1);
  return b.data.localeCompare(a.data) || peso(a) - peso(b) || a.chave.localeCompare(b.chave);
}

function idDaAvaliacao(registro: Registro): string {
  if (registro.tipo === 'propria') return registro.avaliacao.id;
  return registro.tipo === 'fotos' ? registro.avaliacaoId ?? registro.chave : registro.item.id;
}

/**
 * Por que este registro não pode ser marcado agora. A cópia compartilhada de uma avaliação sua é a
 * mesma avaliação (numa revisão fixada): comparar as duas mostraria correção como mudança no corpo.
 */
export function impedimento(registro: Registro, marcados: Registro[]): 'mesma' | 'limite' | null {
  if (marcados.some(({ chave }) => chave === registro.chave)) return null;
  if (marcados.some((outro) => idDaAvaliacao(outro) === idDaAvaliacao(registro))) return 'mesma';
  return marcados.length >= 2 ? 'limite' : null;
}

/** Rascunho não se compara; de fotos sem a avaliação, só as que têm pose. */
export function comparavel(registro: Registro): boolean {
  if (registro.tipo === 'propria') return Boolean(registro.avaliacao.publicadaEm);
  return registro.tipo === 'compartilhada' || (registro.tipo === 'fotos' && registro.itens.some(({ pose }) => pose));
}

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
