import type { SyncChanges } from '@academia/contracts';

/** As tabelas que o app envia (`userSettings` nunca sobe daqui). */
export type TabelaDoSync = Exclude<keyof SyncChanges, 'userSettings'>;

export interface LinhaDoSync {
  id?: string;
  exercicioId?: string;
  alternativaId?: string;
  updatedAt: string | null;
  deletedAt: string | null;
}

const DATAS = ['updatedAt', 'deletedAt', 'createdAt'];

/** Campos que o servidor não copia do que recebe; diferença neles não quer dizer que a linha seja outra. */
const FORA_DA_COMPARACAO: Partial<Record<TabelaDoSync, string[]>> = {
  // O arquivamento tem confirmação própria (versão e origem), em `SQLiteTreinoRepository`.
  treinos: ['arquivado', 'arquivamentoVersao', 'arquivamentoOrigem', 'arquivamentoNumero'],
  // A ligação com a ficha só é guardada se ela é da conta; o início é definido uma vez.
  sessaoTreinos: ['treinoId', 'dataHoraInicio'],
};

const TABELAS: readonly TabelaDoSync[] = [
  'exercises', 'treinos', 'treinoExercicios', 'sessaoTreinos', 'sessaoExercicios', 'seriesRegistradas', 'serieSegmentos',
  'registrosPeso', 'exerciseAlternatives', 'planos', 'planoBlocos', 'medidasCorporais',
];

const chave = (l: LinhaDoSync) => l.id ?? `${l.exercicioId}|${l.alternativaId}`;
const relogio = (l: LinhaDoSync) => ((l.updatedAt ?? '') >= (l.deletedAt ?? '') ? l.updatedAt ?? '' : l.deletedAt ?? '');

/** Texto igual para valores iguais: a ordem das chaves muda no banco do servidor, e nulo equivale a ausente. */
function canonico(valor: unknown): string {
  return JSON.stringify(valor, (_chave, v: unknown) => {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return v;
    return Object.fromEntries(Object.entries(v).filter(([, x]) => x != null).sort(([a], [b]) => (a < b ? -1 : 1)));
  });
}

function mesmoConteudo(tabela: TabelaDoSync, enviada: LinhaDoSync, recebida: LinhaDoSync): boolean {
  if ((enviada.deletedAt == null) !== (recebida.deletedAt == null)) return false;
  const fora = [...DATAS, ...(FORA_DA_COMPARACAO[tabela] ?? [])];
  const daRecebida = recebida as unknown as Record<string, unknown>;
  return Object.entries(enviada).every(([campo, valor]) =>
    // Ausente na resposta: servidor anterior ao campo.
    fora.includes(campo) || valor === undefined || daRecebida[campo] === undefined
      || canonico(valor) === canonico(daRecebida[campo]));
}

/**
 * Aparelho com o relógio adiantado (#297): o servidor troca a data futura pela hora dele, e a resposta volta
 * mais antiga que a linha daqui. Sem isto ela seria ignorada, e a linha subiria a cada sync com a hora atual,
 * vencendo edições de outros aparelhos.
 *
 * A resposta é a confirmação da própria linha quando traz o mesmo conteúdo que foi enviado. Ela passa a levar as datas do
 * envio, e a regra de cada tabela (a mais nova vence) a aceita. A data do servidor chega no sync seguinte, que
 * sempre repete os últimos segundos. Conteúdo diferente segue a regra normal: pode ser um envio recusado.
 * Linha editada aqui durante o envio também, mesmo que o relógio tenha sido acertado nesse meio-tempo.
 */
export async function confirmarEnviadas(
  recebido: SyncChanges, enviado: SyncChanges, pendentes: (tabela: TabelaDoSync) => Promise<LinhaDoSync[]>,
): Promise<SyncChanges> {
  const resultado: SyncChanges = { ...recebido };
  for (const tabela of TABELAS) {
    const recebidas: LinhaDoSync[] = recebido[tabela] ?? [];
    const enviadas = new Map((enviado[tabela] as LinhaDoSync[] | undefined ?? []).map((l) => [chave(l), l]));
    const reduzidas = new Map<string, LinhaDoSync>();
    for (const r of recebidas) {
      const e = enviadas.get(chave(r));
      if (e && relogio(r) < relogio(e) && mesmoConteudo(tabela, e, r)) reduzidas.set(chave(r), e);
    }
    if (reduzidas.size === 0) continue;

    const agora = new Map((await pendentes(tabela)).map((l) => [chave(l), l]));
    const confirmadas = recebidas.map((r) => {
      const e = reduzidas.get(chave(r));
      const local = agora.get(chave(r));
      if (!e || local?.updatedAt !== e.updatedAt || local.deletedAt !== e.deletedAt) return r;
      return { ...r, updatedAt: e.updatedAt, deletedAt: e.deletedAt };
    });
    Object.assign(resultado, { [tabela]: confirmadas });
  }
  return resultado;
}
