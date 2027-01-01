import { describe, expect, it } from 'vitest';

import type { ContaAtual } from '../../api/cliente';
import { ErroDaApi } from '../../api/cliente';
import { areasDoPainel } from '../Painel';

import { Consulta } from './consulta';
import { linhaDeRegistro, medidasDaAvaliacao, numeroDoRelatorio } from './formato';

const conta = (permissoes: Partial<ContaAtual['permissoes']>, papel: ContaAtual['papel'] = 'usuario'): ContaAtual => ({
  id: 'u1', email: 'a@b.c', name: null, papel, permissoes: { revisarCadastros: false, administrarPiloto: false, ...permissoes },
});

describe('painel do personal — ajustes da revisão', () => {
  it('a carga aparece como foi registrada; o relatório do ciclo arredonda a uma casa', () => {
    expect(linhaDeRegistro({ repeticoes: 8, cargaKg: 22.25, duracaoSegundos: null })).toBe('8 reps · 22,25 kg');
    expect(linhaDeRegistro({ repeticoes: null, cargaKg: 1.25, duracaoSegundos: null })).toBe('1,25 kg');
    expect(numeroDoRelatorio(22.25)).toMatch(/^22,[23]$/);
  });

  it('teste com resultado em texto não aparece; com número, aparece', () => {
    const linhas = medidasDaAvaliacao({
      testes: [
        { nome: 'Flexões', resultado: '32', unidade: 'reps' },
        { nome: 'Cooper', resultado: ' 2,4 ', unidade: 'km' },
        { nome: 'Agachamento', resultado: 'parou por dor no joelho', unidade: '' },
      ],
    } as never);
    expect(linhas).toEqual([{ nome: 'Flexões', valor: '32 reps' }, { nome: 'Cooper', valor: '2,4 km' }]);
  });

  it('quem é só personal vê só a área de alunos; quem também é da equipe vê todas', () => {
    expect(areasDoPainel(conta({ acompanharAlunos: true })).map((a) => a.tela)).toEqual(['alunos']);
    expect(areasDoPainel(conta({ acompanharAlunos: true, administrarPiloto: true })).map((a) => a.tela)).toEqual(['cadastros', 'piloto', 'alunos']);
    expect(areasDoPainel(conta({ acompanharAlunos: true }, 'administrador')).map((a) => a.tela)).toEqual(['cadastros', 'piloto', 'alunos']);
  });

  it('acesso recusado ao pedir mais tira da tela o que já tinha vindo; falha de rede mantém', async () => {
    const consulta = new Consulta(async () => ['a']);
    await consulta.carregar();
    await consulta.mais(async () => { throw new ErroDaApi(0, 'sem rede'); });
    expect(consulta.estado.dados).toEqual(['a']);
    await consulta.mais(async () => { throw new ErroDaApi(403, 'A API respondeu 403.'); });
    expect(consulta.estado.dados).toBeNull();
    expect(consulta.estado.falha).toBeTruthy();
  });
});
