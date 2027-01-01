import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RecusasDoEnvioDoRelatorio } from '../../application/plano/RecusasDoEnvioDoRelatorio';
import { EnviarRelatorioDoCicloUseCase } from '../../application/plano/use-cases/EnviarRelatorioDoCicloUseCase';
import type { RelatorioDoCiclo } from '../../domain/plano/relatorioDoCiclo';
import { RelatoriosCicloApi } from '../../infrastructure/plano/RelatoriosCicloApi';

import { RelatorioCicloVinculo } from './RelatorioCicloVinculo';

/** #150: o envio do relatório do ciclo recusado no acompanhamento só para leitura, da resposta do servidor até o cartão. */
const idioma = vi.hoisted(() => ({ atual: 'pt-BR' as 'pt-BR' | 'en-US' }));
const host = vi.hoisted(() => (nome: string) => (props: { children?: ReactNode }) => createElement(nome, props, props.children));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'),
  StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 },
}));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => idioma.atual, useT: () => (chave: string) => chave }));
vi.mock('../shared/components/SecondaryButton', () => ({
  SecondaryButton: (props: { label: string; onPress: () => void; disabled?: boolean }) => createElement('Botao', props),
}));

const relatorio = {
  nome: 'Ciclo', estado: 'em-andamento', inicio: '2026-12-07', fim: null, ate: '2026-12-31', semanasDecorridas: 4, totalSemanas: null,
  aderencia: { feitos: 1, previstos: 1, cumpridos: 1, percentual: 100 },
  semanas: [], blocos: [], totalSeries: 0, volume: [], cargas: [], medidas: [], fotos: [],
} as unknown as RelatorioDoCiclo;
const somenteLeitura = () => Response.json({ statusCode: 403, code: 'ACOMPANHAMENTO_SOMENTE_LEITURA', message: 'x' }, { status: 403 });
const outraRecusa = () => Response.json({ statusCode: 403, message: 'Forbidden' }, { status: 403 });
const aceito = () => Response.json({ atualizadoEm: '2026-12-31T10:00:00.000Z' });

let ui: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => ui?.unmount());
  ui = undefined;
  idioma.atual = 'pt-BR';
});

/** O cartão, a API e o caso de uso reais sobre um servidor simulado. */
function montar(ligado: boolean) {
  const servidor = { ligado, envio: somenteLeitura as () => Response };
  const fetchFn = vi.fn<typeof fetch>(async (url, options) => {
    const caminho = new URL(String(url)).pathname;
    if (caminho === '/relatorios-ciclo/vinculos/v-1') return servidor.envio();
    if (options?.method === 'POST') servidor.ligado = (JSON.parse(String(options.body)) as { compartilhando: boolean }).compartilhando;
    return Response.json({ compartilhando: servidor.ligado, desde: servidor.ligado ? '2026-12-01T00:00:00.000Z' : null });
  });
  const api = new RelatoriosCicloApi('https://example.test', async () => 'token', fetchFn);
  const recusas = new RecusasDoEnvioDoRelatorio();
  const caso = new EnviarRelatorioDoCicloUseCase({
    relatorio: { execute: async () => relatorio }, conta: () => 'conta-1', planoEmUso: async () => ({ prescritoId: 'plano-1', versao: 1 }),
    planosRecebidos: async () => [{ id: 'plano-1', vinculoId: 'v-1' }], api, recusas,
  });
  const abrir = async (vinculoId = 'v-1') => {
    await act(async () => {
      ui = TestRenderer.create(<RelatorioCicloVinculo api={api} vinculoId={vinculoId} papel="aluno" ativo recusas={recusas}
        aoLigar={() => { void caso.execute().catch(() => undefined); }} />);
    });
  };
  return { servidor, caso, abrir };
}
const alertas = () => ui!.root.findAll((n) => String(n.type) === 'Text' && n.props.accessibilityRole === 'alert').map((n) => String(n.props.children));
const botoes = () => ui!.root.findAll((n) => String(n.type) === 'Botao');
const rotulos = () => botoes().map((n) => n.props.label as string);

describe.each([
  ['pt-BR', 'Este acompanhamento está somente para leitura no momento. O relatório do ciclo não está sendo enviado.', 'Desligar e apagar a cópia'],
  ['en-US', 'This coaching relationship is read-only right now. The cycle report is not being sent.', 'Turn off and delete the copy'],
] as const)('relatório do ciclo em acompanhamento só para leitura (%s)', (locale, aviso, desligar) => {
  it('ligar e ter o envio recusado mostra a mensagem própria, sem oferecer repetir; desligar segue disponível', async () => {
    idioma.atual = locale;
    const { abrir } = montar(false);
    await abrir();
    expect(alertas()).toEqual([]);
    await act(async () => { botoes()[0].props.onPress(); });
    await vi.waitFor(() => expect(alertas()).toEqual([aviso]));
    expect(rotulos()).toEqual([desligar]);

    await act(async () => { botoes()[0].props.onPress(); });
    expect(alertas()).toEqual([]);
  });

  it('envio recusado em segundo plano aparece quando o cartão abre, e some quando um envio volta a passar', async () => {
    idioma.atual = locale;
    const { servidor, caso, abrir } = montar(true);
    await expect(caso.execute()).resolves.toBe('somente-leitura');
    await abrir();
    expect(alertas()).toEqual([aviso]);

    servidor.envio = aceito;
    await act(async () => { await expect(caso.execute()).resolves.toBe('enviado'); });
    expect(alertas()).toEqual([]);
  });
});

it('outra recusa do envio sobe como antes e não vira aviso de somente leitura', async () => {
  const { servidor, caso, abrir } = montar(true);
  servidor.envio = outraRecusa;
  await expect(caso.execute()).rejects.toMatchObject({ status: 403, code: undefined });
  await abrir();
  expect(alertas()).toEqual([]);
});

it('a recusa de um vínculo não aparece no cartão de outro', async () => {
  const { caso, abrir } = montar(true);
  await caso.execute();
  await abrir('v-2');
  expect(alertas()).toEqual([]);
});
