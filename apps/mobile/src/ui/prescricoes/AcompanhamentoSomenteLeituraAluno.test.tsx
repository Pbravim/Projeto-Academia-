import type { PecaDivulgacao, PropostaPlanoSemanalRecebida } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PropostasPlano } from '../../application/plano/PropostasPlano';
import { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';
import { VinculoAcompanhamentoApi } from '../../infrastructure/vinculos-acompanhamento/VinculoAcompanhamentoApi';
import { CompartilhamentoSessoesVinculo } from '../vinculos-acompanhamento/CompartilhamentoSessoesVinculo';

import { PecasDivulgacaoAcompanhamento, textosPecasDivulgacao } from './PecasDivulgacaoAcompanhamento';
import { prescricaoText } from './prescricaoText';
import { PropostasPlanoRecebidas } from './PropostasPlanoRecebidas';

/**
 * #150: num acompanhamento só para leitura o servidor recusa ao ALUNO o que gera conteúdo novo para o
 * personal, com o código neutro `ACOMPANHAMENTO_SOMENTE_LEITURA`. As três telas dizem isso, em vez da
 * falha genérica que manda tentar de novo.
 */
const idioma = vi.hoisted(() => ({ atual: 'pt-BR' as 'pt-BR' | 'en-US' }));
const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => {} }) },
  Platform: { OS: 'android' }, StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
}));
vi.mock('expo-network', () => ({
  getNetworkStateAsync: () => Promise.resolve({ isConnected: true, isInternetReachable: true }),
  addNetworkStateListener: () => ({ remove: () => {} }),
}));
vi.mock('@react-native-community/datetimepicker', () => ({ default: host('DateTimePicker') }));
vi.mock('../shared/i18n', () => ({ useLocale: () => idioma.atual, useT: () => (chave: string) => chave }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));

const base = 'https://example.test/api/v1';
const somenteLeitura = () => Response.json({ statusCode: 403, code: 'ACOMPANHAMENTO_SOMENTE_LEITURA', message: 'x' }, { status: 403 });
const outraRecusa = () => Response.json({ statusCode: 403, message: 'Forbidden' }, { status: 403 });

let ui: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => ui?.unmount());
  ui = undefined;
  idioma.atual = 'pt-BR';
});

const textoDe = (props: { children?: unknown }) => [props.children].flat().join('');
const botoes = (rotulo: string) => ui!.root.findAll((node) => String(node.type) === 'Pressable').filter((node) =>
  node.findAll((child) => String(child.type) === 'Text').some(({ props }) => textoDe(props) === rotulo));
const alertas = () => ui!.root.findAll((node) => String(node.type) === 'Text' && node.props.accessibilityRole === 'alert').map(({ props }) => textoDe(props));
const montar = async (elemento: React.ReactElement) => { await act(async () => { ui = TestRenderer.create(elemento); }); };
const tocar = async (rotulo: string) => { await act(async () => { await botoes(rotulo)[0].props.onPress(); }); };

/** Servidor simulado por rota: a ação recusada responde o que `recusa` devolver. */
function servidor(rotas: Record<string, () => Response>) {
  return vi.fn<typeof fetch>(async (url, options) => {
    const chave = `${options?.method ?? 'GET'} ${new URL(String(url)).pathname.replace('/api/v1', '')}`;
    const rota = rotas[chave];
    if (!rota) throw new Error(`Rota inesperada: ${chave}`);
    return rota();
  });
}

describe.each(['pt-BR', 'en-US'] as const)('aluno em acompanhamento só para leitura (%s)', (locale) => {
  const texto = prescricaoText[locale];

  describe('aprovar canal de peça de divulgação', () => {
    const peca: PecaDivulgacao = {
      id: 'peca-1', criadaEm: '2026-01-01T00:00:00.000Z', revogadaEm: null,
      snapshot: { exercicio: 'Supino', inicio: '2026-01-01', fim: '2026-01-31', cargas: [{ data: '2026-01-05', cargaMaximaKg: 25 }] },
      canais: [{ nome: 'Instagram', estado: 'pendente', aceitoEm: null }],
    };
    async function aprovarCom(recusa: () => Response) {
      idioma.atual = locale;
      const pecas = textosPecasDivulgacao[locale];
      const fetchFn = servidor({ 'GET /pecas-divulgacao/aluno': () => Response.json([peca]), 'POST /pecas-divulgacao/peca-1/aceites': recusa });
      await montar(<PecasDivulgacaoAcompanhamento api={new PrescricoesApi(base, async () => 'token', fetchFn)} papel="aluno" />);
      await tocar(`${pecas.abrir} · ${pecas.paraAprovar}`);
      const caixa = ui!.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityRole === 'checkbox')[0];
      await act(async () => { caixa.props.onPress(); });
      await tocar(pecas.aprovar);
      return pecas;
    }

    it('diz que o acompanhamento está só para leitura', async () => {
      const pecas = await aprovarCom(somenteLeitura);
      expect(alertas()).toEqual([texto.acompanhamentoSomenteLeitura]);
      expect(alertas()).not.toContain(pecas.falhaSalvar);
    });

    it('outra recusa segue com a falha comum de salvar', async () => {
      const pecas = await aprovarCom(outraRecusa);
      expect(alertas()).toEqual([pecas.falhaSalvar]);
    });
  });

  describe('aplicar dia de proposta de plano', () => {
    const proposta: PropostaPlanoSemanalRecebida = {
      id: 'proposta-1', vinculoId: 'vinculo-1', nomePersonal: 'Carla', enviadaEm: '2026-01-01T00:00:00.000Z',
      dias: [{ dia: 'seg', prescricaoId: 'ficha-1', nome: 'Ficha A' }],
    };
    async function aplicarCom(recusa: () => Response) {
      idioma.atual = locale;
      const fetchFn = servidor({
        'GET /prescricoes/propostas-plano/recebidas': () => Response.json([proposta]),
        'POST /prescricoes/propostas-plano/proposta-1/aplicar': recusa,
      });
      const planoLocal = { aplicarDia: vi.fn().mockResolvedValue(undefined) };
      const api = new PrescricoesApi(base, async () => 'token', fetchFn);
      await montar(<PropostasPlanoRecebidas api={new PropostasPlano(() => 'conta-1', () => api, planoLocal)} />);
      await tocar(texto.propostasPlano);
      await tocar(`${texto.aplicarDia} · treinos.plano.dia.seg · Ficha A`);
      return planoLocal;
    }

    it('diz que o acompanhamento está só para leitura, não aplica o dia no plano local e não oferece tentar de novo', async () => {
      const planoLocal = await aplicarCom(somenteLeitura);
      expect(alertas()).toEqual([texto.acompanhamentoSomenteLeitura]);
      expect(planoLocal.aplicarDia).not.toHaveBeenCalled();
      expect(botoes(texto.tentar)).toHaveLength(0);
    });

    it('outra recusa segue com a falha comum de aplicar, com o botão de tentar', async () => {
      await aplicarCom(outraRecusa);
      expect(alertas()).toEqual([texto.erroAplicarDia]);
      expect(botoes(texto.tentar)).toHaveLength(1);
    });
  });

  describe('compartilhar sessões por período', () => {
    const rotulos = locale === 'pt-BR'
      ? { confirmar: 'Confirmar período', atualizar: 'Atualizar lista', somenteLeitura: 'Este acompanhamento está somente para leitura no momento. Não é possível compartilhar um novo período.', erro: 'Não foi possível consultar ou salvar. Tente novamente com conexão.' }
      : { confirmar: 'Confirm period', atualizar: 'Refresh list', somenteLeitura: 'This coaching relationship is read-only right now. A new period cannot be shared.', erro: 'Could not load or save. Try again while connected.' };
    async function compartilharCom(recusa: () => Response) {
      idioma.atual = locale;
      const rota = '/vinculos-acompanhamento/aluno/vinculo-1/compartilhamentos/sessoes';
      const fetchFn = servidor({ [`GET ${rota}`]: () => new Response(null, { status: 204 }), [`PUT ${rota}`]: recusa });
      await montar(<CompartilhamentoSessoesVinculo api={new VinculoAcompanhamentoApi(base, async () => 'token', fetchFn)} vinculoId="vinculo-1" nome="Carla" papel="aluno" />);
      await tocar(rotulos.confirmar);
    }

    it('diz que o acompanhamento está só para leitura, sem oferecer repetir', async () => {
      await compartilharCom(somenteLeitura);
      expect(alertas()).toEqual([rotulos.somenteLeitura]);
      expect(botoes(rotulos.confirmar)[0].props.disabled).toBe(true);
      expect(botoes(rotulos.atualizar)).toHaveLength(0);
    });

    it('outra recusa segue com a falha comum', async () => {
      await compartilharCom(outraRecusa);
      expect(alertas()).toEqual([rotulos.erro]);
      expect(botoes(rotulos.confirmar)[0].props.disabled).toBeFalsy();
      expect(botoes(rotulos.atualizar)).toHaveLength(1);
    });
  });
});
