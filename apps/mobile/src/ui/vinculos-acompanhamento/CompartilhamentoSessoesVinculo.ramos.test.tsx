import type { ConfiguracaoCompartilhamentoSessoes, PaginaSessoesCompartilhadas } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { VinculoAcompanhamentoApi } from '../../infrastructure/vinculos-acompanhamento/VinculoAcompanhamentoApi';

import { CompartilhamentoSessoesVinculo, retornoApiDe } from './CompartilhamentoSessoesVinculo';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));
const network = vi.hoisted(() => ({
  listener: undefined as ((value: { isConnected?: boolean; isInternetReachable?: boolean }) => void) | undefined,
  inicial: undefined as (() => Promise<{ isConnected?: boolean; isInternetReachable?: boolean }>) | undefined,
}));
const app = vi.hoisted(() => ({ listener: undefined as ((value: string) => void) | undefined }));
const idioma = vi.hoisted(() => ({ locale: 'pt-BR' }));

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'),
  AppState: { currentState: 'active', addEventListener: (_: string, listener: (value: string) => void) => {
    app.listener = listener; return { remove: vi.fn() };
  } },
  Platform: { OS: 'android' }, StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 },
}));
vi.mock('expo-network', () => ({
  getNetworkStateAsync: vi.fn(() => network.inicial?.() ?? Promise.resolve({ isConnected: true, isInternetReachable: true })),
  addNetworkStateListener: (listener: typeof network.listener) => {
    network.listener = listener!; return { remove: vi.fn() };
  },
}));
vi.mock('@react-native-community/datetimepicker', () => ({ default: host('DateTimePicker') }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({ textPrimary: '#111111', textSecondary: '#555555', cardAlt: '#eeeeee', cardBorder: '#cccccc', error: '#aa0000', pressedOpacity: 0.7 }) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => idioma.locale }));

const concedido: ConfiguracaoCompartilhamentoSessoes = { inicio: '2026-03-01', fim: '2026-03-31', fuso: 'America/Sao_Paulo', revogadoEm: null };
const pagina = (id: string, proximoCursor: string | null = null): PaginaSessoesCompartilhadas => ({
  autorizado: true, periodo: { ...concedido }, retorno: null,
  sessoes: [{ id, concluidaEm: '2026-03-02T15:00:00Z', nomeFicha: `Ficha ${id}`, exercicios: [{ exercicioId: 'agacho', nome: 'Agachamento' }],
    registros: [{ exercicioId: 'agacho', repeticoes: null, cargaKg: null, duracaoSegundos: 45 }] }], proximoCursor,
});

let renderer: ReactTestRenderer | undefined;

afterEach(async () => {
  await act(async () => renderer?.unmount()); renderer = undefined;
  network.listener = undefined; network.inicial = undefined; app.listener = undefined; idioma.locale = 'pt-BR';
});

function text() { return renderer!.root.findAllByType('Text').flatMap((node) => node.props.children); }
function button(label: string) {
  return renderer!.root.findAllByType('Pressable').find((node) =>
    node.findAllByType('Text').some((child) => child.props.children === label));
}
async function press(label: string) {
  await act(async () => { button(label)!.props.onPress(); await Promise.resolve(); });
}
async function montar(element: React.ReactElement) {
  await act(async () => { renderer = TestRenderer.create(element); await Promise.resolve(); });
}

describe('CompartilhamentoSessoesVinculo: editor do aluno', () => {
  it('escolhe as datas no seletor e envia o período escolhido; fechar sem data mantém o valor', async () => {
    const api = {
      consultarCompartilhamento: vi.fn().mockResolvedValue(null),
      concederCompartilhamento: vi.fn().mockResolvedValue(concedido),
    } as unknown as VinculoAcompanhamentoApi;
    await montar(<CompartilhamentoSessoesVinculo api={api} vinculoId="vinculo-1" nome="Ana" papel="aluno" />);

    const [botaoInicio, botaoFim] = renderer!.root.findAllByType('Pressable');
    expect(botaoFim).not.toBe(button('Confirmar período'));
    await act(async () => { botaoInicio.props.onPress(); });
    const seletor = renderer!.root.findByType('DateTimePicker');
    expect(seletor.props.display).toBe('default');
    await act(async () => { seletor.props.onChange({}, new Date(2026, 2, 5, 12)); });
    expect(renderer!.root.findAllByType('DateTimePicker')).toHaveLength(0);

    await act(async () => { botaoFim.props.onPress(); });
    await act(async () => { renderer!.root.findByType('DateTimePicker').props.onChange({}, undefined); });
    await act(async () => { botaoFim.props.onPress(); });
    await act(async () => { renderer!.root.findByType('DateTimePicker').props.onChange({}, new Date(2026, 2, 20, 12)); });

    await press('Confirmar período');
    expect(api.concederCompartilhamento).toHaveBeenCalledWith('vinculo-1', expect.objectContaining({ inicio: '2026-03-05', fim: '2026-03-20' }));
  });

  it('mostra o erro da consulta e consulta de novo pelo botão de atualizar', async () => {
    const api = {
      consultarCompartilhamento: vi.fn().mockRejectedValueOnce(new Error('rede')).mockResolvedValue(concedido),
    } as unknown as VinculoAcompanhamentoApi;
    await montar(<CompartilhamentoSessoesVinculo api={api} vinculoId="vinculo-1" nome="Ana" papel="aluno" />);
    expect(text()).toContain('Não foi possível consultar ou salvar. Tente novamente com conexão.');
    expect(button('Confirmar período')?.props.disabled).toBe(true);

    await press('Atualizar lista');
    expect(api.consultarCompartilhamento).toHaveBeenCalledTimes(2);
    expect(text()).not.toContain('Não foi possível consultar ou salvar. Tente novamente com conexão.');
    expect(button('Atualizar período')).toBeDefined();
    expect(text()).toContain('America/Sao_Paulo');
  });

  it('mostra erro quando a concessão ou a revogação falham, e cancelar a revogação não chama a API', async () => {
    const api = {
      consultarCompartilhamento: vi.fn().mockResolvedValue(concedido),
      concederCompartilhamento: vi.fn().mockRejectedValue(new Error('rede')),
      revogarCompartilhamento: vi.fn().mockRejectedValue(new Error('rede')),
    } as unknown as VinculoAcompanhamentoApi;
    await montar(<CompartilhamentoSessoesVinculo api={api} vinculoId="vinculo-1" nome="Ana" papel="aluno" />);

    await press('Atualizar período');
    expect(text()).toContain('Não foi possível consultar ou salvar. Tente novamente com conexão.');

    await press('Revogar acesso · Ana');
    await press('Cancelar');
    expect(button('Confirmar revogação')).toBeUndefined();
    expect(api.revogarCompartilhamento).not.toHaveBeenCalled();

    await press('Revogar acesso · Ana');
    await press('Confirmar revogação');
    expect(api.revogarCompartilhamento).toHaveBeenCalledWith('vinculo-1');
    expect(button('Confirmar revogação')).toBeDefined();
    expect(text()).toContain('Não foi possível consultar ou salvar. Tente novamente com conexão.');
  });

  it('informa período revogado sem oferecer nova revogação', async () => {
    const api = {
      consultarCompartilhamento: vi.fn().mockResolvedValue({ ...concedido, revogadoEm: '2026-03-02T12:00:00Z' }),
    } as unknown as VinculoAcompanhamentoApi;
    await montar(<CompartilhamentoSessoesVinculo api={api} vinculoId="vinculo-1" nome="Ana" papel="aluno" />);
    expect(text()).toContain('Este vínculo não tem um período autorizado.');
    expect(button('Confirmar período')).toBeDefined();
    expect(button('Revogar acesso · Ana')).toBeUndefined();
  });
});

describe('CompartilhamentoSessoesVinculo: retorno do aluno', () => {
  it('mostra o erro da consulta do retorno', async () => {
    const api = { consultarCompartilhamento: vi.fn().mockResolvedValue(null) } as unknown as VinculoAcompanhamentoApi;
    const retornoApi = { consultarRetorno: vi.fn().mockRejectedValue(new Error('rede')), revogarRetorno: vi.fn() };
    await montar(<CompartilhamentoSessoesVinculo api={api} retornoApi={retornoApi} vinculoId="vinculo-1" nome="Ana" papel="aluno" />);
    expect(text().filter((item) => item === 'Não foi possível consultar ou salvar. Tente novamente com conexão.')).toHaveLength(1);
  });

  it('cancela a revogação do retorno e mantém o retorno quando a revogação falha', async () => {
    const retorno = { quantidade: 3, concedidoEm: '2026-03-01T12:00:00Z', revogadoEm: null };
    const api = { consultarCompartilhamento: vi.fn().mockResolvedValue(null) } as unknown as VinculoAcompanhamentoApi;
    const retornoApi = { consultarRetorno: vi.fn().mockResolvedValue(retorno), revogarRetorno: vi.fn().mockRejectedValue(new Error('rede')) };
    await montar(<CompartilhamentoSessoesVinculo api={api} retornoApi={retornoApi} vinculoId="vinculo-1" nome="Ana" papel="aluno" />);

    await press('Revogar sessões anteriores · Ana');
    await press('Cancelar');
    expect(button('Confirmar revogação das sessões anteriores')).toBeUndefined();

    await press('Revogar sessões anteriores · Ana');
    await press('Confirmar revogação das sessões anteriores');
    expect(retornoApi.revogarRetorno).toHaveBeenCalledWith('vinculo-1');
    expect(text()).toContain('Não foi possível consultar ou salvar. Tente novamente com conexão.');
    expect(text()).toContain('Sessões de acompanhamentos anteriores autorizadas no aceite: 3');
  });

  it('retornoApiDe só devolve o cliente quando ele oferece consulta e revogação', () => {
    const completo = { consultarRetorno: vi.fn(), revogarRetorno: vi.fn() };
    expect(retornoApiDe(completo)).toBe(completo);
    expect(retornoApiDe({ consultarRetorno: vi.fn() })).toBeUndefined();
  });

  it('usa os textos em inglês fora do pt-BR', async () => {
    idioma.locale = 'en-US';
    const retorno = { quantidade: 1, concedidoEm: '2026-03-01T12:00:00Z', revogadoEm: null };
    const api = { consultarCompartilhamento: vi.fn().mockResolvedValue(null) } as unknown as VinculoAcompanhamentoApi;
    const retornoApi = { consultarRetorno: vi.fn().mockResolvedValue(retorno), revogarRetorno: vi.fn() };
    await montar(<CompartilhamentoSessoesVinculo api={api} retornoApi={retornoApi} vinculoId="vinculo-1" nome="Ana" papel="aluno" />);
    expect(text()).toContain('Share sessions for a period');
    expect(text()).toContain('Sessions from previous coaching authorized on acceptance: 1');
  });
});

describe('CompartilhamentoSessoesVinculo: lista do personal', () => {
  it('fica offline quando não consegue ler o estado da rede e não consulta ao atualizar', async () => {
    network.inicial = () => Promise.reject(new Error('sem módulo'));
    const api = { listarSessoesCompartilhadas: vi.fn() } as unknown as VinculoAcompanhamentoApi;
    await montar(<CompartilhamentoSessoesVinculo api={api} vinculoId="vinculo-1" nome="Ana" papel="personal" />);
    expect(text()).toContain('Sem conexão. Os dados compartilhados foram removidos desta tela.');

    await press('Atualizar lista');
    expect(api.listarSessoesCompartilhadas).not.toHaveBeenCalled();
    expect(text()).toContain('Sem conexão. Os dados compartilhados foram removidos desta tela.');
  });

  it('limpa ao ir para segundo plano e consulta de novo ao voltar', async () => {
    const api = { listarSessoesCompartilhadas: vi.fn().mockResolvedValue(pagina('primeira')) } as unknown as VinculoAcompanhamentoApi;
    await montar(<CompartilhamentoSessoesVinculo api={api} vinculoId="vinculo-1" nome="Ana" papel="personal" />);
    expect(text()).toContain('Ficha primeira');
    expect(text()).toContain('45 s');

    await act(async () => { app.listener?.('background'); });
    expect(text()).not.toContain('Ficha primeira');
    expect(text()).not.toContain('Sem conexão. Os dados compartilhados foram removidos desta tela.');

    await act(async () => { app.listener?.('active'); await Promise.resolve(); });
    expect(api.listarSessoesCompartilhadas).toHaveBeenCalledTimes(2);
    expect(text()).toContain('Ficha primeira');
  });

  it('carrega a página seguinte e acrescenta as sessões', async () => {
    const api = { listarSessoesCompartilhadas: vi.fn()
      .mockResolvedValueOnce(pagina('um', 'cursor-2'))
      .mockResolvedValueOnce(pagina('dois')) } as unknown as VinculoAcompanhamentoApi;
    await montar(<CompartilhamentoSessoesVinculo api={api} vinculoId="vinculo-1" nome="Ana" papel="personal" />);

    await press('Carregar mais');
    expect(api.listarSessoesCompartilhadas).toHaveBeenLastCalledWith('vinculo-1', 'cursor-2');
    expect(text()).toContain('Ficha um');
    expect(text()).toContain('Ficha dois');
    expect(button('Carregar mais')).toBeUndefined();
  });
});
