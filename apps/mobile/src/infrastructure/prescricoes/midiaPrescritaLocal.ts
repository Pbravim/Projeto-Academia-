import { Directory, File, Paths } from 'expo-file-system';

import { FormatoMidiaPrescritaError } from './PrescricoesApi';

export function localizarMidiaPropria(uri: string | null) {
  if (!uri?.startsWith('file://')) return undefined;
  const name = uri.split('/').at(-1);
  if (!name || !/^[\w.-]+\.[a-z0-9]+$/i.test(name)) return undefined;
  const arquivo = new File(new Directory(Paths.document, 'exercises'), name);
  if (arquivo.uri !== uri || !arquivo.exists) return undefined;
  if (arquivo.size > 20 * 1024 * 1024) throw new FormatoMidiaPrescritaError();
  return { uri, name, type: arquivo.type || 'application/octet-stream' };
}
