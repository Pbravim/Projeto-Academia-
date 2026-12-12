import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export async function compartilharArquivoSvg(nomeArquivo: string, conteudo: string, dialogTitle: string): Promise<void> {
  if (!await Sharing.isAvailableAsync()) throw new Error('Compartilhamento nao disponivel neste dispositivo.');
  const file = new File(Paths.cache, nomeArquivo);
  try {
    file.write(conteudo);
    await Sharing.shareAsync(file.uri, { mimeType: 'image/svg+xml', dialogTitle, UTI: 'public.svg-image' });
  } finally {
    try { file.delete(); } catch { /* ignore cleanup errors */ }
  }
}
