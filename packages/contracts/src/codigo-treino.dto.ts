/** Treino compartilhado por código (#256): o mesmo conteúdo do arquivo de exportação do app. */
export type EsquemaTreinoCompartilhado = 'projeto-academia/treino@1';
export type MetodoTreinoCompartilhado = 'normal' | 'drop_set' | 'piramide' | 'rest_pause';

export interface ExercicioTreinoCompartilhado {
  nome: string;
  equipamento?: string;
  seriesAlvo?: number;
  repsAlvo?: number;
  repsMax?: number;
  rirAlvo?: number;
  metodo?: MetodoTreinoCompartilhado;
  descansoSegundos?: number;
  grupo?: string;
  duracaoSegundos?: number;
  distanciaMetros?: number;
  intensidade?: number;
}

/** Sem histórico de sessões nem cargas registradas: só o que o arquivo de exportação leva. */
export interface TreinoCompartilhado {
  schema: EsquemaTreinoCompartilhado;
  nome: string;
  objetivo?: string;
  exercicios: ExercicioTreinoCompartilhado[];
}

/** Código ativo de quem o gerou. A cópia é a do momento da geração. */
export interface CodigoTreino {
  codigo: string;
  nome: string;
  criadoEm: string;
  expiraEm: string;
}
