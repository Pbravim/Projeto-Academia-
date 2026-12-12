import type { PaginaSessoesCompartilhadas } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { VinculoAcompanhamentoApi } from '../../infrastructure/vinculos-acompanhamento/VinculoAcompanhamentoApi';

import { CompartilhamentoSessoesVinculo } from './CompartilhamentoSessoesVinculo';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));
const network = vi.hoisted(() => ({ listener: undefined as ((value: { isConnected?: boolean; isInternetReachable?: boolean }) => void) | undefined }));
const app = vi.hoisted(() => ({ listener: undefined as ((value: string) => void) | undefined }));

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'),
  AppState: { currentState: 'active', addEventListener: (_: string, listener: (value: string) => void) => {
    app.listener = listener; return { remove: vi.fn() };
  } },
  Platform: { OS: 'ios' }, StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 },
}));
vi.mock('expo-network', () => ({
  getNetworkStateAsync: vi.fn(async () => ({ isConnected: true, isInternetReachable: true })),
  addNetworkStateListener: (listener: typeof network.listener) => {
    network.listener = listener!; return { remove: vi.fn() };
  },
}));
vi.mock('@react-native-community/datetimepicker', () => ({ default: host('DateTimePicker') }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({ textPrimary: '#111111', textSecondary: '#555555', cardAlt: '#eeeeee', cardBorder: '#cccccc', error: '#aa0000', pressedOpacity: 0.7 }) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));

const pagina = (id: string): PaginaSessoesCompartilhadas => ({
  autorizado: true, periodo: { inicio: '2026-03-01', fim: '2026-03-31', fuso: 'America/Sao_Paulo', revogadoEm: null }, retorno: null,
  sessoes: [{ id, concluidaEm: '2026-03-02T15:00:00Z', nomeFicha: `Ficha ${id}`, exercicios: [{ exercicioId: 'agacho', nome: 'Agachamento' }],
    registros: [{ exercicioId: 'agacho', repeticoes: 10, cargaKg: 30, duracaoSegundos: null }] }], proximoCursor: null,
});

let renderer: ReactTestRenderer | undefined;

afterEach(async () => {
  await act(async () => renderer?.unmount()); renderer = undefined;
  network.listener = undefined; app.listener = undefined;
});

function text() { return renderer!.root.findAllByType('Text').flatMap((node) => node.props.children); }
function button(label: string) {
  return renderer!.root.findAllByType('Pressable').find((node) =>
    node.findAllByType('Text').some((child) => child.props.children === label));
}

describe('CompartilhamentoSessoesVinculo', () => {
  it('apaga dados ao perder conexão, ignora resposta atrasada e consulta de novo ao reconectar', async () => {
    let finish!: (value: PaginaSessoesCompartilhadas) => void;
    const api = { listarSessoesCompartilhadas: vi.fn()
      .mockImplementationOnce(() => new Promise<PaginaSessoesCompartilhadas>((resolve) => { finish = resolve; }))
      .mockResolvedValue(pagina('nova')) } as unknown as VinculoAcompanhamentoApi;
    await act(async () => { renderer = TestRenderer.create(<CompartilhamentoSessoesVinculo api={api} vinculoId="vinculo-1" nome="Ana" papel="personal" />); await Promise.resolve(); });
    expect(api.listarSessoesCompartilhadas).toHaveBeenCalledWith('vinculo-1', undefined);
    await act(async () => { network.listener?.({ isConnected: false, isInternetReachable: false }); });
    await act(async () => { finish(pagina('atrasada')); await Promise.resolve(); });
    expect(text()).toContain('Sem conexão. Os dados compartilhados foram removidos desta tela.');
    expect(text()).not.toContain('Ficha atrasada');
    await act(async () => { network.listener?.({ isConnected: true, isInternetReachable: true }); await Promise.resolve(); });
    expect(text()).toContain('Ficha nova');
    expect(api.listarSessoesCompartilhadas).toHaveBeenCalledTimes(2);
  });

  it('remove imediatamente os resultados quando muda o escopo do vínculo', async () => {
    let finish!: (value: PaginaSessoesCompartilhadas) => void;
    const api = { listarSessoesCompartilhadas: vi.fn((vinculoId: string) => vinculoId === 'vinculo-1'
      ? new Promise<PaginaSessoesCompartilhadas>((resolve) => { finish = resolve; })
      : Promise.resolve(pagina('nova'))) } as unknown as VinculoAcompanhamentoApi;
    await act(async () => { renderer = TestRenderer.create(<CompartilhamentoSessoesVinculo api={api} vinculoId="vinculo-1" nome="Ana" papel="personal" />); await Promise.resolve(); });
    await act(async () => { finish(pagina('anterior')); await Promise.resolve(); });
    expect(text()).toContain('Ficha anterior');
    await act(async () => { renderer!.update(<CompartilhamentoSessoesVinculo api={api} vinculoId="vinculo-2" nome="Bia" papel="personal" />); await Promise.resolve(); });
    expect(api.listarSessoesCompartilhadas).toHaveBeenLastCalledWith('vinculo-2', undefined);
    expect(text()).not.toContain('Ficha anterior');
    await act(async () => { finish(pagina('atrasada')); await Promise.resolve(); });
    expect(text()).not.toContain('Ficha atrasada');
  });

  it('remove resultados atuais quando uma recarga falha por perda de acesso', async () => {
    const api = { listarSessoesCompartilhadas: vi.fn().mockResolvedValueOnce(pagina('protegida')).mockRejectedValueOnce(new Error('403')) } as unknown as VinculoAcompanhamentoApi;
    await act(async () => { renderer = TestRenderer.create(<CompartilhamentoSessoesVinculo api={api} vinculoId="vinculo-1" nome="Ana" papel="personal" />); await Promise.resolve(); });
    expect(text()).toContain('Ficha protegida');
    await act(async () => { button('Atualizar lista')!.props.onPress(); await Promise.resolve(); });
    expect(text()).not.toContain('Ficha protegida');
    expect(text()).toContain('A autorização ou o vínculo não estão mais ativos. Os resultados foram removidos.');
  });

  it('confirma a concessão e pede confirmação antes de revogar no cartão do vínculo', async () => {
    const concedido = { inicio: '2026-03-01', fim: '2026-03-31', fuso: 'America/Sao_Paulo', revogadoEm: null };
    const api = {
      consultarCompartilhamento: vi.fn().mockResolvedValue(null),
      concederCompartilhamento: vi.fn().mockResolvedValue(concedido),
      revogarCompartilhamento: vi.fn().mockResolvedValue({ ...concedido, revogadoEm: '2026-03-01T12:00:00Z' }),
    } as unknown as VinculoAcompanhamentoApi;
    await act(async () => { renderer = TestRenderer.create(<CompartilhamentoSessoesVinculo api={api} vinculoId="vinculo-1" nome="Ana Personal" papel="aluno" />); await Promise.resolve(); });
    await act(async () => { button('Confirmar período')!.props.onPress(); await Promise.resolve(); });
    expect(api.concederCompartilhamento).toHaveBeenCalledWith('vinculo-1', expect.objectContaining({ inicio: expect.any(String), fim: expect.any(String), fuso: expect.any(String) }));
    await act(async () => { button('Revogar acesso · Ana Personal')!.props.onPress(); });
    expect(api.revogarCompartilhamento).not.toHaveBeenCalled();
    await act(async () => { button('Confirmar revogação')!.props.onPress(); await Promise.resolve(); });
    expect(api.revogarCompartilhamento).toHaveBeenCalledWith('vinculo-1');
  });

  it('mostra ao personal as sessões anteriores autorizadas no aceite mesmo sem período', async () => {
    const api = { listarSessoesCompartilhadas: vi.fn().mockResolvedValue({
      ...pagina('retorno'), periodo: null, retorno: { quantidade: 4, concedidoEm: '2026-03-01T12:00:00Z', revogadoEm: null },
    }) } as unknown as VinculoAcompanhamentoApi;
    await act(async () => { renderer = TestRenderer.create(<CompartilhamentoSessoesVinculo api={api} vinculoId="vinculo-1" nome="Ana" papel="personal" />); await Promise.resolve(); });
    expect(text()).toContain('Sessões de acompanhamentos anteriores autorizadas no aceite: 4');
    expect(text()).toContain('Ficha retorno');
    expect(text()).not.toContain('Data inicial (inclusiva)');
  });

  it('permite ao aluno revogar as sessões anteriores após confirmação', async () => {
    const retorno = { quantidade: 2, concedidoEm: '2026-03-01T12:00:00Z', revogadoEm: null };
    const api = { consultarCompartilhamento: vi.fn().mockResolvedValue(null) } as unknown as VinculoAcompanhamentoApi;
    const retornoApi = {
      consultarRetorno: vi.fn().mockResolvedValue(retorno),
      revogarRetorno: vi.fn().mockResolvedValue({ ...retorno, revogadoEm: '2026-03-02T12:00:00Z' }),
    };
    await act(async () => {
      renderer = TestRenderer.create(<CompartilhamentoSessoesVinculo api={api} retornoApi={retornoApi} vinculoId="vinculo-1" nome="Ana Personal" papel="aluno" />);
      await Promise.resolve();
    });
    expect(retornoApi.consultarRetorno).toHaveBeenCalledWith('vinculo-1');
    expect(text()).toContain('Sessões de acompanhamentos anteriores autorizadas no aceite: 2');
    await act(async () => { button('Revogar sessões anteriores · Ana Personal')!.props.onPress(); });
    expect(retornoApi.revogarRetorno).not.toHaveBeenCalled();
    await act(async () => { button('Confirmar revogação das sessões anteriores')!.props.onPress(); await Promise.resolve(); });
    expect(retornoApi.revogarRetorno).toHaveBeenCalledWith('vinculo-1');
    expect(text()).toContain('As sessões anteriores não estão mais compartilhadas.');
    expect(button('Revogar sessões anteriores · Ana Personal')).toBeUndefined();
  });

  it('não mostra nada de retorno ao aluno sem concessão (204)', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(async () => new Response(null, { status: 204 }));
    const client = new VinculoAcompanhamentoApi('https://api.example.test/api/v1', async () => 'token', fetchFn);
    await act(async () => {
      renderer = TestRenderer.create(<CompartilhamentoSessoesVinculo api={client} retornoApi={client} vinculoId="vinculo-1" nome="Ana" papel="aluno" />);
      await Promise.resolve();
    });
    expect(fetchFn).toHaveBeenCalledWith('https://api.example.test/api/v1/vinculos-acompanhamento/aluno/vinculo-1/compartilhamentos/retorno',
      expect.objectContaining({ method: 'GET' }));
    expect(text().join(' ')).not.toContain('anteriores');
  });

  it('permite a primeira concessão a partir da resposta HTTP 204 sem corpo, sem pré-criar autorização', async () => {
    const concessao = { inicio: '2026-03-01', fim: '2026-03-31', fuso: 'America/Sao_Paulo', revogadoEm: null };
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(concessao), { status: 200 }));
    const api = new VinculoAcompanhamentoApi('https://api.example.test/api/v1', async () => 'token', fetchFn);

    await act(async () => {
      renderer = TestRenderer.create(<CompartilhamentoSessoesVinculo api={api} vinculoId="vinculo-novo" nome="Ana Personal" papel="aluno" />);
      await Promise.resolve();
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0][1]).toMatchObject({ method: 'GET' });
    expect(button('Confirmar período')?.props.disabled).toBe(false);

    await act(async () => { button('Confirmar período')!.props.onPress(); await Promise.resolve(); });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(fetchFn.mock.calls[1][1]).toMatchObject({ method: 'PUT', body: expect.any(String) });
    expect(text()).toContainEqual(expect.stringContaining('2026'));
  });
});
