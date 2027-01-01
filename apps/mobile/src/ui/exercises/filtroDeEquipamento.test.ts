import { describe, expect, it } from 'vitest';

import { chaveDeEquipamento, opcoesDeEquipamento } from './filtroDeEquipamento';

describe('filtro de equipamento', () => {
  it('grafias do mesmo equipamento viram uma opção só, com o texto mais usado', () => {
    expect(opcoesDeEquipamento(['Peso corporal', 'Peso Corporal', 'Peso Corporal', 'Halter', 'Haltere', 'Haltere', null, '']))
      .toEqual([{ chave: 'haltere', valor: 'Haltere' }, { chave: 'peso corporal', valor: 'Peso Corporal' }]);
  });

  it('ignora acento, caixa e espaço, inclusive no que o usuário digitou', () => {
    expect(chaveDeEquipamento(' MÁQUINA ')).toBe(chaveDeEquipamento('Maquina'));
    expect(chaveDeEquipamento('halteres')).toBe('haltere');
    expect(chaveDeEquipamento(null)).toBe('');
  });

  it('não junta equipamentos diferentes', () => {
    expect(chaveDeEquipamento('Cabo')).not.toBe(chaveDeEquipamento('Cabo/Polia'));
  });
});
