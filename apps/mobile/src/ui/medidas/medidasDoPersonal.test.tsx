import type { Avaliacao } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { MedidaCorporal } from '../../domain/medidas/medidas';

import { MedidasCard, type MedidasDependencies } from './MedidasCard';
import { instanteDoDia, medidasDoPersonal, pesosDoPersonal } from './medidasDoPersonal';
import { buildMedidasViewModel } from './medidasModel';

const host = vi.hoisted(() => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode));
vi.mock('expo-sqlite', () => ({}));
vi.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'pt-BR' }] }));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), ScrollView: host('ScrollView'), TextInput: host('TextInput'),
  Modal: (props: { visible: boolean; children?: ReactNode }) => (props.visible ? createElement('Modal', null, props.children) : null),
  StyleSheet: { create: (s: unknown) => s }, Platform: { OS: 'android' },
}));
vi.mock('@react-native-community/datetimepicker', () => ({ default: host('DateTimePicker') }));
vi.mock('../shared/LineChart', () => ({ LineChart: host('LineChart') }));
vi.mock('../shared/i18n', () => ({
  useT: () => (key: string, opcoes?: Record<string, unknown>) => (opcoes ? `${key}|${Object.values(opcoes).join(',')}` : key),
  useLocale: () => 'pt-BR',
}));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../shared/tabActivity', () => ({ useTabActive: () => true }));

const base: Avaliacao = { id: 'a1', vinculoId: 'v', data: '2026-12-10', publicadaEm: '2026-12-10T10:00:00Z', revisao: 1 };
const completa: Avaliacao = {
  ...base, pesoKg: 80.5, gordura: { percentual: 17.4, protocolo: 'jp7' }, composicao: { dobrasMm: { peito: 12, coxa: 20 } },
  circunferencias: [
    { nome: ' CINTURA ', valorCm: 82 }, { nome: 'braco direito', valorCm: 35 }, { nome: 'Left thigh', valorCm: 57 },
    { nome: 'Punho', valorCm: 17 }, { nome: 'cintura', valorCm: 99 },
  ],
};

describe('medidasDoPersonal', () => {
  it('usa as chaves do registro do aluno: dobras diretas e circunferências pelo nome da região, em qualquer idioma', () => {
    expect(medidasDoPersonal([completa])).toEqual([{
      id: 'avaliacao:a1', dataRegistro: instanteDoDia('2026-12-10'), gordura: { percentual: 17.4, protocolo: 'jp7' },
      // "Punho" não é uma região do app; a segunda "cintura" não substitui a primeira.
      valores: { 'circ.cintura': 82, 'circ.braco_d': 35, 'circ.coxa_e': 57, 'dobra.peito': 12, 'dobra.coxa': 20 },
    }]);
  });

  it('avaliação sem medida conhecida nem gordura fica de fora; só com gordura entra', () => {
    expect(medidasDoPersonal([{ ...base, pesoKg: 80, circunferencias: [{ nome: 'Punho', valorCm: 17 }] }])).toEqual([]);
    expect(medidasDoPersonal([{ ...base, gordura: { percentual: 20, protocolo: 'jp3' } }])).toHaveLength(1);
  });

  it('o dia da avaliação é o mesmo dia no relógio do aparelho', () => {
    const instante = new Date(instanteDoDia('2026-12-10'));
    expect([instante.getFullYear(), instante.getMonth(), instante.getDate(), instante.getHours()]).toEqual([2026, 11, 10, 12]);
  });

  it('avaliação datada depois de hoje não entra em medidas nem em pesos', () => {
    const hoje = new Date(2026, 11, 9, 23);
    expect(medidasDoPersonal([completa], hoje)).toEqual([]);
    expect(pesosDoPersonal([completa], hoje)).toEqual([]);
    expect(pesosDoPersonal([completa], new Date(2026, 11, 10, 0))).toHaveLength(1);
  });

  it('pesos: só das avaliações que têm peso', () => {
    expect(pesosDoPersonal([completa, base])).toEqual([{ id: 'avaliacao:a1', dataRegistro: instanteDoDia('2026-12-10'), pesoKg: 80.5 }]);
  });
});

describe('medidas do aluno com as avaliações do personal', () => {
  const propria = MedidaCorporal.create({ id: 'm1', dataRegistro: new Date(2026, 11, 5, 10), valores: { 'circ.cintura': 84 }, agora: new Date(2026, 11, 30) }).toPrimitives();

  it('o gráfico junta as duas fontes em ordem de data e o histórico marca a linha do personal', () => {
    const vm = buildMedidasViewModel([propria], null, 'pt-BR', 'circ.cintura', medidasDoPersonal([completa]));
    expect(vm.pontos.map((p) => p.value)).toEqual([84, 82]);
    expect(vm.historico.map((h) => [h.id, h.doPersonal ?? false, h.quantidade, h.gordura])).toEqual([
      ['avaliacao:a1', true, 5, '17,4%'], ['m1', false, 1, null],
    ]);
    // O percentual vem pronto da avaliação: aparece mesmo sem o perfil do aluno.
    expect(vm.series.map((s) => s.chave)).toEqual(['gordura', 'circ.cintura', 'circ.braco_d', 'circ.coxa_e', 'dobra.peito', 'dobra.coxa']);
    expect(vm.ultima).toMatchObject({ gordura: '17,4%', protocolo: 'jp7' });
  });

  it('só com avaliações do personal o cartão deixa de estar vazio; sem elas nada muda', () => {
    expect(buildMedidasViewModel([], null, 'pt-BR', null, medidasDoPersonal([completa])).vazio).toBe(false);
    expect(buildMedidasViewModel([propria], null, 'pt-BR', null, [])).toEqual(buildMedidasViewModel([propria], null, 'pt-BR', null));
  });

  async function montar(deps: Partial<MedidasDependencies>): Promise<ReactTestRenderer> {
    const guardada = MedidaCorporal.create({ id: 'm1', dataRegistro: new Date(2026, 11, 5, 10), valores: { 'circ.cintura': 84 }, agora: new Date(2026, 11, 30) });
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<MedidasCard dependencies={{
        repository: { list: async () => [guardada], save: async () => undefined, delete: async () => undefined },
        perfil: { ler: async () => null, salvar: async () => undefined },
        idGenerator: () => 'novo', now: () => new Date(2026, 11, 30, 10), registrarErro: vi.fn(), ...deps,
      }} />);
    });
    return renderer;
  }
  const por = (r: ReactTestRenderer, testID: string) => r.root.findAll((n) => typeof n.type === 'string' && n.props.testID === testID);
  const textos = (r: ReactTestRenderer) => r.root.findAll((n) => n.type === 'Text').map((n) => [n.props.children].flat().join(''));

  it('no cartão, a linha do personal aparece marcada e sem editar nem excluir', async () => {
    const r = await montar({ doPersonal: async () => medidasDoPersonal([completa]) });
    expect(por(r, 'medida-item-avaliacao:a1')).toHaveLength(1);
    expect(textos(r)).toContain('medidas.doPersonal');
    expect(por(r, 'medida-editar-avaliacao:a1')).toHaveLength(0);
    expect(por(r, 'medida-excluir-avaliacao:a1')).toHaveLength(0);
    expect(por(r, 'medida-editar-m1')).toHaveLength(1);
    expect(por(r, 'medidas-gordura')[0].props.children).toBe('17,4%');
  });

  it('troca de conta limpa as linhas do personal e relê; resposta atrasada da conta anterior não entra', async () => {
    let avisar = () => undefined as void;
    const entregas: ((medidas: ReturnType<typeof medidasDoPersonal>) => void)[] = [];
    const r = await montar({
      aoMudarConta: (ouvinte) => { avisar = ouvinte; return () => undefined; },
      doPersonal: () => new Promise((resolve) => { entregas.push(resolve); }),
    });
    await act(async () => { avisar(); });
    // A primeira consulta (conta anterior) responde só agora: é descartada.
    await act(async () => { entregas[0](medidasDoPersonal([completa])); });
    expect(por(r, 'medida-item-avaliacao:a1')).toHaveLength(0);
    await act(async () => { entregas[1](medidasDoPersonal([{ ...completa, id: 'outra' }])); });
    expect(por(r, 'medida-item-avaliacao:outra')).toHaveLength(1);
  });

  it('salvar uma medição não espera a consulta das avaliações', async () => {
    const r = await montar({ doPersonal: () => new Promise(() => undefined) });
    await act(async () => { por(r, 'medidas-registrar')[0].props.onPress(); });
    await act(async () => { por(r, 'medida-circ.cintura')[0].props.onChangeText('80'); });
    await act(async () => { await por(r, 'medidas-salvar')[0].props.onPress(); });
    expect(por(r, 'medidas-salvar')).toHaveLength(0);
    await act(async () => { por(r, 'medidas-registrar')[0].props.onPress(); });
    expect(por(r, 'medida-circ.cintura')[0].props.editable).toBe(true);
  });

  it('se as avaliações não carregam, o registro do aluno aparece igual e o erro é registrado', async () => {
    const registrarErro = vi.fn();
    const r = await montar({ registrarErro, doPersonal: async () => { throw new Error('sem rede'); } });
    expect(por(r, 'medida-item-m1')).toHaveLength(1);
    expect(textos(r)).not.toContain('medidas.doPersonal');
    expect(registrarErro).toHaveBeenCalledWith('medidas.doPersonal', expect.any(Error));
  });
});
