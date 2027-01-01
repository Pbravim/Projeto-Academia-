import { normalizeText } from '../../shared/utils/normalizeText';

export interface ExerciseQueryFields {
  name: string;
  nameVariations: string[];
  groupMuscles: string[];
  equipment: string | null;
  primaryEquipment: string | null;
  secondaryEquipment: string | null;
}

/** Ligam as palavras do nome, mas quem busca quase nunca as digita igual ("lateral maquina" × "Lateral na Máquina"). */
const LIGACOES = new Set(['a', 'ao', 'as', 'com', 'da', 'das', 'de', 'do', 'dos', 'e', 'em', 'na', 'nas', 'no', 'nos', 'o', 'os', 'para']);

interface Texto { normalizado: string; palavras: string[] }

const separar = (texto: string): Texto => {
  const normalizado = normalizeText(texto);
  return { normalizado, palavras: normalizado.split(/[^a-z0-9]+/).filter(Boolean) };
};

/** Nomes, grupos e equipamentos do catálogo se repetem a cada tecla: cada texto é normalizado uma vez só. */
const doCatalogo = new Map<string, Texto>();
function textoDoCatalogo(texto: string): Texto {
  let pronto = doCatalogo.get(texto);
  if (!pronto) doCatalogo.set(texto, pronto = separar(texto));
  return pronto;
}

/** A mesma busca é conferida contra o catálogo inteiro: guarda só a última. */
let ultimaBusca = { digitada: '', ...separar('') };
function textoDaBusca(digitada: string): Texto {
  if (ultimaBusca.digitada !== digitada) ultimaBusca = { digitada, ...separar(digitada) };
  return ultimaBusca;
}

/**
 * Casa a frase como digitada ou, sem ela, todas as palavras em qualquer ordem. Cada palavra vale do começo ("elev lat"),
 * e todas têm de estar no mesmo nome (o principal ou uma variação), somado ao grupo e ao equipamento.
 *
 * A última palavra ainda pode estar sendo digitada: conta mesmo que pareça uma ligação ("barra para" → "paralela") e,
 * com uma letra só, vale apenas nas palavras do nome. Sem isso, a lista abriria no meio da digitação.
 */
export function matchesExerciseQuery(query: string, fields: ExerciseQueryFields): boolean {
  const busca = textoDaBusca(query);
  if (busca.normalizado.length === 0) return true;

  const nomes = [fields.name, ...(fields.nameVariations ?? [])].map(textoDoCatalogo);
  const detalhes = [
    ...fields.groupMuscles,
    fields.equipment ?? '',
    fields.primaryEquipment ?? '',
    fields.secondaryEquipment ?? '',
  ].map(textoDoCatalogo);
  const comAFrase = ({ normalizado }: Texto) => normalizado.includes(busca.normalizado);
  if (nomes.some(comAFrase) || detalhes.some(comAFrase)) return true;

  const ultima = busca.palavras.at(-1);
  if (ultima === undefined) return false;
  const anteriores = busca.palavras.slice(0, -1).filter((palavra) => !LIGACOES.has(palavra));
  if (anteriores.length === 0 && LIGACOES.has(ultima)) return false;
  return nomes.some(({ palavras }) => {
    const tem = (buscada: string) => {
      const comeca = (palavra: string) => palavra.startsWith(buscada);
      return palavras.some(comeca) || detalhes.some((detalhe) => detalhe.palavras.some(comeca));
    };
    const temUltima = ultima.length > 1
      ? tem(ultima) : palavras.some((palavra) => palavra.startsWith(ultima) && !LIGACOES.has(palavra));
    return temUltima && anteriores.every(tem);
  });
}

type Nomes = Pick<ExerciseQueryFields, 'name'> & Partial<Pick<ExerciseQueryFields, 'nameVariations'>>;

const temAFrase = (query: string, { name, nameVariations }: Nomes) => {
  const { normalizado } = textoDaBusca(query);
  return [name, ...(nameVariations ?? [])].some((nome) => textoDoCatalogo(nome).normalizado.includes(normalizado));
};

/** Quem tem a frase digitada no nome (ou numa variação) vem antes de quem só tem as palavras dela. */
export function primeiroOsExatos<T>(query: string, itens: T[], nomes: (item: T) => Nomes): T[] {
  if (textoDaBusca(query).normalizado.length === 0) return itens;
  const exatos = new Set(itens.filter((item) => temAFrase(query, nomes(item))));
  return [...exatos, ...itens.filter((item) => !exatos.has(item))];
}

/** O mesmo para listas divididas por grupo muscular: o exato sobe dentro do grupo, e o grupo que o tem sobe na lista. */
export function gruposComExatosPrimeiro<K extends string, G extends Record<K, readonly unknown[]>>(
  query: string, grupos: G[], chave: K, nomes: (item: G[K][number]) => Nomes,
): G[] {
  if (textoDaBusca(query).normalizado.length === 0) return grupos;
  const temExato = (grupo: G) => grupo[chave].some((item) => temAFrase(query, nomes(item)));
  const ordenados = grupos.map((grupo) => ({ ...grupo, [chave]: primeiroOsExatos<G[K][number]>(query, [...grupo[chave]], nomes) }));
  return [...ordenados.filter(temExato), ...ordenados.filter((grupo) => !temExato(grupo))];
}
