import type { RelatorioCicloRecebido } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RelatoriosCicloClient } from '../../infrastructure/plano/RelatoriosCicloApi';

import { RelatorioCicloVinculo } from './RelatorioCicloVinculo';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'),
  StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 },
}));
vi.mock('../shared/theme', () => ({ useTheme: () => ({ pressedOpacity: 0.7 }) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR', useT: () => (chave: string) => `t:${chave}` }));
vi.mock('../shared/components/SecondaryButton', () => ({
  SecondaryButton: (props: { label: string; onPress: () => void; disabled?: boolean }) => createElement('Botao', props),
}));

const aderencia = { feitos: 7, previstos: 8, cumpridos: 6, percentual: 75 };
const recebido: RelatorioCicloRecebido = {
  planoId: 'plano-1', versao: 2, nomePlano: 'Ciclo de verão', atualizadoEm: '2026-12-31T10:00:00.000Z',
  estado: 'em-andamento', inicio: '2026-12-07', fim: null, ate: '2026-12-31', semanasDecorridas: 4, totalSemanas: null, aderencia,
  semanas: [{ numero: 1, parcial: true, ...aderencia }],
  blocos: [{ nome: 'Acumulação', objetivo: 'hipertrofia', semanaInicial: 1, semanaFinal: null, series: 120, futuro: false, ...aderencia }],
  totalSeries: 120, volume: [{ grupo: 'Peito', series: 40 }],
  cargas: [{ nome: 'Supino reto', primeiraKg: 60, melhorKg: 67.5, sessoes: 6 }],
  medidas: [{ chave: 'peso', inicial: { valor: 80.2, data: '2026-12-06' }, final: null }, { chave: 'circ.cintura', inicial: { valor: 84, data: '2026-12-06' }, final: null }],
};

function cliente(extra: Partial<RelatoriosCicloClient> = {}): RelatoriosCicloClient {
  return {
    compartilhamento: vi.fn().mockResolvedValue({ compartilhando: false, desde: null }),
    alterar: vi.fn().mockResolvedValue({ compartilhando: true, desde: '2026-12-31T10:00:00.000Z' }),
    enviar: vi.fn(), recebidos: vi.fn().mockResolvedValue({ compartilhando: true, relatorios: [recebido] }),
    ...extra,
  } as RelatoriosCicloClient;
}

let renderer: ReactTestRenderer | undefined;
afterEach(async () => { await act(async () => renderer?.unmount()); renderer = undefined; });

async function montar(api: RelatoriosCicloClient, papel: 'aluno' | 'personal', ativo = true, aoLigar?: () => void) {
  await act(async () => {
    renderer = TestRenderer.create(<RelatorioCicloVinculo api={api} vinculoId="v-1" papel={papel} ativo={ativo} aoLigar={aoLigar} />);
  });
  return renderer!;
}
const texto = (r: ReactTestRenderer) => JSON.stringify(r.toJSON());
const botao = (r: ReactTestRenderer, label: string) => r.root.findAll((n) => (n.type as unknown) === 'Botao' && n.props.label === label)[0];

describe('RelatorioCicloVinculo — aluno', () => {
  it('começa desligado; ligar chama a API, mostra a data e pede o primeiro envio', async () => {
    const api = cliente();
    const aoLigar = vi.fn();
    const r = await montar(api, 'aluno', true, aoLigar);
    expect(texto(r)).toContain('Desligado');
    await act(async () => { botao(r, 'Ligar compartilhamento').props.onPress(); });
    expect(api.alterar).toHaveBeenCalledWith('v-1', true);
    expect(texto(r)).toContain('Ligado desde');
    expect(aoLigar).toHaveBeenCalledTimes(1);
    expect(botao(r, 'Desligar e apagar a cópia')).toBeDefined();
  });

  it('desligar não pede envio; falha ao salvar avisa e mantém o estado', async () => {
    const api = cliente({
      compartilhamento: vi.fn().mockResolvedValue({ compartilhando: true, desde: '2026-12-01T10:00:00.000Z' }),
      alterar: vi.fn().mockRejectedValue(new Error('sem rede')),
    });
    const aoLigar = vi.fn();
    const r = await montar(api, 'aluno', true, aoLigar);
    await act(async () => { botao(r, 'Desligar e apagar a cópia').props.onPress(); });
    expect(api.alterar).toHaveBeenCalledWith('v-1', false);
    expect(texto(r)).toContain('Não foi possível salvar');
    expect(texto(r)).toContain('Ligado desde');
    expect(aoLigar).not.toHaveBeenCalled();
  });

  it('vínculo encerrado: some se estava desligado; se estava ligado, só deixa desligar', async () => {
    const desligado = await montar(cliente(), 'aluno', false);
    expect(desligado.toJSON()).toBeNull();
    await act(async () => desligado.unmount());
    const r = await montar(cliente({ compartilhamento: vi.fn().mockResolvedValue({ compartilhando: true, desde: '2026-12-01T10:00:00.000Z' }) }), 'aluno', false);
    expect(texto(r)).toContain('O vínculo terminou');
    expect(botao(r, 'Desligar e apagar a cópia')).toBeDefined();
    expect(botao(r, 'Ligar compartilhamento')).toBeUndefined();
  });

  it('vínculo encerrado e consulta que falha: o aviso fica, para tentar de novo e poder desligar', async () => {
    const compartilhamento = vi.fn().mockRejectedValueOnce(new Error('sem rede')).mockResolvedValue({ compartilhando: true, desde: '2026-12-01T10:00:00.000Z' });
    const r = await montar(cliente({ compartilhamento }), 'aluno', false);
    expect(texto(r)).toContain('Não foi possível consultar');
    await act(async () => { botao(r, 'Tentar novamente').props.onPress(); });
    expect(botao(r, 'Desligar e apagar a cópia')).toBeDefined();
  });

  it('sem conexão, avisa e deixa tentar de novo', async () => {
    const compartilhamento = vi.fn().mockRejectedValueOnce(new Error('sem rede')).mockResolvedValue({ compartilhando: false, desde: null });
    const r = await montar(cliente({ compartilhamento }), 'aluno');
    expect(texto(r)).toContain('Não foi possível consultar');
    await act(async () => { botao(r, 'Tentar novamente').props.onPress(); });
    expect(texto(r)).toContain('Desligado');
  });
});

describe('RelatorioCicloVinculo — personal', () => {
  it('mostra o plano e a data da última atualização; abrir mostra os números, só para leitura', async () => {
    const api = cliente();
    const r = await montar(api, 'personal');
    expect(api.recebidos).toHaveBeenCalledWith('v-1');
    expect(api.compartilhamento).not.toHaveBeenCalled();
    expect(texto(r)).toContain('Ciclo de verão');
    expect(texto(r)).toContain('Atualizado em');
    expect(texto(r)).not.toContain('Supino reto');
    await act(async () => { botao(r, 'Ver relatório').props.onPress(); });
    const aberto = texto(r);
    for (const trecho of ['Supino reto', 'Acumulação', 'Peito', '75%', 'em andamento', 'sem fim previsto', 't:plano.relatorio.peso', '80,2', 'kg', 't:medidas.circ.cintura', 'cm']) expect(aberto).toContain(trecho);
    expect(aberto).not.toContain('circ.cintura:');
    expect(r.root.findAll((n) => (n.type as unknown) === 'Botao').map((n) => n.props.label)).toEqual(['Ocultar relatório']);
  });

  it('diz quando o aluno não compartilha e quando ainda não chegou relatório', async () => {
    const semConsentimento = await montar(cliente({ recebidos: vi.fn().mockResolvedValue({ compartilhando: false, relatorios: [] }) }), 'personal');
    expect(texto(semConsentimento)).toContain('não compartilha');
    await act(async () => semConsentimento.unmount());
    const vazio = await montar(cliente({ recebidos: vi.fn().mockResolvedValue({ compartilhando: true, relatorios: [] }) }), 'personal');
    expect(texto(vazio)).toContain('nenhum relatório chegou');
  });

  it('em vínculo encerrado o personal não vê nem consulta nada', async () => {
    const api = cliente();
    const r = await montar(api, 'personal', false);
    expect(r.toJSON()).toBeNull();
    expect(api.recebidos).not.toHaveBeenCalled();
  });
});
