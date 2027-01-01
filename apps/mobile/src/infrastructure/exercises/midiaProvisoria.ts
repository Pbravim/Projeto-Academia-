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

/** `null` se a pasta não pôde ser lida: quem chama não pode concluir que os arquivos não existem. */
function listarMidias(): string[] | null {
  try {
    const dir = pasta();
    if (!dir.exists) return [];
    return dir.list().filter((item) => item instanceof File).map((item) => item.uri);
  } catch {
    return null;
  }
}

/** Os provisórios que já estão na pasta: na abertura do catálogo, são de um formulário que não chegou ao fim. */
export const listarMidiasProvisorias = (): string[] => (listarMidias() ?? []).filter(ehMidiaProvisoria);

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

/**
 * O que vem depois do id no nome de um arquivo do exercício: `_local`, da galeria, com a data da troca (`promoverMidia`) ou
 * sem ela (versões anteriores); `_baixada`, de um download; ou nada, de um download ou de um exercício recém-criado.
 */
const RESTO_DO_NOME = /^(?:(_local)(?:-(\d+)-[a-z0-9]+)?|_baixada-(\d+)-[a-z0-9]+)?\.\w{1,5}$/;

/** Os arquivos do exercício, primeiro os da galeria, e em cada grupo do mais novo para o mais antigo. */
function arquivosDoExercicio(id: string, arquivos: string[]): string[] {
  return arquivos.flatMap((uri) => {
    const nome = nomeDoArquivo(uri);
    const partes = nome.startsWith(id) ? RESTO_DO_NOME.exec(nome.slice(id.length)) : null;
    return partes ? [{ uri, daGaleria: partes[1] ? 1 : 0, data: Number(partes[2] ?? partes[3] ?? 0) }] : [];
  }).sort((a, b) => b.daGaleria - a.daGaleria || b.data - a.data).map((a) => a.uri);
}

function naoExiste(uri: string): boolean {
  try {
    return !new File(uri).exists;
  } catch {
    return false;
  }
}

/** `daConta`: o que o sync guarda em `media_local`. */
export interface MidiaDoExercicio { id: string; arquivoLocal: string | null; daConta: string | null }
export interface TrocaDeArquivo { id: string; de: string | null; para: string | null }

/**
 * O que mudar em `arquivo_local` para ele corresponder ao disco. Só compara nomes: nada é apagado. `null` se a pasta não
 * pôde ser lida.
 *
 * - O gravado não existe: vale o de mesmo nome (a pasta do app muda de lugar no iOS), senão o mais recente do exercício.
 *   Sem nenhum, fica vazio.
 * - Não há gravado: vale o de mesmo nome do caminho que a conta guarda. Com `religarTodos`, também o único arquivo do
 *   exercício na pasta; com mais de um não dá para saber qual era. O que outro exercício usa não entra.
 */
export function reencontrarArquivos(exercicios: MidiaDoExercicio[], religarTodos: boolean): TrocaDeArquivo[] | null {
  const arquivos = listarMidias();
  if (!arquivos) return null;
  const donos = new Map<string, Set<string>>();
  for (const { id, arquivoLocal, daConta } of exercicios) {
    const usado = arquivoLocal ?? daConta;
    if (!usado?.startsWith('file://')) continue;
    const nome = nomeDoArquivo(usado);
    donos.set(nome, (donos.get(nome) ?? new Set()).add(id));
  }
  const deOutro = (uri: string, id: string) => [...donos.get(nomeDoArquivo(uri)) ?? []].some((dono) => dono !== id);

  return exercicios.flatMap(({ id, arquivoLocal, daConta }): TrocaDeArquivo[] => {
    if (arquivoLocal) {
      if (!naoExiste(arquivoLocal)) return [];
      const para = midiaJaPromovida(id, arquivoLocal) ?? arquivos.find((uri) => mesmaMidia(uri, arquivoLocal)) ?? arquivosDoExercicio(id, arquivos)[0];
      return [{ id, de: arquivoLocal, para: para ?? null }];
    }
    if (daConta && !daConta.startsWith('file://')) return []; // embutida no app
    const mesmoNome = arquivos.find((uri) => mesmaMidia(uri, daConta) && !deOutro(uri, id));
    const candidatos = religarTodos && !mesmoNome ? arquivosDoExercicio(id, arquivos).filter((uri) => !deOutro(uri, id)) : [];
    const para = mesmoNome ?? (candidatos.length === 1 ? candidatos[0] : null);
    return para ? [{ id, de: null, para }] : [];
  });
}

/** O disco, para o repositório de exercícios. */
export const discoDeMidias = { reencontrar: reencontrarArquivos, apagar: apagarMidia };
