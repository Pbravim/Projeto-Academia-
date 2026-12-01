export type DiaDaSemana = 'seg' | 'ter' | 'qua' | 'qui' | 'sex' | 'sab' | 'dom';

export interface DiaProposto {
  dia: DiaDaSemana;
  prescricaoId: string | null;
}

export interface EnviarPropostaPlanoSemanal {
  id: string;
  vinculoId: string;
  dias: DiaProposto[];
}

export interface DiaPlanoConectado extends DiaProposto {
  nome: string | null;
}

export interface PropostaPlanoSemanalRecebida {
  id: string;
  vinculoId: string;
  nomePersonal: string;
  enviadaEm: string;
  dias: DiaPlanoConectado[];
}
