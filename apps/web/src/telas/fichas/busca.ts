import type { ExercicioDoCatalogo } from '../../api/prescricoes';

export const RESULTADOS_VISIVEIS = 30;

const semAcento = (texto: string) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export function filtrarCatalogo(catalogo: ExercicioDoCatalogo[], nome: string, grupo: string): ExercicioDoCatalogo[] {
  const termo = semAcento(nome);
  return catalogo.filter((item) => (!grupo || item.grupos.includes(grupo)) && semAcento(item.nome).includes(termo));
}

export const gruposDoCatalogo = (catalogo: ExercicioDoCatalogo[]): string[] =>
  [...new Set(catalogo.flatMap((item) => item.grupos))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
