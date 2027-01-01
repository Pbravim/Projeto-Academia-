import { Directory, File, Paths } from 'expo-file-system';

/**
 * Mídia escolhida num formulário que ainda não foi salvo (#297). Fica num arquivo só dela, com esta marca no
 * nome, e nunca por cima da mídia gravada: cancelar só descarta o provisório.
 */
const MARCA = '.provisorio-';
/** Como versões anteriores do app nomeavam a mídia de um exercício ainda sem id. */
const NOME_ANTIGO = /^tmp_\d+_local\./;

const nomeDoArquivo = (uri: string) => uri.split('/').pop() ?? '';
const extensaoDe = (uri: string) => (/\.(\w{1,5})$/.exec(uri.split('?')[0])?.[1] ?? 'mp4').toLowerCase();
const nomeUnico = () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
const pasta = () => new Directory(Paths.document, 'exercises');

export function ehMidiaProvisoria(uri: string | null | undefined): uri is string {
  if (!uri?.startsWith('file://')) return false;
  const nome = nomeDoArquivo(uri);
  return nome.includes(MARCA) || NOME_ANTIGO.test(nome);
}

/** O nome que a tela mostra, sem a marca de provisório. */
export const nomeVisivelDaMidia = (uri: string) => nomeDoArquivo(uri).split(MARCA)[0];

/** Copia o arquivo da galeria para um provisório novo e devolve o caminho dele. */
export async function guardarMidiaProvisoria(exercicioId: string | null, origem: string): Promise<string> {
  const dir = pasta();
  if (!dir.exists) { try { dir.create(); } catch { /* já existe */ } }
  const ext = extensaoDe(origem);
  const destino = new File(dir, `${exercicioId ?? `tmp_${Date.now()}`}_local.${ext}${MARCA}${nomeUnico()}.${ext}`);
  try {
    await new File(origem).copy(destino);
  } catch (erro) {
    apagarMidia(destino.uri);
    throw erro;
  }
  return destino.uri;
}

/** Dá ao provisório de um exercício existente o nome definitivo, sempre novo: o arquivo antigo continua no lugar. */
export function promoverMidia(exercicioId: string, provisoria: string): Promise<string> {
  return moverMidia(provisoria, `${exercicioId}_local-${nomeUnico()}.${extensaoDe(provisoria)}`);
}

/** O nome definitivo da mídia de um exercício recém-criado. */
export const nomeDaMidiaNova = (exercicioId: string, provisoria: string) => `${exercicioId}.${extensaoDe(provisoria)}`;

export async function moverMidia(uri: string, nome: string): Promise<string> {
  const destino = new File(Paths.document, 'exercises', nome);
  await new File(uri).move(destino);
  return destino.uri;
}

/** Desfaz `moverMidia`: o arquivo volta ao nome que tinha. */
export const devolverMidia = (uri: string, original: string) => moverMidia(uri, nomeDoArquivo(original));

/** Sem falhar: um arquivo que sobra não impede o uso. */
export function apagarMidia(uri: string): void {
  if (!uri.startsWith('file://')) return;
  try {
    const arquivo = new File(uri);
    if (arquivo.exists) arquivo.delete();
  } catch { /* a limpeza da próxima abertura tenta de novo */ }
}

function listarMidias(): string[] {
  try {
    const dir = pasta();
    if (!dir.exists) return [];
    return dir.list().filter((item) => item instanceof File).map((item) => item.uri);
  } catch {
    return [];
  }
}

/** Os provisórios que já estão na pasta: na abertura do catálogo, são de um formulário que não chegou ao fim. */
export const listarMidiasProvisorias = (): string[] => listarMidias().filter(ehMidiaProvisoria);

/** Compara pelo nome: no iOS a pasta do app pode mudar de caminho entre uma versão e outra. */
export function mesmaMidia(a: string, b: string | null): boolean {
  return b !== null && nomeDoArquivo(a) === nomeDoArquivo(b);
}

/**
 * O app fechou entre mover a mídia de um exercício novo e gravar o caminho: devolve o arquivo definitivo, se o
 * provisório que o banco cita não existe mais.
 */
function midiaJaPromovida(exercicioId: string, mediaLocal: string | null): string | null {
  if (!ehMidiaProvisoria(mediaLocal)) return null;
  try {
    const definitiva = new File(Paths.document, 'exercises', nomeDaMidiaNova(exercicioId, mediaLocal));
    return !new File(mediaLocal).exists && definitiva.exists ? definitiva.uri : null;
  } catch {
    return null;
  }
}

/** O arquivo de mesmo nome neste aparelho; `null` se o caminho, vindo de outro, não leva a nada aqui. */
export function midiaDesteAparelho(uri: string): string | null {
  try {
    const arquivo = new File(pasta(), nomeDoArquivo(uri));
    return arquivo.exists ? arquivo.uri : null;
  } catch {
    return null;
  }
}

/** O que vem depois de `<id>_local` no nome definitivo: a data da troca (`promoverMidia`) ou nada, em versões anteriores. */
const RESTO_DO_NOME = /^(?:-(\d+)-[a-z0-9]+)?\.\w{1,5}$/;

function midiaMaisRecente(exercicioId: string, arquivos: string[]): string | null {
  let achada: string | null = null;
  let dataDaAchada = -1;
  for (const uri of arquivos) {
    const nome = nomeDoArquivo(uri);
    const resto = nome.startsWith(`${exercicioId}_local`) ? RESTO_DO_NOME.exec(nome.slice(`${exercicioId}_local`.length)) : null;
    if (!resto) continue;
    const data = Number(resto[1] ?? 0);
    if (data > dataDaAchada) [achada, dataDaAchada] = [uri, data];
  }
  return achada;
}

function naoExiste(uri: string): boolean {
  try {
    return !new File(uri).exists;
  } catch {
    return false;
  }
}

/**
 * O arquivo do exercício neste aparelho: o do caminho gravado ou, se ele não existe, o que ficou no lugar. `null` se não
 * há nenhum. É a única regra: vale na abertura do catálogo e ao receber o exercício da conta.
 */
function midiaDoExercicio(id: string, gravada: string, arquivos: () => string[] = listarMidias): string | null {
  if (!naoExiste(gravada)) return gravada;
  const naPasta = arquivos();
  return midiaJaPromovida(id, gravada) ?? naPasta.find((uri) => mesmaMidia(uri, gravada)) ?? midiaMaisRecente(id, naPasta);
}

/** O disco, para o repositório de exercícios. */
export const midiaNoAparelho = { doExercicio: (id: string, gravada: string) => midiaDoExercicio(id, gravada), recebida: midiaDesteAparelho };

export interface MidiaReencontrada { id: string; perdida: string; achada: string }

/**
 * Exercícios cujo caminho gravado não existe (backup do banco restaurado depois de uma troca, caminho de outro
 * aparelho) e que têm um arquivo aqui. Sem arquivo, o exercício fica de fora: nada é inventado nem apagado.
 */
export function procurarMidiasPerdidas(exercicios: { id: string; mediaLocal: string | null }[]): MidiaReencontrada[] {
  let naPasta: string[] | null = null;
  const arquivos = () => (naPasta ??= listarMidias());
  const reencontradas: MidiaReencontrada[] = [];
  for (const { id, mediaLocal } of exercicios) {
    if (!mediaLocal?.startsWith('file://')) continue;
    const achada = midiaDoExercicio(id, mediaLocal, arquivos);
    if (achada && achada !== mediaLocal) reencontradas.push({ id, perdida: mediaLocal, achada });
  }
  return reencontradas;
}
