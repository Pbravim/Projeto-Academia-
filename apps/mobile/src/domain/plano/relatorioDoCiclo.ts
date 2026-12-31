import type { ExercicioEvolucao } from '../dashboard/repositories/DashboardRepository';
import type { FotoDeProgresso, Pose } from '../fotos/fotosDeProgresso';
import { POSES } from '../fotos/fotosDeProgresso';
import { dobrasDoProtocoloDeTres, gorduraCorporal, type PerfilCorporal } from '../medidas/gorduraCorporal';
import { type ChaveDeMedida, CHAVES_DE_MEDIDA, type ValoresDeMedida } from '../medidas/medidas';

import type { DiaSemana } from './entities/DiaSemana';
import type { BlocoPlano, ObjetivoBloco, Plano } from './entities/Plano';
import type { PlanoSemanal } from './repositories/PlanoSemanalRepository';

/** Quantos dias antes ou depois do início (ou do fim) uma medição ainda vale como avaliação do ciclo. */
export const TOLERANCIA_DA_AVALIACAO_DIAS = 14;

export interface EntradaDoRelatorio {
  plano: Plano;
  /** Semana modelo de cada bloco, por id. */
  semanas: Record<string, PlanoSemanal | undefined>;
  /** Sessões finalizadas, com ou sem carga registrada: são elas que dizem em que dias houve treino. */
  sessoes: readonly { dataHoraInicio: string }[];
  /** Séries válidas com carga, por exercício: volume e cargas. */
  exercicios: readonly ExercicioEvolucao[];
  pesos: readonly { dataRegistro: string; pesoKg: number }[];
  medidas: readonly { dataRegistro: string; valores: ValoresDeMedida }[];
  perfil: PerfilCorporal | null;
  fotos: readonly FotoDeProgresso[];
  hoje: Date;
}

export type EstadoDoCiclo = 'nao-iniciado' | 'em-andamento' | 'encerrado';

export interface Aderencia {
  /** Dias com treino feito. */
  feitos: number;
  /** Dias com treino previsto na semana modelo, até hoje. */
  previstos: number;
  /**
   * Dias previstos cumpridos: em cada semana, os dias treinados até o limite do previsto.
   * Treinar a mais numa semana não compensa a falta em outra.
   */
  cumpridos: number;
  /** `cumpridos` sobre `previstos`, de 0 a 100; `null` quando nada estava previsto. */
  percentual: number | null;
}

export interface SemanaDoRelatorio extends Aderencia {
  /** 1 = primeira semana do plano. */
  numero: number;
  blocoId: string;
  /** A semana ainda não terminou. */
  parcial: boolean;
}

export interface BlocoDoRelatorio extends Aderencia {
  id: string;
  nome: string;
  objetivo: ObjetivoBloco;
  semanaInicial: number;
  /** `null` = bloco sem fim. */
  semanaFinal: number | null;
  /** Séries válidas feitas no bloco. */
  series: number;
  /** O bloco ainda não começou. */
  futuro: boolean;
}

export interface CargaDoRelatorio {
  exercicioId: string;
  nome: string;
  /** Maior carga da primeira sessão do exercício no ciclo. */
  primeiraKg: number;
  /** Maior carga do ciclo. */
  melhorKg: number;
  sessoes: number;
}

export type ChaveDeEvolucao = 'peso' | 'gordura' | ChaveDeMedida;

export interface EvolucaoDeMedida {
  chave: ChaveDeEvolucao;
  inicial: { valor: number; data: string } | null;
  final: { valor: number; data: string } | null;
}

export interface FotosDoRelatorio {
  pose: Pose;
  inicial: FotoDeProgresso;
  final: FotoDeProgresso;
}

export interface RelatorioDoCiclo {
  nome: string;
  estado: EstadoDoCiclo;
  /** Primeiro dia do ciclo, `AAAA-MM-DD`. */
  inicio: string;
  /** Último dia previsto; `null` quando algum bloco não tem fim. */
  fim: string | null;
  /** Último dia que entrou nas contas: hoje, ou o fim se o ciclo já acabou. */
  ate: string;
  semanasDecorridas: number;
  totalSemanas: number | null;
  aderencia: Aderencia;
  semanas: SemanaDoRelatorio[];
  blocos: BlocoDoRelatorio[];
  /** Séries válidas do ciclo; não é a soma dos grupos, porque um exercício pode contar para mais de um. */
  totalSeries: number;
  volume: { grupo: string; series: number }[];
  cargas: CargaDoRelatorio[];
  medidas: EvolucaoDeMedida[];
  fotos: FotosDoRelatorio[];
}

const DIA_MS = 86_400_000;
/** `Date.getDay()` → dia da semana do plano. */
const DIA_DO_CALENDARIO: DiaSemana[] = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];

/** Número do dia no calendário (dias desde a época), sem horário: imune a fuso e horário de verão. */
function numeroDoDia(ano: number, mes: number, dia: number): number {
  return Math.round(Date.UTC(ano, mes, dia) / DIA_MS);
}

function numeroDoTexto(data: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data);
  return m ? numeroDoDia(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

/** Dia local de um instante gravado em ISO; `null` se o texto não é uma data. */
function numeroDoInstante(iso: string): number | null {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : numeroDoDia(d.getFullYear(), d.getMonth(), d.getDate());
}

function textoDoNumero(numero: number): string {
  return new Date(numero * DIA_MS).toISOString().slice(0, 10);
}

function diaDaSemana(numero: number): DiaSemana {
  return DIA_DO_CALENDARIO[new Date(numero * DIA_MS).getUTCDay()];
}

function aderencia(feitos: number, previstos: number, cumpridos: number): Aderencia {
  return { feitos, previstos, cumpridos, percentual: previstos > 0 ? Math.round((cumpridos / previstos) * 100) : null };
}

interface Ponto<T> {
  dia: number;
  valor: T;
  /** Desempata medições do mesmo dia (instante em ms); ausente = sem hora. */
  ordem?: number;
}

/**
 * Avaliação inicial e final de uma série de medições: a mais próxima do início e a mais próxima
 * do fim, cada uma dentro da tolerância, com a final posterior à inicial. Se a mais próxima do
 * início não deixa nenhuma final depois dela, vale a próxima candidata que deixa: perder o par
 * inteiro por causa de uma medição mais perto seria pior do que usar a segunda mais perto.
 */
function inicialEFinal<T>(pontos: readonly Ponto<T>[], inicio: number, fim: number) {
  const perto = (alvo: number) => pontos.filter((p) => Math.abs(p.dia - alvo) <= TOLERANCIA_DA_AVALIACAO_DIAS);
  const ordem = (p: Ponto<T>) => p.ordem ?? 0;
  // No empate de distância vale a medição de dentro do ciclo; no mesmo dia, a primeira no início e a última no fim.
  const iniciais = perto(inicio).filter((p) => p.dia <= fim)
    .sort((a, b) => Math.abs(a.dia - inicio) - Math.abs(b.dia - inicio) || b.dia - a.dia || ordem(a) - ordem(b));
  const finais = perto(fim)
    .sort((a, b) => Math.abs(a.dia - fim) - Math.abs(b.dia - fim) || a.dia - b.dia || ordem(b) - ordem(a));
  for (const inicial of iniciais) {
    const final = finais.find((p) => p.dia > inicial.dia);
    if (final) return { inicial, final };
  }
  if (iniciais.length > 0) return { inicial: iniciais[0], final: null };
  return { inicial: null, final: finais.find((p) => p.dia > inicio) ?? null };
}

/**
 * Relatório do ciclo (o plano inteiro): aderência por semana e por bloco, volume, cargas e a
 * evolução das medidas e fotos entre o início e o fim. Enquanto o plano corre, é parcial até hoje.
 * Devolve `null` para plano sem data de início ou sem blocos.
 */
export function relatorioDoCiclo(entrada: EntradaDoRelatorio): RelatorioDoCiclo | null {
  const { plano, hoje } = entrada;
  const inicio = plano.dataInicio ? numeroDoTexto(plano.dataInicio) : null;
  const blocos = [...plano.blocos].sort((a, b) => a.ordem - b.ordem);
  if (inicio == null || blocos.length === 0) return null;

  const hojeNumero = numeroDoDia(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  let totalSemanas: number | null = 0;
  for (const bloco of blocos) totalSemanas = totalSemanas == null || bloco.semanas == null ? null : totalSemanas + bloco.semanas;
  const fim = totalSemanas == null ? null : inicio + totalSemanas * 7 - 1;
  const estado: EstadoDoCiclo = hojeNumero < inicio ? 'nao-iniciado' : fim != null && hojeNumero > fim ? 'encerrado' : 'em-andamento';
  const ate = estado === 'encerrado' && fim != null ? fim : Math.max(hojeNumero, inicio);
  const iniciado = estado !== 'nao-iniciado';
  const semanasDecorridas = iniciado ? Math.floor((ate - inicio) / 7) + 1 : 0;

  // Faixa de semanas de cada bloco; depois de um bloco sem fim, os seguintes nunca chegam.
  const faixas: { bloco: BlocoPlano; de: number; ate: number | null }[] = [];
  let proxima: number | null = 1;
  for (const bloco of blocos) {
    if (proxima == null) break;
    const ultima: number | null = bloco.semanas == null ? null : proxima + bloco.semanas - 1;
    faixas.push({ bloco, de: proxima, ate: ultima });
    proxima = ultima == null ? null : ultima + 1;
  }
  const blocoDaSemana = (numero: number) => faixas.find((f) => numero >= f.de && (f.ate == null || numero <= f.ate))?.bloco ?? null;

  const noCiclo = (dia: number | null): dia is number => iniciado && dia != null && dia >= inicio && dia <= ate;
  const diasTreinados = new Set<number>();
  for (const sessao of entrada.sessoes) {
    const dia = numeroDoInstante(sessao.dataHoraInicio);
    if (noCiclo(dia)) diasTreinados.add(dia);
  }

  // Séries do ciclo, por dia, grupo e exercício.
  const seriesPorDia = new Map<number, number>();
  const seriesPorGrupo = new Map<string, number>();
  const cargas: CargaDoRelatorio[] = [];
  let totalSeries = 0;
  for (const exercicio of entrada.exercicios) {
    // O snapshot da sessão pode trazer vários grupos ("Quadriceps, Gluteos"): a série conta para cada um.
    const grupos = [...new Set(exercicio.groupMuscle.split(',').map((g) => g.trim()).filter(Boolean))];
    const doCiclo: { dia: number; inicio: string; maiorKg: number }[] = [];
    for (const sessao of exercicio.sessoes) {
      const dia = numeroDoInstante(sessao.dataHoraInicio);
      if (!noCiclo(dia) || sessao.series.length === 0) continue;
      diasTreinados.add(dia);
      seriesPorDia.set(dia, (seriesPorDia.get(dia) ?? 0) + sessao.series.length);
      totalSeries += sessao.series.length;
      for (const grupo of grupos) seriesPorGrupo.set(grupo, (seriesPorGrupo.get(grupo) ?? 0) + sessao.series.length);
      doCiclo.push({ dia, inicio: sessao.dataHoraInicio, maiorKg: Math.max(...sessao.series.map((s) => s.cargaKg)) });
    }
    if (doCiclo.length === 0) continue;
    doCiclo.sort((a, b) => a.dia - b.dia || a.inicio.localeCompare(b.inicio));
    cargas.push({
      exercicioId: exercicio.exercicioId, nome: exercicio.exercicioNome, primeiraKg: doCiclo[0].maiorKg,
      melhorKg: Math.max(...doCiclo.map((s) => s.maiorKg)), sessoes: doCiclo.length,
    });
  }
  cargas.sort((a, b) => b.sessoes - a.sessoes || a.nome.localeCompare(b.nome));

  // Aderência dia a dia: previsto é o dia que a semana modelo do bloco marca com um treino.
  const semanas: SemanaDoRelatorio[] = [];
  const porBloco = new Map<string, { feitos: number; previstos: number; cumpridos: number; series: number }>();
  for (let numero = 1; numero <= semanasDecorridas; numero++) {
    const bloco = blocoDaSemana(numero);
    if (!bloco) break;
    const modelo = entrada.semanas[bloco.id];
    const primeiroDia = inicio + (numero - 1) * 7;
    const ultimoDia = Math.min(primeiroDia + 6, ate);
    let feitos = 0;
    let previstos = 0;
    let series = 0;
    for (let dia = primeiroDia; dia <= ultimoDia; dia++) {
      if (diasTreinados.has(dia)) feitos += 1;
      if (modelo?.[diaDaSemana(dia)]) previstos += 1;
      series += seriesPorDia.get(dia) ?? 0;
    }
    const cumpridos = Math.min(feitos, previstos);
    semanas.push({ numero, blocoId: bloco.id, parcial: ultimoDia < primeiroDia + 6, ...aderencia(feitos, previstos, cumpridos) });
    const acumulado = porBloco.get(bloco.id) ?? { feitos: 0, previstos: 0, cumpridos: 0, series: 0 };
    porBloco.set(bloco.id, {
      feitos: acumulado.feitos + feitos, previstos: acumulado.previstos + previstos,
      cumpridos: acumulado.cumpridos + cumpridos, series: acumulado.series + series,
    });
  }

  const blocosDoRelatorio = faixas.map(({ bloco, de, ate: ultima }): BlocoDoRelatorio => {
    const soma = porBloco.get(bloco.id) ?? { feitos: 0, previstos: 0, cumpridos: 0, series: 0 };
    return {
      id: bloco.id, nome: bloco.nome, objetivo: bloco.objetivo, semanaInicial: de, semanaFinal: ultima,
      series: soma.series, futuro: de > semanasDecorridas, ...aderencia(soma.feitos, soma.previstos, soma.cumpridos),
    };
  });

  // Medidas: cada uma com a sua própria avaliação inicial e final.
  const evolucao = <T>(pontos: Ponto<T>[]) => inicialEFinal(pontos, inicio, ate);
  const comDia = <T extends { dataRegistro: string }>(registros: readonly T[]) => registros
    .map((registro) => ({ registro, dia: numeroDoInstante(registro.dataRegistro), ordem: new Date(registro.dataRegistro).getTime() }))
    .filter((r): r is { registro: T; dia: number; ordem: number } => r.dia != null);
  const medidasComDia = comDia(entrada.medidas);
  const linha = (chave: ChaveDeEvolucao, pontos: Ponto<number>[]): EvolucaoDeMedida | null => {
    const { inicial, final } = evolucao(pontos);
    if (!inicial && !final) return null;
    const ponto = (p: Ponto<number> | null) => (p ? { valor: p.valor, data: textoDoNumero(p.dia) } : null);
    return { chave, inicial: ponto(inicial), final: ponto(final) };
  };
  const medidas: EvolucaoDeMedida[] = [];
  const juntar = (item: EvolucaoDeMedida | null) => { if (item) medidas.push(item); };
  if (iniciado) {
    juntar(linha('peso', comDia(entrada.pesos).map(({ registro, dia, ordem }) => ({ dia, ordem, valor: registro.pesoKg }))));

    // Gordura: inicial e final pelo mesmo protocolo, senão a troca de fórmula passa por mudança no corpo.
    const perfil = entrada.perfil;
    const gordura = (protocolo: 'jp7' | 'jp3') => medidasComDia.flatMap(({ registro, dia, ordem }) => {
      if (!perfil) return [];
      const tres = new Set(dobrasDoProtocoloDeTres(perfil.sexo).map((dobra) => `dobra.${dobra}`));
      const valores = protocolo === 'jp7' ? registro.valores
        : Object.fromEntries(Object.entries(registro.valores).filter(([chave]) => tres.has(chave)));
      const resultado = gorduraCorporal(valores, perfil, new Date(registro.dataRegistro));
      return resultado?.protocolo === protocolo ? [{ dia, ordem, valor: resultado.percentual }] : [];
    });
    const comSete = linha('gordura', gordura('jp7'));
    juntar(comSete?.inicial && comSete.final ? comSete : linha('gordura', gordura('jp3')));
    for (const chave of CHAVES_DE_MEDIDA) {
      juntar(linha(chave, medidasComDia.flatMap(({ registro, dia, ordem }) => {
        const valor = registro.valores[chave];
        return valor == null ? [] : [{ dia, ordem, valor }];
      })));
    }
  }

  const fotos: FotosDoRelatorio[] = [];
  if (iniciado) {
    for (const pose of POSES) {
      const pontos = entrada.fotos.filter((f) => f.pose === pose)
        .flatMap((foto) => {
          const dia = numeroDoTexto(foto.data);
          return dia == null ? [] : [{ dia, valor: foto }];
        });
      const { inicial, final } = evolucao(pontos);
      if (inicial && final) fotos.push({ pose, inicial: inicial.valor, final: final.valor });
    }
  }

  const total = (campo: 'feitos' | 'previstos' | 'cumpridos') => semanas.reduce((soma, s) => soma + s[campo], 0);
  return {
    nome: plano.nome,
    estado,
    inicio: textoDoNumero(inicio),
    fim: fim == null ? null : textoDoNumero(fim),
    ate: textoDoNumero(ate),
    semanasDecorridas,
    totalSemanas,
    aderencia: aderencia(total('feitos'), total('previstos'), total('cumpridos')),
    semanas,
    blocos: blocosDoRelatorio,
    totalSeries,
    volume: [...seriesPorGrupo].map(([grupo, series]) => ({ grupo, series })).sort((a, b) => b.series - a.series || a.grupo.localeCompare(b.grupo)),
    cargas,
    medidas,
    fotos,
  };
}
