import { File, Paths } from 'expo-file-system';

/**
 * Os arquivos de uma conta excluída: as fotos de progresso e a cópia do banco que a importação de um backup deixa para
 * trás. A cópia só serve durante a importação e pode ter os registros da conta. Os anexos do chat saem com a sessão.
 */
export function criarArquivosDaConta(fotos: { esquecer(conta: string): void }) {
  return {
    esquecer(conta: string): void {
      fotos.esquecer(conta);
      const copia = new File(Paths.document, 'academia-pre-import.db');
      if (copia.exists) copia.delete();
    },
  };
}
