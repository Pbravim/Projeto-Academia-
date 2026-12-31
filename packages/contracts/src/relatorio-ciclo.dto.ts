import type { ObjetivoBlocoPrescrito } from './plano-prescrito.dto';

export type EstadoRelatorioCiclo = 'nao-iniciado' | 'em-andamento' | 'encerrado';

export interface AderenciaRelatorioCiclo {
  /** Dias com treino feito. */
  feitos: number;
  /** Dias com treino previsto na semana modelo, até a data do relatório. */
  previstos: number;
  /** Dias previstos cumpridos: treinar a mais numa semana não compensa a falta em outra. */
  cumpridos: number;
  /** `cumpridos` sobre `previstos`, de 0 a 100; `null` quando nada estava previsto. */
  percentual: number | null;
}

export interface SemanaRelatorioCiclo extends AderenciaRelatorioCiclo {
  /** 1 = primeira semana do plano. */
  numero: number;
  /** A semana ainda não terminou. */
  parcial: boolean;
}

export interface BlocoRelatorioCiclo extends AderenciaRelatorioCiclo {
  nome: string;
  objetivo: ObjetivoBlocoPrescrito;
  semanaInicial: number;
  /** `null` = bloco sem fim. */
  semanaFinal: number | null;
  /** Séries válidas feitas no bloco. */
  series: number;
  /** O bloco ainda não começou. */
  futuro: boolean;
}

export interface CargaRelatorioCiclo {
  nome: string;
  /** Maior carga da primeira sessão do exercício no ciclo. */
  primeiraKg: number;
  /** Maior carga do ciclo. */
  melhorKg: number;
  sessoes: number;
}

export interface PontoMedidaRelatorioCiclo { valor: number; data: string }

export interface MedidaRelatorioCiclo {
  /** `peso` (kg), `gordura` (%), `circ.<região>` (cm) ou `dobra.<local>` (mm). */
  chave: string;
  inicial: PontoMedidaRelatorioCiclo | null;
  final: PontoMedidaRelatorioCiclo | null;
}

/**
 * Relatório do ciclo como o aparelho do aluno o calculou (P5). O servidor só guarda e entrega a
 * cópia: não recalcula. Fotos de progresso não fazem parte.
 */
export interface ConteudoRelatorioCiclo {
  estado: EstadoRelatorioCiclo;
  /** Primeiro dia do ciclo, `AAAA-MM-DD`. */
  inicio: string;
  /** Último dia previsto; `null` quando algum bloco não tem fim. */
  fim: string | null;
  /** Último dia que entrou nas contas. */
  ate: string;
  semanasDecorridas: number;
  totalSemanas: number | null;
  aderencia: AderenciaRelatorioCiclo;
  semanas: SemanaRelatorioCiclo[];
  blocos: BlocoRelatorioCiclo[];
  totalSeries: number;
  volume: { grupo: string; series: number }[];
  cargas: CargaRelatorioCiclo[];
  medidas: MedidaRelatorioCiclo[];
}

/** O aluno envia o relatório do ciclo de um plano publicado pelo personal do vínculo. */
export interface EnviarRelatorioCiclo extends ConteudoRelatorioCiclo {
  planoId: string;
  /** Versão do plano que o aluno está usando. */
  versao: number;
}

export interface RelatorioCicloRecebido extends EnviarRelatorioCiclo {
  nomePlano: string;
  atualizadoEm: string;
}

/** Escolha do aluno, por vínculo: começa desligada; desligar apaga as cópias enviadas. */
export interface CompartilhamentoRelatorioCiclo {
  compartilhando: boolean;
  desde: string | null;
}

export interface AlterarCompartilhamentoRelatorioCiclo { compartilhando: boolean }

/** O que o personal vê: se o aluno compartilha e, nesse caso, os relatórios, do mais recente para o mais antigo. */
export interface RelatoriosCicloDoVinculo {
  compartilhando: boolean;
  relatorios: RelatorioCicloRecebido[];
}
