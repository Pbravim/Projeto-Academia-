import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PerfilCorporal } from '../../domain/medidas/gorduraCorporal';
import { MedidaCorporal } from '../../domain/medidas/medidas';

import { MedidasCard, type MedidasDependencies } from './MedidasCard';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  TextInput: host('TextInput'),
  Modal: (props: { visible: boolean; children?: ReactNode }) => (props.visible ? createElement('Modal', null, props.children) : null),
  StyleSheet: { create: (s: unknown) => s },
  Platform: { OS: 'android' },
}));
vi.mock('@react-native-community/datetimepicker', () => ({ default: host('DateTimePicker') }));
vi.mock('../shared/LineChart', () => ({ LineChart: host('LineChart') }));
vi.mock('../shared/i18n', () => ({
  useT: () => (key: string, opcoes?: Record<string, unknown>) => (opcoes ? `${key}|${Object.values(opcoes).join(',')}` : key),
  useLocale: () => 'pt-BR',
}));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
const aba = vi.hoisted(() => ({ ativa: true }));
vi.mock('../shared/tabActivity', () => ({ useTabActive: () => aba.ativa }));

const AGORA = new Date(2026, 11, 30, 10);
let guardadas: MedidaCorporal[];
let perfil: PerfilCorporal | null;
let deps: MedidasDependencies;
let salvarPerfil: ReturnType<typeof vi.fn<(novo: PerfilCorporal) => Promise<void>>>;

beforeEach(() => {
  aba.ativa = true;
  guardadas = [];
  perfil = null;
  salvarPerfil = vi.fn(async (novo: PerfilCorporal) => { perfil = novo; });
  let proximo = 0;
  deps = {
    repository: {
      list: async () => [...guardadas].sort((a, b) => b.toPrimitives().dataRegistro.localeCompare(a.toPrimitives().dataRegistro)),
      save: async (medida) => { guardadas = [...guardadas.filter((m) => m.toPrimitives().id !== medida.toPrimitives().id), medida]; },
      delete: async (id) => { guardadas = guardadas.filter((m) => m.toPrimitives().id !== id); },
    },
    perfil: { ler: async () => perfil, salvar: salvarPerfil },
    idGenerator: () => `m${++proximo}`,
    now: () => AGORA,
    registrarErro: vi.fn(),
  };
});

const medida = (id: string, dia: number, valores: Record<string, number>) =>
  MedidaCorporal.create({ id, dataRegistro: new Date(2026, 11, dia, 10), valores });

async function montar(): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = TestRenderer.create(<MedidasCard dependencies={deps} />); });
  return renderer;
}
const por = (r: ReactTestRenderer, testID: string) => r.root.findAll((n) => typeof n.type === 'string' && n.props.testID === testID);
const tocar = async (r: ReactTestRenderer, testID: string) => { await act(async () => { por(r, testID)[0].props.onPress(); }); };
const digitar = async (r: ReactTestRenderer, testID: string, texto: string) => { await act(async () => { por(r, testID)[0].props.onChangeText(texto); }); };
const textos = (r: ReactTestRenderer) => r.root.findAll((n) => n.type === 'Text').map((n) => [n.props.children].flat().join(''));

describe('MedidasCard', () => {
  it('sem medições, convida a registrar', async () => {
    const r = await montar();
    expect(textos(r)).toContain('medidas.vazio');
    expect(por(r, 'medidas-salvar')).toHaveLength(0);
  });

  it('registra só o que foi preenchido e mostra no histórico', async () => {
    const r = await montar();
    await tocar(r, 'medidas-registrar');
    await digitar(r, 'medida-circ.cintura', '82,5');
    await digitar(r, 'medida-dobra.coxa', '18');
    await tocar(r, 'medidas-salvar');

    expect(guardadas.map((m) => m.toPrimitives().valores)).toEqual([{ 'circ.cintura': 82.5, 'dobra.coxa': 18 }]);
    expect(por(r, 'medidas-salvar')).toHaveLength(0);
    expect(por(r, 'medida-item-m1')).toHaveLength(1);
    expect(salvarPerfil).not.toHaveBeenCalled();
  });

  it('formulário vazio não salva e explica', async () => {
    const r = await montar();
    await tocar(r, 'medidas-registrar');
    await tocar(r, 'medidas-salvar');
    expect(guardadas).toEqual([]);
    expect(por(r, 'medidas-erro')[0].props.children).toContain('medidas.erro.vazia');
  });

  it('valor inválido aponta o campo e não salva', async () => {
    const r = await montar();
    await tocar(r, 'medidas-registrar');
    await digitar(r, 'medida-circ.cintura', 'abc');
    await tocar(r, 'medidas-salvar');
    expect(guardadas).toEqual([]);
    expect(por(r, 'medidas-erro')[0].props.children).toBe('medidas.erro.valorInvalido|medidas.circ.cintura');
  });

  it('com sexo e nascimento informados, guarda o perfil e mostra o percentual de gordura', async () => {
    const r = await montar();
    await tocar(r, 'medidas-registrar');
    for (const dobra of ['peito', 'abdomen', 'coxa']) await digitar(r, `medida-dobra.${dobra}`, '20');
    await tocar(r, 'medidas-sexo-masculino');
    await digitar(r, 'medidas-nascimento', '15061996');
    await tocar(r, 'medidas-salvar');

    expect(salvarPerfil).toHaveBeenCalledWith({ sexo: 'masculino', nascimento: '1996-06-15' });
    expect(por(r, 'medidas-gordura')[0].props.children).toBe('17,9%');
  });

  it('data de nascimento inválida impede salvar', async () => {
    const r = await montar();
    await tocar(r, 'medidas-registrar');
    await digitar(r, 'medida-circ.cintura', '80');
    await digitar(r, 'medidas-nascimento', '31021996');
    await tocar(r, 'medidas-salvar');
    expect(guardadas).toEqual([]);
    expect(por(r, 'medidas-erro')[0].props.children).toBe('medidas.erro.nascimentoInvalido');
  });

  it('sem perfil, a medição é salva e o cartão diz o que falta para o percentual', async () => {
    guardadas = [medida('a', 10, { 'dobra.peito': 20, 'dobra.abdomen': 20, 'dobra.coxa': 20 })];
    const r = await montar();
    expect(por(r, 'medidas-gordura')[0].props.children).toBe('medidas.semGordura');
    expect(textos(r)).toContain('medidas.faltaPerfil');
  });

  it('o gráfico troca de medida ao tocar em outra série', async () => {
    guardadas = [medida('a', 10, { 'circ.cintura': 84, 'circ.quadril': 100 }), medida('b', 20, { 'circ.cintura': 82, 'circ.quadril': 99 })];
    const r = await montar();
    const pontos = () => r.root.findAll((n) => n.type === 'LineChart')[0].props.points.map((p: { value: number }) => p.value);
    expect(pontos()).toEqual([84, 82]);
    await tocar(r, 'medidas-serie-circ.quadril');
    expect(pontos()).toEqual([100, 99]);
  });

  it('editar abre o formulário preenchido e grava na mesma medição', async () => {
    guardadas = [medida('a', 10, { 'circ.cintura': 84.5 })];
    const r = await montar();
    await tocar(r, 'medida-editar-a');
    expect(por(r, 'medida-circ.cintura')[0].props.value).toBe('84,5');
    await digitar(r, 'medida-circ.cintura', '83');
    await tocar(r, 'medidas-salvar');
    expect(guardadas.map((m) => m.toPrimitives())).toMatchObject([{ id: 'a', valores: { 'circ.cintura': 83 } }]);
  });

  it('excluir pede confirmação antes de apagar', async () => {
    guardadas = [medida('a', 10, { 'circ.cintura': 84 })];
    const r = await montar();
    await tocar(r, 'medida-excluir-a');
    expect(guardadas).toHaveLength(1);
    const dialogo = r.root.findAll((n) => typeof n.type !== 'string' && n.props.destructive === true)[0];
    await act(async () => { dialogo.props.onConfirm(); });
    expect(guardadas).toEqual([]);
    expect(por(r, 'medida-item-a')).toHaveLength(0);
  });

  it('só sexo ou só nascimento: avisa em vez de descartar calado', async () => {
    const r = await montar();
    await tocar(r, 'medidas-registrar');
    await digitar(r, 'medida-circ.cintura', '80');
    await tocar(r, 'medidas-sexo-feminino');
    await tocar(r, 'medidas-salvar');
    expect(guardadas).toEqual([]);
    expect(por(r, 'medidas-erro')[0].props.children).toBe('medidas.erro.perfilIncompleto');

    // Tocar de novo no sexo desmarca; sem os dois, salva só a medida.
    await tocar(r, 'medidas-sexo-feminino');
    await tocar(r, 'medidas-salvar');
    expect(guardadas).toHaveLength(1);
    expect(salvarPerfil).not.toHaveBeenCalled();
  });

  it('ao voltar para a aba, mostra o que o backup trouxe nesse meio-tempo', async () => {
    const r = await montar();
    expect(por(r, 'medida-item-a')).toHaveLength(0);

    aba.ativa = false;
    await act(async () => { r.update(<MedidasCard dependencies={deps} />); });
    guardadas = [medida('a', 10, { 'circ.cintura': 84 })];
    aba.ativa = true;
    await act(async () => { r.update(<MedidasCard dependencies={deps} />); });
    expect(por(r, 'medida-item-a')).toHaveLength(1);
  });

  it('cancelar fecha o formulário sem salvar', async () => {
    const r = await montar();
    await tocar(r, 'medidas-registrar');
    await digitar(r, 'medida-circ.cintura', '80');
    await tocar(r, 'medidas-cancelar');
    expect(guardadas).toEqual([]);
    expect(por(r, 'medidas-salvar')).toHaveLength(0);
  });
});
