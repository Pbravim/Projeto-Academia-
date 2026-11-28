export type PapelNoVinculo = 'aluno' | 'personal';

export interface RegistroVinculoAcompanhamento {
  id: string;
  papel: PapelNoVinculo;
  nome: string | null;
  estado: 'ativo' | 'encerrado';
  iniciadoEm: string;
  encerradoEm: string | null;
  encerradoPor: PapelNoVinculo | null;
}
