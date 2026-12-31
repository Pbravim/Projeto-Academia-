import type { PlanoPrescritoRecebido, PosicaoDoAlunoNoPlano, RelatoriosCicloDoVinculo } from '@academia/contracts';

import { SUFIXO_DE_BLOCO_ANTERIOR } from '../../application/plano/copiaDoRelatorioDoCiclo';

import type { PlanoEmRascunho } from './planoPrescritoModel';

/*
 * Onde o aluno continua depois de uma versão nova (issue #254). É a mesma regra do painel web
 * (`apps/web/src/telas/planos`), portada: um app não importa do outro.
 */

export interface MudancaNoBloco { indice: number; nome: string; tipo: 'removido' | 'movido' | 'duracao' }

/** `null` = sem fim; `undefined` = não é uma duração. */
function lerSemanas(texto: string): number | null | undefined {
  const valor = texto.trim();
  if (!valor) return null;
  return /^\d+$/.test(valor) && Number(valor) >= 1 && Number(valor) <= 52 ? Number(valor) : undefined;
}

/** Blocos publicados que a versão nova remove, muda de lugar, encurta ou alonga. */
export function mudancasNosBlocos(publicado: PlanoPrescritoRecebido, { blocos }: PlanoEmRascunho): MudancaNoBloco[] {
  return publicado.blocos.flatMap(({ nome, semanas }, indice): MudancaNoBloco[] => {
    const posicao = blocos.findIndex((bloco) => bloco.origem === indice);
    if (posicao < 0) return [{ indice, nome, tipo: 'removido' }];
    return [
      ...(posicao === indice ? [] : [{ indice, nome, tipo: 'movido' as const }]),
      ...(lerSemanas(blocos[posicao].semanas) === semanas ? [] : [{ indice, nome, tipo: 'duracao' as const }]),
    ];
  });
}

export type SituacaoDoAluno =
  | { tipo: 'consultando' | 'falha' | 'nao-compartilha' | 'sem-relatorio' | 'nao-iniciado' | 'encerrado' }
  | {
    tipo: 'posicao';
    /** Índice do bloco no plano que o aluno está usando (o do relatório). */
    indice: number;
    nome: string;
    semana: number;
    atualizadoEm: string;
    blocos: { nome: string; objetivo: string; semanas: number | null }[];
  };

const DIA_MS = 86_400_000;

/** Posição de HOJE pela cópia do relatório: conta as semanas da data em que o aluno começou, como o app dele. */
export function situacaoDoAluno(dados: RelatoriosCicloDoVinculo, planoId: string, hoje: Date): SituacaoDoAluno {
  if (!dados.compartilhando) return { tipo: 'nao-compartilha' };
  const relatorio = dados.relatorios.find((item) => item.planoId === planoId);
  if (!relatorio) return { tipo: 'sem-relatorio' };
  const [ano, mes, dia] = relatorio.inicio.split('-').map(Number);
  const dias = (Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()) - Date.UTC(ano, mes - 1, dia)) / DIA_MS;
  if (dias < 0) return { tipo: 'nao-iniciado' };
  const semanaNoPlano = Math.floor(dias / 7) + 1;
  const atuais = relatorio.blocos.filter((b) => !b.nome.endsWith(SUFIXO_DE_BLOCO_ANTERIOR));
  // O último que contém a semana: bloco que ficou antes do começo do aluno vem espremido na primeira.
  const indice = atuais.reduce((achado, b, i) => (
    semanaNoPlano >= b.semanaInicial && (b.semanaFinal === null || semanaNoPlano <= b.semanaFinal) ? i : achado), -1);
  if (indice < 0) return { tipo: 'encerrado' };
  return {
    tipo: 'posicao', indice, nome: atuais[indice].nome, semana: semanaNoPlano - atuais[indice].semanaInicial + 1,
    atualizadoEm: relatorio.atualizadoEm,
    blocos: atuais.map((b) => ({ nome: b.nome, objetivo: b.objetivo, semanas: b.semanaFinal === null ? null : b.semanaFinal - b.semanaInicial + 1 })),
  };
}

/** A escolha como está na tela: o bloco pela chave do rascunho, a semana como digitada. */
export interface EscolhaDaPosicao { chave: string; semana: string }

/**
 * A posição atual do aluno levada para o rascunho, quando ainda faz sentido: o relatório fala dos
 * mesmos blocos da versão publicada, o bloco continua no rascunho e a semana cabe nele.
 */
export function posicaoSugerida(situacao: SituacaoDoAluno, publicado: PlanoPrescritoRecebido, rascunho: PlanoEmRascunho): EscolhaDaPosicao | null {
  if (situacao.tipo !== 'posicao') return null;
  const mesmosBlocos = situacao.blocos.length === publicado.blocos.length && publicado.blocos.every((bloco, indice) => {
    const doAluno = situacao.blocos[indice];
    // Dos blocos que o aluno já deixou para trás, a duração pode não caber no relatório dele.
    return doAluno.nome === bloco.nome && doAluno.objetivo === bloco.objetivo && (indice < situacao.indice || doAluno.semanas === bloco.semanas);
  });
  const bloco = mesmosBlocos ? rascunho.blocos.find((item) => item.origem === situacao.indice) : undefined;
  if (!bloco) return null;
  const escolha = { chave: bloco.chave, semana: String(situacao.semana) };
  return posicaoEscolhida(escolha, rascunho) ? escolha : null;
}

/** O que vai para a API; `null` enquanto a escolha não aponta uma semana que exista num bloco do rascunho. */
export function posicaoEscolhida(escolha: EscolhaDaPosicao | null, { blocos }: PlanoEmRascunho): PosicaoDoAlunoNoPlano | null {
  const bloco = blocos.findIndex((item) => item.chave === escolha?.chave);
  if (!escolha || bloco < 0) return null;
  const semanas = lerSemanas(blocos[bloco].semanas);
  const semana = Number(escolha.semana.trim());
  if (semanas === undefined || !/^\d+$/.test(escolha.semana.trim()) || semana < 1 || semana > (semanas ?? 520)) return null;
  return { bloco, semana };
}
