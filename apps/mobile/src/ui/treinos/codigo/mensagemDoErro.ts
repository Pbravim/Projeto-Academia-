import { CodigoTreinoError } from '../../../domain/treinos/codigo/CodigoTreinoError';

/** Chave de i18n da mensagem de uma falha de código. */
export function chaveDoErroDeCodigo(erro: unknown): string {
  return `treinos.codigo.erros.${erro instanceof CodigoTreinoError ? erro.motivo : 'falha'}`;
}
