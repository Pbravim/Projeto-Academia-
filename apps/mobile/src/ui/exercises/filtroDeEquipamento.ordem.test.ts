import { expect, it } from 'vitest';

import { opcoesDeEquipamento } from './filtroDeEquipamento';

/** #273 B6: em ordem alfabética o filtro começava em "Air bike", que quase ninguém procura. */
it('os equipamentos mais usados no catálogo vêm primeiro; empate, em ordem alfabética', () => {
  const catalogo = ['Air bike', 'Barra', 'Barra', 'Halter', 'Haltere', 'Halteres', 'Corda', null];
  expect(opcoesDeEquipamento(catalogo).map((o) => o.chave)).toEqual(['haltere', 'barra', 'air bike', 'corda']);
});
