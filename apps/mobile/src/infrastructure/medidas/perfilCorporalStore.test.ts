import { describe, expect, it } from 'vitest';

import { criarPerfilCorporalStore } from './perfilCorporalStore';

function memoria(inicial: Record<string, string> = {}) {
  const dados = new Map(Object.entries(inicial));
  return { getItem: async (k: string) => dados.get(k) ?? null, setItem: async (k: string, v: string) => { dados.set(k, v); } };
}

describe('perfil corporal no aparelho', () => {
  it('sem nada guardado, não há perfil', async () => {
    expect(await criarPerfilCorporalStore(memoria()).ler()).toBeNull();
  });

  it('guarda e lê sexo e data de nascimento', async () => {
    const store = criarPerfilCorporalStore(memoria());
    await store.salvar({ sexo: 'feminino', nascimento: '1990-03-02' });
    expect(await store.ler()).toEqual({ sexo: 'feminino', nascimento: '1990-03-02' });
  });

  it('dado incompleto ou estranho conta como ausente', async () => {
    expect(await criarPerfilCorporalStore(memoria({ 'perfil.sexo': 'masculino' })).ler()).toBeNull();
    expect(await criarPerfilCorporalStore(memoria({ 'perfil.sexo': 'x', 'perfil.nascimento': '1990-03-02' })).ler()).toBeNull();
    expect(await criarPerfilCorporalStore(memoria({ 'perfil.sexo': 'masculino', 'perfil.nascimento': '02/03/1990' })).ler()).toBeNull();
  });
});
