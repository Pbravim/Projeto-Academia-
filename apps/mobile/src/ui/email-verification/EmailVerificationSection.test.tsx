import type { EmailVerificationStatusDto } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EmailVerificationApiClient } from '../../infrastructure/auth/EmailVerificationApiClient';

import { EmailVerificationSection } from './EmailVerificationSection';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));
vi.mock('react-native', () => ({
  View: host('View'),
  Text: host('Text'),
  TextInput: host('TextInput'),
  Pressable: host('Pressable'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_, name) => String(name) }) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));

const baseUrl = 'https://academia.example.test/api/v1';
const path = `${baseUrl}/account/email-verification`;
const email = 'atual@example.test';
const code = 'abcd'.repeat(6);

function status(state: EmailVerificationStatusDto['state'], retryAt: string | null = null): EmailVerificationStatusDto {
  return { email, state, retryAt };
}

function json(body: unknown) {
  return new Response(JSON.stringify(body));
}

describe('EmailVerificationSection', () => {
  let renderer: ReactTestRenderer;

  async function render(fetchFn: typeof fetch) {
    const actions = new EmailVerificationApiClient(baseUrl, async () => 'test-token', fetchFn);
    await act(async () => {
      renderer = TestRenderer.create(<EmailVerificationSection accountEmail="anterior@example.test" actions={actions} />);
    });
  }

  function texts() { return renderer.root.findAllByType('Text').map((node) => node.props.children); }

  function button(label: string) {
    const node = renderer.root.findAllByType('Pressable').find((pressable) =>
      pressable.findAllByType('Text').some((text) => text.props.children === label),
    );
    expect(node).toBeDefined();
    return node!;
  }

  async function press(label: string) {
    const { disabled, onPress } = button(label).props;
    expect(disabled).toBe(false);
    await act(async () => { onPress(); });
  }

  afterEach(async () => {
    await act(async () => { renderer?.unmount(); });
    vi.useRealTimers();
  });

  it('consults the server, requests a code, accepts paste and shows confirmation', async () => {
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json(status('unverified')))
      .mockResolvedValueOnce(json(status('sent', new Date(Date.now() + 60_000).toISOString())))
      .mockResolvedValueOnce(json({ result: 'invalid-code', status: status('sent') }))
      .mockResolvedValueOnce(json({ result: 'confirmed', status: status('verified') }));
    await render(fetchFn);
    expect(texts()).toContain(email);
    expect(texts()).not.toContain('anterior@example.test');
    expect(texts()).toContain('E-mail não confirmado');
    expect(fetchFn).toHaveBeenNthCalledWith(1, path, expect.objectContaining({
      method: 'GET', headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
    }));

    await press('Enviar código');
    expect(fetchFn).toHaveBeenNthCalledWith(2, `${path}/request`, expect.objectContaining({ method: 'POST' }));
    expect(button('Reenviar código').props.disabled).toBe(true);
    expect(button('Confirmar e-mail').props.disabled).toBe(true);

    const input = renderer.root.findByType('TextInput');
    expect(input.props).toMatchObject({ accessibilityLabel: 'Código de confirmação', autoComplete: 'one-time-code' });
    await act(async () => { input.props.onChangeText(`  ${code}  `); });
    await press('Confirmar e-mail');
    expect(fetchFn).toHaveBeenNthCalledWith(3, `${path}/confirm`, expect.objectContaining({ method: 'POST', body: JSON.stringify({ code }) }));
    expect(texts()).toContain('Código incorreto. Confira o código mais recente e tente novamente.');
    expect(input.props.value).toBe(`  ${code}  `);

    await press('Confirmar e-mail');
    expect(texts()).toContain('E-mail confirmado');
    expect(renderer.root.findAllByType('TextInput')).toHaveLength(0);
    expect(renderer.root.findAllByType('Pressable')).toHaveLength(0);
  });

  it('reports delivery failure and allows a new code after the cooldown', async () => {
    vi.useFakeTimers();
    const retryAt = new Date(Date.now() + 60_000).toISOString();
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json(status('unverified')))
      .mockResolvedValueOnce(json(status('delivery-failed', retryAt)))
      .mockResolvedValueOnce(json(status('sent')));
    await render(fetchFn);
    await press('Enviar código');
    expect(texts()).toContain('Não foi possível enviar o código. Tente reenviar em instantes.');
    expect(button('Reenviar código').props.disabled).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    await press('Reenviar código');
    expect(texts()).toContain('Confira sua caixa de entrada e cole o código recebido.');
  });

  it('retries an unavailable status and reports a network error on the send action', async () => {
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(json(status('unverified')))
      .mockRejectedValueOnce(new Error('Offline'));
    await render(fetchFn);
    expect(texts()).toContain('Não foi possível consultar a confirmação agora.');
    await press('Consultar novamente');
    await press('Enviar código');
    expect(texts()).toContain('Não foi possível concluir a solicitação. Tente novamente.');
    expect(button('Enviar código').props.disabled).toBe(false);
  });
});
