import type { ExercicioEvolucao } from '../dashboard/repositories/DashboardRepository';
import type { FotoDeProgresso, Pose } from '../fotos/fotosDeProgresso';
import { POSES } from '../fotos/fotosDeProgresso';
import { dobrasDoProtocoloDeTres, gorduraCorporal, type PerfilCorporal } from '../medidas/gorduraCorporal';
import { type ChaveDeMedida, CHAVES_DE_MEDIDA, type ValoresDeMedida } from '../medidas/medidas';

import type { DiaSemana } from './entities/DiaSemana';
import type { ObjetivoBloco, Plano } from './entities/Plano';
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
  /** Não se sabe o que estava previsto em parte do período: `previstos`, `cumpridos` e `percentual` não valem. */
  indisponivel?: true;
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
  /** Linha de um trecho vivido antes de o personal mudar a posição do aluno; vem depois das atuais. */
  anterior?: true;
  /** Bloco do plano atual que ficou antes de onde o aluno continuou: as semanas dele não querem dizer nada. */
  antesDaPosicao?: true;
  /** Bloco do plano atual que, pela data que conta as semanas, começou antes de o aluno começar. */
  comecouAntes?: true;
  /** Com `comecouAntes`: semanas do bloco anteriores a `inicio`; ausente se não der um número inteiro. */
  semanasAntes?: number;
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
  /** A posição já foi mudada: o período conta desde que o aluno começou, e não pela semana do plano. */
  contaDesdeOInicio?: true;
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

function aderencia(feitos: number, previstos: number, cumpridos: number, indisponivel = false): Aderencia {
  if (indisponivel) return { feitos, previstos: 0, cumpridos: 0, percentual: null, indisponivel: true };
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

/** Uma linha "por bloco" do relatório e os dias do calendário que ela cobre. */
interface Linha {
  id: string;
  nome: string;
  objetivo: ObjetivoBloco;
  de: number;
  /** `null` = sem fim. */
  ate: number | null;
  /** `null` = não se sabe. */
  previsto: (dia: DiaSemana) => boolean | null;
  anterior?: true;
}

/** Blocos um depois do outro a partir de `inicio`; depois de um bloco sem fim, os seguintes nunca chegam. */
function emSequencia<T extends { semanas: number | null }>(blocos: readonly T[], inicio: number) {
  const faixas: { bloco: T; indice: number; de: number; ate: number | null }[] = [];
  let de: number | null = inicio;
  for (const [indice, bloco] of blocos.entries()) {
    if (de == null) break;
    const ate: number | null = bloco.semanas == null ? null : de + bloco.semanas * 7 - 1;
    faixas.push({ bloco, indice, de, ate });
    de = ate == null ? null : ate + 1;
  }
  return faixas;
}

/**
 * O que já foi vivido antes de cada mudança de posição (#254): o dia em que o aluno de fato começou,
 * o primeiro dia do trecho atual e uma linha por bloco de cada trecho, só com os dias vividos nele.
 * Sem histórico, o trecho atual é o ciclo inteiro e começa em `contagem`.
 */
function passado(plano: Plano, contagem: number) {
  const linhas: Linha[] = [];
  let inicio: number | null = null;
  let desdeAtual = contagem;
  for (const [t, trecho] of (plano.trechosAnteriores ?? []).entries()) {
    const de = numeroDoTexto(trecho.de);
    const ate = numeroDoTexto(trecho.ate);
    const base = numeroDoTexto(trecho.inicio);
    if (de == null || ate == null || base == null) continue;
    inicio ??= de;
    desdeAtual = ate + 1;
    for (const faixa of emSequencia(trecho.blocos, base)) {
      const primeiro = Math.max(faixa.de, de);
      const ultimo = Math.min(faixa.ate ?? ate, ate);
      if (primeiro > ultimo) continue;
      const dias = faixa.bloco.dias && new Set(faixa.bloco.dias);
      linhas.push({
        id: `anterior:${t}:${faixa.indice}`, nome: faixa.bloco.nome, objetivo: faixa.bloco.objetivo as ObjetivoBloco,
        de: primeiro, ate: ultimo, previsto: (dia) => (dias ? dias.has(dia) : null), anterior: true,
      });
    }
  }
  return { temHistorico: inicio != null, inicio: inicio ?? contagem, desdeAtual: Math.max(desdeAtual, inicio ?? contagem), linhas };
}

/**
 * Relatório do ciclo (o plano inteiro): aderência por semana e por bloco, volume, cargas e a
 * evolução das medidas e fotos entre o início e o fim. Enquanto o plano corre, é parcial até hoje.
 * Devolve `null` para plano sem data de início ou sem blocos.
 */
export function relatorioDoCiclo(entrada: EntradaDoRelatorio): RelatorioDoCiclo | null {
  const { plano, hoje } = entrada;
  // `contagem` é de onde saem o bloco e a semana; `inicio`, o dia em que o aluno de fato começou.
  const contagem = plano.dataInicio ? numeroDoTexto(plano.dataInicio) : null;
  const blocos = [...plano.blocos].sort((a, b) => a.ordem - b.ordem);
  if (contagem == null || blocos.length === 0) return null;
  const { temHistorico, inicio, desdeAtual, linhas: anteriores } = passado(plano, contagem);

  const hojeNumero = numeroDoDia(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  let semanasDoPlano: number | null = 0;
  for (const bloco of blocos) semanasDoPlano = semanasDoPlano == null || bloco.semanas == null ? null : semanasDoPlano + bloco.semanas;
  // O fim do plano atual nunca apaga o que já foi vivido: fica, no mínimo, no último dia do último trecho.
  const fimDoPlano = semanasDoPlano == null ? null : contagem + semanasDoPlano * 7 - 1;
  const fim = fimDoPlano == null || !temHistorico ? fimDoPlano : Math.max(fimDoPlano, desdeAtual - 1, inicio);
  const totalSemanas = fim == null ? null : Math.ceil((fim - inicio + 1) / 7);
  const estado: EstadoDoCiclo = hojeNumero < inicio ? 'nao-iniciado' : fim != null && hojeNumero > fim ? 'encerrado' : 'em-andamento';
  const ate = estado === 'encerrado' && fim != null ? fim : Math.max(hojeNumero, inicio);
  const iniciado = estado !== 'nao-iniciado';
  const semanasDecorridas = iniciado ? Math.floor((ate - inicio) / 7) + 1 : 0;

  const atuais: Linha[] = emSequencia(blocos, contagem).map(({ bloco, de, ate: ultimo }) => {
    const modelo = entrada.semanas[bloco.id];
    return { id: bloco.id, nome: bloco.nome, objetivo: bloco.objetivo, de, ate: ultimo, previsto: (dia) => Boolean(modelo?.[dia]) };
  });
  const linhaDoDia = (dia: number) => (dia >= desdeAtual ? atuais : anteriores).find((l) => dia >= l.de && (l.ate == null || dia <= l.ate));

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
  const porLinha = new Map<Linha, { feitos: number; previstos: number; cumpridos: number; series: number; indisponivel: boolean }>();
  for (let numero = 1; numero <= semanasDecorridas; numero++) {
    const primeiroDia = inicio + (numero - 1) * 7;
    const ultimoDia = Math.min(primeiroDia + 6, ate);
    // Numa mudança de posição no meio da semana, ela se divide entre duas linhas. Dia sem bloco (o
    // plano do trecho tinha acabado e a mudança ainda não tinha vindo) continua no período: o treino
    // conta como feito e nada estava previsto, para a numeração das semanas e as séries não saltarem.
    const partes = new Map<Linha | null, { feitos: number; previstos: number; series: number; indisponivel: boolean }>();
    for (let dia = primeiroDia; dia <= ultimoDia; dia++) {
      const linha = linhaDoDia(dia) ?? null;
      const parte = partes.get(linha) ?? { feitos: 0, previstos: 0, series: 0, indisponivel: false };
      if (diasTreinados.has(dia)) parte.feitos += 1;
      const previsto = linha ? linha.previsto(diaDaSemana(dia)) : false;
      if (previsto === null) parte.indisponivel = true;
      else if (previsto) parte.previstos += 1;
      parte.series += seriesPorDia.get(dia) ?? 0;
      partes.set(linha, parte);
    }
    let feitos = 0;
    let previstos = 0;
    let indisponivel = false;
    let blocoId = '';
    for (const [linha, parte] of partes) {
      feitos += parte.feitos;
      previstos += parte.previstos;
      indisponivel ||= parte.indisponivel;
      if (!linha) continue;
      blocoId = linha.id;
      const soma = porLinha.get(linha) ?? { feitos: 0, previstos: 0, cumpridos: 0, series: 0, indisponivel: false };
      porLinha.set(linha, {
        feitos: soma.feitos + parte.feitos, previstos: soma.previstos + parte.previstos,
        cumpridos: soma.cumpridos + Math.min(parte.feitos, parte.previstos), series: soma.series + parte.series,
        indisponivel: soma.indisponivel || parte.indisponivel,
      });
    }
    semanas.push({ numero, blocoId, parcial: ultimoDia < primeiroDia + 6, ...aderencia(feitos, previstos, Math.min(feitos, previstos), indisponivel) });
  }

  // Semana do ciclo em que o dia cai; bloco que ficou todo antes do começo (posição adiantada) fica na primeira.
  const semanaDoDia = (dia: number) => Math.max(1, Math.floor((dia - inicio) / 7) + 1);
  const blocosDoRelatorio = [...atuais, ...anteriores.filter((linha) => iniciado && linha.de <= ate)].map((linha): BlocoDoRelatorio => {
    const soma = porLinha.get(linha) ?? { feitos: 0, previstos: 0, cumpridos: 0, series: 0, indisponivel: false };
    const antesDaPosicao = temHistorico && !linha.anterior && linha.ate != null && linha.ate < desdeAtual;
    const comecouAntes = !antesDaPosicao && !linha.anterior && linha.de < inicio;
    const semanasAntes = (inicio - linha.de) / 7;
    return {
      id: linha.id, nome: linha.nome, objetivo: linha.objetivo,
      semanaInicial: semanaDoDia(linha.de), semanaFinal: linha.ate == null ? null : semanaDoDia(linha.ate),
      series: soma.series, futuro: semanaDoDia(linha.de) > semanasDecorridas,
      ...(linha.anterior ? { anterior: true as const } : {}),
      ...(antesDaPosicao ? { antesDaPosicao: true as const } : {}),
      ...(comecouAntes ? { comecouAntes: true as const, ...(Number.isInteger(semanasAntes) ? { semanasAntes } : {}) } : {}),
      ...aderencia(soma.feitos, soma.previstos, soma.cumpridos, soma.indisponivel),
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
    ...(temHistorico ? { contaDesdeOInicio: true as const } : {}),
    inicio: textoDoNumero(inicio),
    fim: fim == null ? null : textoDoNumero(fim),
    ate: textoDoNumero(ate),
    semanasDecorridas,
    totalSemanas,
    aderencia: aderencia(total('feitos'), total('previstos'), total('cumpridos'), semanas.some((s) => s.indisponivel)),
    semanas,
    blocos: blocosDoRelatorio,
    totalSeries,
    volume: [...seriesPorGrupo].map(([grupo, series]) => ({ grupo, series })).sort((a, b) => b.series - a.series || a.grupo.localeCompare(b.grupo)),
    cargas,
    medidas,
    fotos,
  };
}
