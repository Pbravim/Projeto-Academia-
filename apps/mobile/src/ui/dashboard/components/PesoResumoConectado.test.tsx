import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { ListRegistrosPesoUseCase } from '../../../application/peso/use-cases/ListRegistrosPesoUseCase';
import { RegistroPeso } from '../../../domain/peso/entities/RegistroPeso';
import { InMemoryRegistroPesoRepository } from '../../../infrastructure/peso/InMemoryRegistroPesoRepository';
import { TabActivityContext } from '../../shared/tabActivity';

import { PesoResumoConectado } from './PesoResumoConectado';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key, useLocale: () => 'pt-BR' }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));

const ontem = new Date(Date.now() - 24 * 60 * 60 * 1000);

describe('PesoResumoConectado', () => {
  it('carrega pelo use case real quando a aba fica visível e abre o peso ao tocar', async () => {
    const repository = new InMemoryRegistroPesoRepository();
    await repository.save(RegistroPeso.create({ id: 'a', pesoKg: 80, dataRegistro: ontem }));
    const dependencies = { listRegistrosPeso: new ListRegistrosPesoUseCase(repository), logger: { info: vi.fn(), error: vi.fn() } };
    const onPress = vi.fn();
    const arvore = (ativa: boolean) => createElement(
      TabActivityContext.Provider, { value: ativa }, createElement(PesoResumoConectado, { dependencies, onPress }),
    );

    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(arvore(false)); });
    expect(renderer.root.findAllByType('Pressable')).toHaveLength(0); // aba oculta: não lê o banco nem mostra nada

    await act(async () => { renderer.update(arvore(true)); });
    expect(renderer.root.findAllByType('Text').map((n) => n.props.children)).toContain('80 kg');
    await act(async () => { renderer.root.findByType('Pressable').props.onPress(); });
    expect(onPress).toHaveBeenCalledTimes(1);

    // peso novo registrado no Perfil aparece ao voltar para a aba
    await repository.save(RegistroPeso.create({ id: 'b', pesoKg: 79, dataRegistro: new Date(Date.now() - 60_000) }));
    await act(async () => { renderer.update(arvore(false)); });
    await act(async () => { renderer.update(arvore(true)); });
    expect(renderer.root.findAllByType('Text').map((n) => n.props.children)).toContain('79 kg');
  });
});
