import { File } from 'expo-file-system';

function fileExists(uri: string): boolean {
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

/**
 * A mídia que o visualizador mostra; `null` quando não há nenhuma. Ponteiro local quebrado (arquivo
 * tmp_ limpo pelo SO ou download antigo com nome errado) cai para a URL online.
 */
export function midiaAtiva(mediaOnline: string | null, mediaLocal: string | null): string | null {
  const localOk = mediaLocal != null && (!mediaLocal.startsWith('file://') || fileExists(mediaLocal));
  return (localOk ? mediaLocal : null) ?? mediaOnline;
}
