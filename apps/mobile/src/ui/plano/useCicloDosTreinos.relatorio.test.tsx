import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { Plano } from '../../domain/plano/entities/Plano';
import type { PlanoSemanal } from '../../domain/plano/repositories/PlanoSemanalRepository';

import type { PlanoCicloDependencies } from './hooks/usePlanoCicloController';
import { useCicloDosTreinos } from './useCicloDosTreinos';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), TextInput: host('TextInput'),
  ScrollView: host('ScrollView'), Modal: host('Modal'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('@react-native-community/datetimepicker', () => ({ default: host('DateTimePicker') }));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../shared/i18n', () => ({ useT: () => (key: string) => key, useLocale: () => 'pt-BR' }));

const SEMANA: PlanoSemanal = { seg: 't1', ter: null, qua: null, qui: null, sex: null, sab: null, dom: null };
const plano = (dataInicio: string | null): Plano => ({
  id: 'p', nome: 'Ciclo', dataInicio, blocoAplicadoId: 'a',
  blocos: [{ id: 'a', nome: 'Base', ordem: 0, objetivo: 'hipertrofia', semanas: 4, regra: 'dupla' }],
});

function deps(dataInicio: string | null, relatorio?: PlanoCicloDependencies['relatorioDoCiclo']): PlanoCicloDependencies {
  return {
    planoRepository: { getAtivo: async () => plano(dataInicio), getSemanaDoBloco: async () => SEMANA },
    aplicarBlocoDoDia: { execute: async () => null },
    salvarPlano: { execute: vi.fn() },
    setDiaDoBloco: { execute: vi.fn() },
    relatorioDoCiclo: relatorio,
  };
}

let abrirEditor: () => void = () => undefined;
function Aba({ dependencias }: { dependencias: PlanoCicloDependencies }) {
  const ciclo = useCicloDosTreinos(dependencias, () => undefined, true);
  abrirEditor = ciclo.abrirEditor;
  return <>{ciclo.renderEditor([{ id: 't1', name: 'Treino A' }])}</>;
}

async function montarComEditor(dependencias: PlanoCicloDependencies) {
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(<Aba dependencias={dependencias} />); });
  await act(async () => { abrirEditor(); });
  return r;
}
const por = (r: ReactTestRenderer, testID: string) => r.root.findAll((n) => typeof n.type === 'string' && n.props.testID === testID);
const modais = (r: ReactTestRenderer) => r.root.findAll((n) => (n.type as unknown) === 'Modal');

describe('useCicloDosTreinos: relatório do ciclo', () => {
  it('abre o relatório por cima do editor, que continua montado, e fecha de volta', async () => {
    const execute = vi.fn(async () => null);
    const r = await montarComEditor(deps('2026-11-02', { execute }));
    expect(por(r, 'abrir-relatorio')).toHaveLength(1);
    expect(modais(r)).toHaveLength(0);
    expect(execute).not.toHaveBeenCalled();

    await act(async () => { por(r, 'abrir-relatorio')[0].props.onPress(); });
    expect(modais(r)).toHaveLength(1);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(por(r, 'salvar-plano')).toHaveLength(1);

    await act(async () => { por(r, 'voltar-relatorio')[0].props.onPress(); });
    expect(modais(r)).toHaveLength(0);
    expect(por(r, 'salvar-plano')).toHaveLength(1);

    // O voltar do aparelho também fecha só o relatório.
    await act(async () => { por(r, 'abrir-relatorio')[0].props.onPress(); });
    await act(async () => { modais(r)[0].props.onRequestClose(); });
    expect(modais(r)).toHaveLength(0);
    expect(por(r, 'salvar-plano')).toHaveLength(1);
  });

  it('sair do editor com o relatório aberto fecha os dois', async () => {
    const r = await montarComEditor(deps('2026-11-02', { execute: async () => null }));
    await act(async () => { por(r, 'abrir-relatorio')[0].props.onPress(); });
    await act(async () => { por(r, 'voltar-plano')[0].props.onPress(); });
    expect(modais(r)).toHaveLength(0);
    expect(por(r, 'salvar-plano')).toHaveLength(0);

    await act(async () => { abrirEditor(); });
    expect(modais(r)).toHaveLength(0);
  });

  it('plano sem data de início salva, ou app sem o relatório, não mostra o atalho', async () => {
    const semData = await montarComEditor(deps(null, { execute: async () => null }));
    expect(por(semData, 'salvar-plano')).toHaveLength(1);
    expect(por(semData, 'abrir-relatorio')).toHaveLength(0);

    const semRelatorio = await montarComEditor(deps('2026-11-02'));
    expect(por(semRelatorio, 'abrir-relatorio')).toHaveLength(0);
  });
});
