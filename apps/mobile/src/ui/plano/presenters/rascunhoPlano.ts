import { DIAS_SEMANA, type DiaSemana } from '../../../domain/plano/entities/DiaSemana';
import { type EstruturaPlano, type ModeloDePlanoId, MODELOS_DE_PLANO, SEMANAS_MAX_BLOCO } from '../../../domain/plano/entities/EstruturaPlano';
import type { ObjetivoBloco, Plano, PosicaoNoPlano, RegraProgressao } from '../../../domain/plano/entities/Plano';
import type { PlanoSemanal } from '../../../domain/plano/repositories/PlanoSemanalRepository';

/** Um bloco enquanto está sendo editado; `chave` é estável na tela mesmo sem id. */
export interface BlocoRascunho {
  chave: string;
  id: string | null;
  nome: string;
  objetivo: ObjetivoBloco;
  semanas: number | null;
  regra: RegraProgressao;
  semana: PlanoSemanal;
  /** Dias da semana modelo mexidos nesta edição (só eles são gravados). */
  diasAlterados: DiaSemana[];
}

export interface RascunhoPlano {
  nome: string;
  dataInicio: string | null;
  blocos: BlocoRascunho[];
  proximaChave: number;
}

export function semanaVazia(): PlanoSemanal {
  return Object.fromEntries(DIAS_SEMANA.map((d) => [d, null])) as PlanoSemanal;
}

export function criarRascunho(plano: Plano, semanas: Record<string, PlanoSemanal>): RascunhoPlano {
  return {
    nome: plano.nome,
    dataInicio: plano.dataInicio,
    blocos: plano.blocos.map((b) => ({
      chave: b.id, id: b.id, nome: b.nome, objetivo: b.objetivo, semanas: b.semanas, regra: b.regra,
      semana: semanas[b.id] ?? semanaVazia(), diasAlterados: [],
    })),
    proximaChave: 1,
  };
}

const REGRA_DO_OBJETIVO: Record<ObjetivoBloco, RegraProgressao> = {
  hipertrofia: 'dupla', forca: 'linear', resistencia: 'dupla', deload: 'deload', livre: 'livre',
};

function novoBloco(r: RascunhoPlano, dados: Pick<BlocoRascunho, 'nome' | 'objetivo' | 'semanas' | 'regra'>, semana = semanaVazia()): [BlocoRascunho, number] {
  const diasAlterados = DIAS_SEMANA.filter((d) => semana[d] != null);
  return [{ chave: `novo-${r.proximaChave}`, id: null, ...dados, semana: { ...semana }, diasAlterados }, r.proximaChave + 1];
}

/** Só o último bloco pode não ter fim: os anteriores ganham uma duração padrão. */
function fecharBlocosDoMeio(blocos: BlocoRascunho[]): BlocoRascunho[] {
  return blocos.map((b, i) => (i < blocos.length - 1 && b.semanas == null ? { ...b, semanas: 4 } : b));
}

/** Bloco novo no fim, já com a semana modelo copiada do último (ponto de partida mais comum). */
export function adicionarBloco(r: RascunhoPlano, nome: string): RascunhoPlano {
  const ultimo = r.blocos[r.blocos.length - 1];
  const [bloco, proximaChave] = novoBloco(r, { nome, objetivo: 'hipertrofia', semanas: 4, regra: 'dupla' }, ultimo?.semana);
  return { ...r, blocos: fecharBlocosDoMeio([...r.blocos, bloco]), proximaChave };
}

export function removerBloco(r: RascunhoPlano, chave: string): RascunhoPlano {
  if (r.blocos.length <= 1) return r;
  return { ...r, blocos: r.blocos.filter((b) => b.chave !== chave) };
}

export function moverBloco(r: RascunhoPlano, chave: string, direcao: -1 | 1): RascunhoPlano {
  const i = r.blocos.findIndex((b) => b.chave === chave);
  const j = i + direcao;
  if (i < 0 || j < 0 || j >= r.blocos.length) return r;
  const blocos = [...r.blocos];
  [blocos[i], blocos[j]] = [blocos[j], blocos[i]];
  return { ...r, blocos: fecharBlocosDoMeio(blocos) };
}

export function alterarBloco(
  r: RascunhoPlano, chave: string, mudanca: Partial<Pick<BlocoRascunho, 'nome' | 'objetivo' | 'regra'>>,
): RascunhoPlano {
  return {
    ...r,
    blocos: r.blocos.map((b) => {
      if (b.chave !== chave) return b;
      // Trocar o objetivo sugere a regra que costuma acompanhá-lo; a regra pode ser mudada depois.
      const regra = mudanca.regra ?? (mudanca.objetivo ? REGRA_DO_OBJETIVO[mudanca.objetivo] : b.regra);
      return { ...b, ...mudanca, regra };
    }),
  };
}

/** Soma (ou tira) semanas, entre 1 e o máximo; `null` deixa o último bloco sem fim. */
export function alterarSemanas(r: RascunhoPlano, chave: string, semanas: number | null): RascunhoPlano {
  const i = r.blocos.findIndex((b) => b.chave === chave);
  if (i < 0) return r;
  if (semanas == null && i < r.blocos.length - 1) return r;
  const valor = semanas == null ? null : Math.min(SEMANAS_MAX_BLOCO, Math.max(1, Math.round(semanas)));
  return { ...r, blocos: r.blocos.map((b, k) => (k === i ? { ...b, semanas: valor } : b)) };
}

export function definirDia(r: RascunhoPlano, chave: string, dia: DiaSemana, treinoId: string | null): RascunhoPlano {
  return {
    ...r,
    blocos: r.blocos.map((b) => (b.chave !== chave ? b : {
      ...b,
      semana: { ...b.semana, [dia]: treinoId },
      diasAlterados: b.diasAlterados.includes(dia) ? b.diasAlterados : [...b.diasAlterados, dia],
    })),
  };
}

/**
 * Troca os blocos por um modelo pronto. A semana em uso hoje (a do primeiro
 * bloco do rascunho) é levada para todos os blocos do modelo, para ninguém
 * recomeçar a semana do zero.
 */
export function aplicarModelo(r: RascunhoPlano, modelo: ModeloDePlanoId, nomeDoBloco: (chave: string) => string): RascunhoPlano {
  const semanaBase = r.blocos[0]?.semana ?? semanaVazia();
  let rascunho: RascunhoPlano = { ...r, blocos: [] };
  for (const m of MODELOS_DE_PLANO[modelo]) {
    const [bloco, proximaChave] = novoBloco(
      rascunho, { nome: nomeDoBloco(m.nomeChave), objetivo: m.objetivo, semanas: m.semanas, regra: m.regra }, semanaBase,
    );
    rascunho = { ...rascunho, blocos: [...rascunho.blocos, bloco], proximaChave };
  }
  return rascunho;
}

export function paraEstrutura(r: RascunhoPlano): EstruturaPlano {
  return {
    nome: r.nome,
    dataInicio: r.dataInicio,
    blocos: r.blocos.map((b) => ({ id: b.id, nome: b.nome, objetivo: b.objetivo, semanas: b.semanas, regra: b.regra })),
  };
}

/** Os dias a gravar depois de salvar a estrutura, já com o id definitivo de cada bloco (mesma ordem). */
export function diasParaGravar(r: RascunhoPlano, salvo: Plano): { blocoId: string; dia: DiaSemana; treinoId: string | null }[] {
  const blocos = [...salvo.blocos].sort((a, b) => a.ordem - b.ordem);
  return r.blocos.flatMap((b, i) => {
    const blocoId = blocos[i]?.id;
    return blocoId ? b.diasAlterados.map((dia) => ({ blocoId, dia, treinoId: b.semana[dia] })) : [];
  });
}

export type ResumoDoCiclo =
  | { tipo: 'continuo' }
  | { tipo: 'nao-iniciado'; bloco: string; dataInicio: string }
  | { tipo: 'encerrado'; bloco: string }
  | { tipo: 'em-andamento'; bloco: string; semanaNoBloco: number; semanasDoBloco: number | null; semanaNoPlano: number; totalSemanas: number | null };

/** O que dizer sobre o ciclo no cartão do Plano da Semana. */
export function resumoDoCiclo(plano: Plano | null, posicao: PosicaoNoPlano | null): ResumoDoCiclo {
  if (!plano || !posicao) return { tipo: 'continuo' };
  if (plano.blocos.length === 1 && plano.blocos[0].semanas == null) return { tipo: 'continuo' };
  if (posicao.naoIniciado && plano.dataInicio) return { tipo: 'nao-iniciado', bloco: posicao.bloco.nome, dataInicio: plano.dataInicio };
  if (posicao.encerrado) return { tipo: 'encerrado', bloco: posicao.bloco.nome };
  return {
    tipo: 'em-andamento', bloco: posicao.bloco.nome, semanaNoBloco: posicao.semanaNoBloco,
    semanasDoBloco: posicao.bloco.semanas, semanaNoPlano: posicao.semanaNoPlano, totalSemanas: posicao.totalSemanas,
  };
}
