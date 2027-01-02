import { describe, expect, it } from 'vitest';

import manifesto from './_manifest.json';
import reabilitacao from './reabilitacao_ombro_cotovelo.json';

/**
 * #309: "Haltere" em todo o app. Renomear exercício de seed só chega a quem já tem o catálogo
 * se a versão do arquivo subir, e o nome antigo precisa continuar como sinônimo para a
 * importação de treino por nome (docs/exercises/catalog-maintenance.md §14).
 */

const RENOMEADOS = [
  ['Rotacao Externa Deitado de Lado com Haltere', 'Rotacao Externa Deitado de Lado com Halter'],
  ['Rotacao Externa Prona a 90 graus com Haltere', 'Rotacao Externa Prona a 90 graus com Halter'],
] as const;

describe('Haltere nos nomes do catálogo (#309)', () => {
  it.each(RENOMEADOS)('"%s" guarda o nome antigo como sinônimo', (novo, antigo) => {
    const exercicio = reabilitacao.exercises.find((e) => e.name === novo);

    expect(exercicio).toBeDefined();
    expect(exercicio?.name_variations).toContain(antigo);
  });

  it('nenhum nome de exercício do arquivo termina em "com Halter"', () => {
    expect(reabilitacao.exercises.filter((e) => /\bHalter$/.test(e.name))).toEqual([]);
  });

  it('a versão do arquivo subiu junto com a renomeação, no seed e no manifesto', () => {
    expect(reabilitacao.catalog_version).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(manifesto)).toContain('"reabilitacao_ombro_cotovelo":{"status":"complete"');
    expect(catalogVersionNoManifesto()).toBe(reabilitacao.catalog_version);
  });
});

function catalogVersionNoManifesto(): number | undefined {
  const texto = JSON.stringify(manifesto);
  const inicio = texto.indexOf('"reabilitacao_ombro_cotovelo":{"status"');
  const achado = /"catalog_version":(\d+)/.exec(texto.slice(inicio));
  return achado ? Number(achado[1]) : undefined;
}
