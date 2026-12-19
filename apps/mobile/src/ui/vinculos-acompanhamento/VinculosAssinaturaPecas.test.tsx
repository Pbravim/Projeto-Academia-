import type {
  ConsultaAssinaturaProfissional, PapelNoVinculo, PecaDivulgacao, RegistroVinculoAcompanhamento, ResumoDoAcompanhamento,
} from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AvaliacoesClient } from '../../infrastructure/avaliacoes/AvaliacoesApi';
import { avaliacaoText } from '../avaliacoes/translations';
import type { PecasDivulgacaoClient } from '../prescricoes/PecasDivulgacaoAcompanhamento';
import { prescricaoText } from '../prescricoes/prescricaoText';

import { vinculoText } from './translations';
import { VinculosAcompanhamentoSection } from './VinculosAcompanhamentoSection';

const idioma = vi.hoisted(() => ({ atual: 'pt-BR' as 'pt-BR' | 'en-US' }));
const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));
vi.mock('react-native', () => ({
  AppState: { addEventListener: () => ({ remove: vi.fn() }) }, Platform: { OS: 'android' },
  AccessibilityInfo: { announceForAccessibility: vi.fn() },
  View: host('View'), Text: host('Text'), TextInput: host('TextInput'), Pressable: host('Pressable'),
  ScrollView: host('ScrollView'), ActivityIndicator: host('ActivityIndicator'),
  KeyboardAvoidingView: host('KeyboardAvoidingView'), Modal: host('Modal'),
  StyleSheet: { create: (styles: unknown) => styles },
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('expo-image-picker', () => ({ MediaTypeOptions: { Images: 'images' }, launchImageLibraryAsync: vi.fn() }));
vi.mock('expo-image-manipulator', () => ({ ImageManipulator: { manipulate: vi.fn() }, SaveFormat: { JPEG: 'jpeg' } }));
vi.mock('expo-file-system', () => ({ Paths: { cache: {} }, File: class {} }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => idioma.atual }));

const comoPersonal: RegistroVinculoAcompanhamento = {
  id: 'vinculo-1', nome: 'Bia', papel: 'personal', estado: 'ativo',
  iniciadoEm: '2026-11-25T14:00:00Z', encerradoEm: null, encerradoPor: null,
};
const resumoDoVinculo: ResumoDoAcompanhamento = {
  treinosPrevistos: 3, treinosRealizados: 2, ultimaSessao: null,
  evolucao: [{ exercicioId: 'agachamento', nome: 'Agachamento', cargas: [{ sessaoId: 's-1', concluidaEm: '2026-12-01T14:00:00Z', cargaMaximaKg: 80 }] }],
} as ResumoDoAcompanhamento;
const peca = {
  id: 'peca-1', revogadaEm: null, canais: [{ nome: 'Instagram', estado: 'pendente' }],
  snapshot: { exercicio: 'Agachamento', inicio: '2026-11-01', fim: '2026-12-01', cargas: [{ data: '2026-12-01', cargaMaximaKg: 80 }] },
} as unknown as PecaDivulgacao;
const motivoProposta = { 'pt-BR': /^Novas propostas de canal suspensas/, 'en-US': /^New channel proposals are suspended/ };
const rotulos = {
  'pt-BR': { minhas: 'Abrir · Minhas peças de divulgação', enviarProposta: 'Enviar proposta de canal' },
  'en-US': { minhas: 'Open · My promotional artwork', enviarProposta: 'Send channel proposal' },
};

const assinatura = (acesso?: ConsultaAssinaturaProfissional['acesso']) => ({
  consultar: vi.fn(async () => ({ acesso }) as ConsultaAssinaturaProfissional),
});
function pecas() {
  return {
    listarPecasDivulgacao: vi.fn(async () => [peca]), criarPecaDivulgacao: vi.fn(), proporCanaisPeca: vi.fn(),
    aprovarCanaisPeca: vi.fn(), baixarPecaDivulgacao: vi.fn(), revogarPecaDivulgacao: vi.fn(),
  } as unknown as PecasDivulgacaoClient & { criarPecaDivulgacao: ReturnType<typeof vi.fn> };
}
function avaliacoes() {
  return {
    listar: vi.fn().mockResolvedValue([]), salvar: vi.fn(), publicar: vi.fn(), corrigir: vi.fn(),
    historico: vi.fn(), marcarVista: vi.fn(), anexarFoto: vi.fn(), abrirFoto: vi.fn(),
  } as unknown as AvaliacoesClient;
}

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  idioma.atual = 'pt-BR';
});

function botao(rotulo: string | RegExp) {
  return renderer!.root.findAllByType('Pressable').find((node) => node.findAllByType('Text').some((text) =>
    typeof rotulo === 'string' ? text.props.children === rotulo : rotulo.test(String(text.props.children))));
}
async function tocar(rotulo: string | RegExp) {
  expect(botao(rotulo), String(rotulo)).toBeDefined();
  await act(async () => { await botao(rotulo)!.props.onPress(); });
}
const textos = () => renderer!.root.findAllByType('Text').map((node) => [node.props.children].flat().join(''));
const alertas = () => renderer!.root.findAllByType('Text').filter((node) => node.props.accessibilityRole === 'alert')
  .map((node) => [node.props.children].flat().join(''));

async function abrirVinculos(props: Partial<Parameters<typeof VinculosAcompanhamentoSection>[0]>) {
  const api = { consultar: vi.fn(async (papel: PapelNoVinculo) => [comoPersonal].filter((item) => item.papel === papel)), encerrar: vi.fn() };
  await act(async () => { renderer = TestRenderer.create(<VinculosAcompanhamentoSection api={api} {...props} />); });
  await tocar(vinculoText[idioma.atual].abrir);
}

describe('peças de divulgação do personal sob a assinatura', () => {
  it.each(['pt-BR', 'en-US'] as const)('em consulta (%s) criar peça fica desabilitado com o motivo, e o resumo segue legível', async (locale) => {
    idioma.atual = locale;
    const texto = prescricaoText[locale];
    await abrirVinculos({ resumo: { resumoDoVinculo: vi.fn(async () => resumoDoVinculo) }, pecasDivulgacao: pecas(), assinatura: assinatura('em-consulta') });
    await tocar(`${texto.consultarResumo} · Bia`);
    expect(textos()).toContain('Agachamento');
    expect(botao(texto.criarPeca)!.props.disabled).toBe(true);
    expect(textos()).toContain(texto.pecaSuspensaAssinatura);
  });

  it.each(['pt-BR', 'en-US'] as const)('em consulta (%s) propor canais fica desabilitado com o motivo, e a lista segue legível', async (locale) => {
    idioma.atual = locale;
    await abrirVinculos({ pecasDivulgacao: pecas(), assinatura: assinatura('em-consulta') });
    await tocar(rotulos[locale].minhas);
    expect(textos()).toContain('Agachamento');
    const campo = renderer!.root.findAllByType('TextInput')[0];
    expect(campo.props.editable).toBe(false);
    // Mesmo com texto digitado antes, o envio não se habilita.
    await act(async () => { campo.props.onChangeText('TikTok'); });
    expect(botao(rotulos[locale].enviarProposta)!.props.disabled).toBe(true);
    expect(textos().some((t) => motivoProposta[locale].test(t))).toBe(true);
  });

  it.each([['na tolerância', 'em-tolerancia'], ['com assinatura vigente', 'vigente'], ['sem assinatura contratada', undefined]] as const)(
    '%s criar peça e propor canais seguem habilitados, sem motivo', async (_caso, acesso) => {
      const texto = prescricaoText['pt-BR'];
      await abrirVinculos({ resumo: { resumoDoVinculo: vi.fn(async () => resumoDoVinculo) }, pecasDivulgacao: pecas(), assinatura: assinatura(acesso) });
      await tocar(rotulos['pt-BR'].minhas);
      const campo = renderer!.root.findAllByType('TextInput')[0];
      expect(campo.props.editable).toBe(true);
      await act(async () => { campo.props.onChangeText('TikTok'); });
      expect(botao(rotulos['pt-BR'].enviarProposta)!.props.disabled).toBe(false);
      await tocar(`${texto.consultarResumo} · Bia`);
      expect(botao(texto.criarPeca)!.props.disabled).toBe(false);
      expect(textos()).not.toContain(texto.pecaSuspensaAssinatura);
      expect(textos().some((t) => motivoProposta['pt-BR'].test(t))).toBe(false);
    },
  );
});

describe('falha ao consultar a assinatura na lista de vínculos', () => {
  it.each(['pt-BR', 'en-US'] as const)('em %s mostra o erro com nova tentativa, sem travar as ações', async (locale) => {
    idioma.atual = locale;
    const text = vinculoText[locale];
    const cliente = { consultar: vi.fn<() => Promise<ConsultaAssinaturaProfissional>>().mockRejectedValue(new Error('rede')) };
    await abrirVinculos({ avaliacoes: avaliacoes(), assinatura: cliente });
    expect(alertas()).toContain(text.erroAssinatura);
    await tocar(avaliacaoText[locale].avaliacoes);
    expect(botao(avaliacaoText[locale].nova)!.props.disabled).toBe(false);

    // A nova tentativa responde "em consulta": o erro some e as ações passam a ficar suspensas.
    cliente.consultar.mockResolvedValue({ acesso: 'em-consulta' } as ConsultaAssinaturaProfissional);
    await tocar(text.tentarAssinatura);
    expect(cliente.consultar).toHaveBeenCalledTimes(2);
    expect(alertas()).not.toContain(text.erroAssinatura);
    expect(botao(text.tentarAssinatura)).toBeUndefined();
    expect(botao(avaliacaoText[locale].nova)!.props.disabled).toBe(true);
  });

  it('a tentativa que falha de novo mantém o erro e a ação de tentar', async () => {
    const cliente = { consultar: vi.fn(async () => { throw new Error('rede'); }) };
    await abrirVinculos({ assinatura: cliente });
    await tocar(vinculoText['pt-BR'].tentarAssinatura);
    expect(alertas()).toContain(vinculoText['pt-BR'].erroAssinatura);
    expect(botao(vinculoText['pt-BR'].tentarAssinatura)).toBeDefined();
  });

  it('com a assinatura respondendo não há erro nem botão de nova tentativa', async () => {
    await abrirVinculos({ assinatura: assinatura('vigente') });
    expect(alertas()).toHaveLength(0);
    expect(botao(vinculoText['pt-BR'].tentarAssinatura)).toBeUndefined();
  });
});
