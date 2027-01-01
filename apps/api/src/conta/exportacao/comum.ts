import type { Prisma } from '@prisma/client';

export type Tx = Prisma.TransactionClient;

/** Controle do sync e chaves internas: não dizem nada sobre a pessoa. */
const TECNICOS = new Set([
  'userId', 'dirty', 'serverRev', 'serverUpdatedAt', 'normalizedName', 'catalogVersion',
  'arquivamentoVersao', 'arquivamentoOrigem', 'arquivamentoNumero',
]);

/** Tira os campos técnicos em qualquer profundidade; datas e JSON gravado pela pessoa ficam como estão. */
export function semTecnicos(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(semTecnicos);
  if (valor === null || typeof valor !== 'object' || valor instanceof Date) return valor;
  return Object.fromEntries(Object.entries(valor).filter(([chave]) => !TECNICOS.has(chave)).map(([chave, item]) => [chave, semTecnicos(item)]));
}

export const rota = (caminho: string) => `/api/v1/${caminho}`;

export const NOME_DO_PERSONAL = { select: { name: true, cadastroProfissional: { select: { nome: true } } } } as const;
interface Pessoa { name: string | null; cadastroProfissional?: { nome: string } | null }
/** O nome que as telas mostram: o do cadastro profissional, se houver. */
export const nomeDoPersonal = (pessoa: Pessoa) => pessoa.cadastroProfissional?.nome ?? pessoa.name;
