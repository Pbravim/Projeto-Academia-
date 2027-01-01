import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

import { PecasDivulgacaoAcompanhamento,type PecasDivulgacaoClient } from './PecasDivulgacaoAcompanhamento';

/** #273: "Peças para minha aprovação" não dizia ao aluno do que se tratava. */

const host = vi.hoisted(
  () => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  Pressable: host('Pressable'), StyleSheet: { create: (s: unknown) => s }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('expo-file-system', () => ({ File: class {}, Paths: {} }));
vi.mock('expo-sharing', () => ({}));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));

const textos = async (papel: 'aluno' | 'personal') => {
  const listar = vi.fn();
  let r!: ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(<PecasDivulgacaoAcompanhamento api={{ listarPecasDivulgacao: listar } as unknown as PecasDivulgacaoClient} papel={papel} />);
  });
  expect(listar).not.toHaveBeenCalled();
  return r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join('')).join(' ');
};

it('antes de abrir, o aluno lê que é divulgação do personal e que nada sai sem a aprovação dele', async () => {
  const visto = await textos('aluno');
  expect(visto).toMatch(/divulgação/);
  expect(visto).toMatch(/sem a sua aprovação/);
});

it('o personal já tem "divulgação" no botão e não recebe a explicação do aluno', async () => {
  expect(await textos('personal')).toBe('Abrir · Minhas peças de divulgação');
});
