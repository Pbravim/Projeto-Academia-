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

const palavras = (texto: string) => normalizeText(texto).split(/[^a-z0-9]+/).filter(Boolean);

/**
 * Casa a frase como digitada ou, sem ela, todas as palavras em qualquer ordem. Cada palavra vale do começo ("elev lat"),
 * e todas têm de estar no mesmo nome (o principal ou uma variação), somado ao grupo e ao equipamento.
 */
export function matchesExerciseQuery(query: string, fields: ExerciseQueryFields): boolean {
  const q = normalizeText(query);
  if (q.length === 0) return true;

  const nomes = [fields.name, ...(fields.nameVariations ?? [])];
  const detalhes = [
    ...fields.groupMuscles,
    fields.equipment ?? '',
    fields.primaryEquipment ?? '',
    fields.secondaryEquipment ?? '',
  ];
  if ([...nomes, ...detalhes].some((value) => normalizeText(value).includes(q))) return true;

  const buscadas = palavras(query).filter((palavra) => !LIGACOES.has(palavra));
  if (buscadas.length === 0) return false;
  const dosDetalhes = detalhes.flatMap(palavras);
  return nomes.some((nome) => {
    const candidatas = [...palavras(nome), ...dosDetalhes];
    return buscadas.every((buscada) => candidatas.some((candidata) => candidata.startsWith(buscada)));
  });
}

/** Para listas cortadas nos primeiros resultados: quem tem a frase digitada no nome vem antes de quem só tem as palavras. */
export function primeiroOsExatos<T>(query: string, itens: T[], nome: (item: T) => string): T[] {
  const q = normalizeText(query);
  if (q.length === 0) return itens;
  const exato = (item: T) => normalizeText(nome(item)).includes(q);
  return [...itens.filter(exato), ...itens.filter((item) => !exato(item))];
}
