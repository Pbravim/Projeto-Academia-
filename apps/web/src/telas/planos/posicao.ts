import type { PlanoPrescritoRecebido, PosicaoDoAlunoNoPlano, RelatoriosCicloDoVinculo } from '@academia/contracts';

import type { EstadoDaConsulta } from '../alunos/consulta';

import { lerSemanas, MAXIMO_SEMANA_SEM_FIM, type RascunhoDoPlano } from './rascunho';

/*
 * Onde o aluno continua depois de uma versão nova (issue #254). O app do personal tem a mesma regra
 * (`apps/mobile/src/ui/prescricoes/posicaoDoAlunoModel.ts`).
 */

export type SituacaoDoAluno =
  | { tipo: 'consultando' | 'falha' | 'nao-compartilha' | 'sem-relatorio' | 'nao-iniciado' | 'encerrado' }
  | {
    tipo: 'posicao';
    /** Índice do bloco no plano que o aluno está usando (o do relatório). */
    indice: number;
    nome: string;
    /** `null` = o relatório não permite saber (bloco que começou antes de o aluno começar, sem dizer quanto antes). */
    semana: number | null;
    atualizadoEm: string;
    blocos: { nome: string; objetivo: string; semanas: number | null }[];
  };

const DIA_MS = 86_400_000;
/**
 * Marcas que o app do aluno põe no fim do nome de uma linha "por bloco" (a cópia do relatório não tem
 * campo para isso). As mesmas de `apps/mobile/src/domain/plano/marcasDoRelatorio.ts`.
 */
export const MARCAS_DO_BLOCO = { anterior: ' ↩', anteriorSemPrevistos: ' ↩?', antesDaPosicao: ' ⤼', comecouAntes: ' ⇤' } as const;

export function lerNomeDoBloco(nome: string): { nome: string; marca: keyof typeof MARCAS_DO_BLOCO | null; semanasAntes?: number } {
  // A marca de bloco cortado diz quantas semanas dele ficaram antes de o aluno começar (`⇤4`).
  const cortado = / ⇤(\d{1,4})$/.exec(nome);
  if (cortado) return { nome: nome.slice(0, cortado.index), marca: 'comecouAntes', semanasAntes: Number(cortado[1]) };
  for (const [marca, sufixo] of Object.entries(MARCAS_DO_BLOCO) as [keyof typeof MARCAS_DO_BLOCO, string][]) {
    if (nome.endsWith(sufixo)) return { nome: nome.slice(0, -sufixo.length), marca };
  }
  return { nome, marca: null };
}

/** O nome como o app do aluno o manda: sem um fim que seria lido como marca. */
function semMarcas(nome: string): string {
  let limpo = nome;
  for (let lido = lerNomeDoBloco(limpo); lido.marca; lido = lerNomeDoBloco(limpo)) limpo = lido.nome.trim();
  return limpo;
}

/** Posição de HOJE pela cópia do relatório: conta as semanas da data em que o aluno começou, como o app dele. */
export function situacaoDoAluno(
  { dados, falha }: EstadoDaConsulta<RelatoriosCicloDoVinculo>, planoId: string, hoje: Date,
): SituacaoDoAluno {
  if (!dados) return { tipo: falha ? 'falha' : 'consultando' };
  if (!dados.compartilhando) return { tipo: 'nao-compartilha' };
  const relatorio = dados.relatorios.find((item) => item.planoId === planoId);
  if (!relatorio) return { tipo: 'sem-relatorio' };
  const [ano, mes, dia] = relatorio.inicio.split('-').map(Number);
  const dias = (Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()) - Date.UTC(ano, mes - 1, dia)) / DIA_MS;
  if (dias < 0) return { tipo: 'nao-iniciado' };
  const semanaNoPlano = Math.floor(dias / 7) + 1;
  // As linhas dos trechos antigos vêm depois das do plano atual e não entram na posição.
  const atuais = relatorio.blocos.map((b) => ({ ...b, ...lerNomeDoBloco(b.nome) }))
    .filter((b) => b.marca !== 'anterior' && b.marca !== 'anteriorSemPrevistos');
  // O último que contém a semana: bloco que ficou antes do começo do aluno vem espremido na primeira.
  const indice = atuais.reduce((achado, b, i) => (
    semanaNoPlano >= b.semanaInicial && (b.semanaFinal === null || semanaNoPlano <= b.semanaFinal) ? i : achado), -1);
  if (indice < 0) return { tipo: 'encerrado' };
  const bloco = atuais[indice];
  // Bloco que começou antes de o aluno começar aparece cortado; a marca diz quantas semanas dele ficaram antes,
  // contadas no aparelho do aluno (ele pode ter mudado a duração sem mudar a versão).
  const antes = (b: typeof bloco) => (b.marca === 'comecouAntes' ? b.semanasAntes ?? null : 0);
  const semanasAntes = antes(bloco);
  return {
    tipo: 'posicao', indice, nome: bloco.nome, atualizadoEm: relatorio.atualizadoEm,
    semana: semanasAntes === null ? null : semanaNoPlano - bloco.semanaInicial + 1 + semanasAntes,
    blocos: atuais.map((b) => {
      const fora = antes(b);
      return { nome: b.nome, objetivo: b.objetivo, semanas: b.semanaFinal === null || fora === null ? null : b.semanaFinal - b.semanaInicial + 1 + fora };
    }),
  };
}

/** A escolha como está na tela: o bloco pela chave do rascunho, a semana como digitada. */
export interface EscolhaDaPosicao { chave: string; semana: string }

/**
 * A posição atual do aluno levada para o rascunho, quando ainda faz sentido: o relatório fala dos
 * mesmos blocos da versão publicada, o bloco continua no rascunho e a semana cabe nele.
 */
export function posicaoSugerida(situacao: SituacaoDoAluno, publicado: PlanoPrescritoRecebido, rascunho: RascunhoDoPlano): EscolhaDaPosicao | null {
  if (situacao.tipo !== 'posicao' || situacao.semana === null) return null;
  const mesmosBlocos = situacao.blocos.length === publicado.blocos.length && publicado.blocos.every((bloco, indice) => {
    const doAluno = situacao.blocos[indice];
    // Dos blocos que o aluno já deixou para trás, a duração pode não caber no relatório dele.
    return doAluno.nome === semMarcas(bloco.nome) && doAluno.objetivo === bloco.objetivo && (indice < situacao.indice || doAluno.semanas === bloco.semanas);
  });
  const bloco = mesmosBlocos ? rascunho.blocos.find((item) => item.origem === situacao.indice) : undefined;
  if (!bloco) return null;
  const escolha = { chave: bloco.chave, semana: String(situacao.semana) };
  return posicaoEscolhida(escolha, rascunho) ? escolha : null;
}

/** O que vai para a API; `null` enquanto a escolha não aponta uma semana que exista num bloco do rascunho. */
export function posicaoEscolhida(escolha: EscolhaDaPosicao | null, { blocos }: RascunhoDoPlano): PosicaoDoAlunoNoPlano | null {
  const bloco = blocos.findIndex((item) => item.chave === escolha?.chave);
  if (!escolha || bloco < 0) return null;
  const semanas = lerSemanas(blocos[bloco].semanas);
  const semana = Number(escolha.semana.trim());
  if (semanas === undefined || !/^\d+$/.test(escolha.semana.trim()) || semana < 1 || semana > (semanas ?? MAXIMO_SEMANA_SEM_FIM)) return null;
  return { bloco, semana };
}
