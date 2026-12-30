import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type FotoDeProgresso, FotoSemPermissaoError, type OrigemDaFoto, type Pose } from '../../domain/fotos/fotosDeProgresso';

import { FotosCard, type FotosDependencies } from './FotosCard';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  Modal: (props: { visible: boolean; children?: ReactNode }) => (props.visible ? createElement('Modal', null, props.children) : null),
  StyleSheet: { create: (s: unknown) => s },
  Platform: { OS: 'android' },
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('@react-native-community/datetimepicker', () => ({ default: host('DateTimePicker') }));
vi.mock('../shared/components/ConfirmDialog', () => ({
  ConfirmDialog: (props: { visible: boolean }) => (props.visible ? createElement('ConfirmDialog', props) : null),
}));
vi.mock('../shared/i18n', () => ({
  useT: () => (key: string, opcoes?: Record<string, unknown>) => (opcoes ? `${key}|${Object.values(opcoes).join(',')}` : key),
  useLocale: () => 'pt-BR',
}));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
const aba = vi.hoisted(() => ({ ativa: true }));
vi.mock('../shared/tabActivity', () => ({ useTabActive: () => aba.ativa }));

const AGORA = new Date(2026, 11, 30, 10);
let guardadas: FotoDeProgresso[];
let versao: number;
let adicionar: ReturnType<typeof vi.fn<(origem: OrigemDaFoto, data: string, pose: Pose) => Promise<FotoDeProgresso | null>>>;
let deps: FotosDependencies;

const foto = (data: string, pose: Pose): FotoDeProgresso => ({ data, pose, uri: `file:///${data}_${pose}_0.jpg` });

beforeEach(() => {
  aba.ativa = true;
  guardadas = [];
  versao = 0;
  adicionar = vi.fn(async (_origem: OrigemDaFoto, data: string, pose: Pose) => {
    const nova = { data, pose, uri: `file:///${data}_${pose}_${++versao}.jpg` };
    guardadas = [...guardadas.filter((f) => !(f.data === data && f.pose === pose)), nova];
    return nova;
  });
  deps = {
    fotos: {
      listar: async () => [...guardadas],
      adicionar,
      remover: async (alvo) => { guardadas = guardadas.filter((f) => !(f.data === alvo.data && f.pose === alvo.pose)); },
    },
    now: () => AGORA,
    registrarErro: vi.fn(),
  };
});

async function montar(): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = TestRenderer.create(<FotosCard dependencies={deps} />); });
  return renderer;
}
const por = (r: ReactTestRenderer, testID: string) => r.root.findAll((n) => typeof n.type === 'string' && n.props.testID === testID);
const tocar = async (r: ReactTestRenderer, testID: string) => { await act(async () => { por(r, testID)[0].props.onPress(); }); };
const textos = (r: ReactTestRenderer) => r.root.findAll((n) => n.type === 'Text').map((n) => [n.props.children].flat().join(''));
const imagens = (r: ReactTestRenderer, dentroDe?: string) => (dentroDe ? por(r, dentroDe)[0] : r.root)
  .findAll((n) => n.type === 'Image').map((n) => (n.props.source as { uri: string }).uri);

describe('FotosCard', () => {
  it('sem fotos, convida a fotografar, avisa da privacidade e não oferece comparação', async () => {
    const r = await montar();
    expect(textos(r)).toEqual(expect.arrayContaining(['fotos.vazio', 'fotos.privacidade']));
    expect(por(r, 'fotos-comparar')).toHaveLength(0);
    expect(textos(r)).not.toContain('fotos.comparacaoIndisponivel');
  });

  it('adiciona pela galeria no dia de hoje e mostra a miniatura ao concluir', async () => {
    const r = await montar();
    await tocar(r, 'fotos-adicionar');
    await tocar(r, 'fotos-galeria-frente');

    expect(adicionar).toHaveBeenCalledWith('galeria', '2026-12-30', 'frente');
    expect(imagens(r, 'fotos-pose-frente')).toEqual(['file:///2026-12-30_frente_1.jpg']);
    expect(por(r, 'fotos-excluir-frente')).toHaveLength(1);
    expect(por(r, 'fotos-excluir-costas')).toHaveLength(0);

    await tocar(r, 'fotos-camera-costas');
    expect(adicionar).toHaveBeenLastCalledWith('camera', '2026-12-30', 'costas');

    await tocar(r, 'fotos-concluir');
    expect(por(r, 'fotos-concluir')).toHaveLength(0);
    expect(por(r, 'fotos-miniatura-frente')).toHaveLength(1);
    expect(por(r, 'fotos-miniatura-costas')).toHaveLength(1);
    expect(por(r, 'fotos-miniatura-ladoDireito')).toHaveLength(0);
    // Um dia só: ainda não há o que comparar, e a tela explica.
    expect(textos(r)).toContain('fotos.comparacaoIndisponivel');
  });

  it('trocar a data no editor grava a foto no dia escolhido', async () => {
    const r = await montar();
    await tocar(r, 'fotos-adicionar');
    await tocar(r, 'fotos-data');
    const seletor = r.root.findAll((n) => n.type === 'DateTimePicker')[0];
    expect(seletor.props.maximumDate).toBe(AGORA);
    await act(async () => { seletor.props.onChange({}, new Date(2026, 10, 15, 9)); });
    expect(r.root.findAll((n) => n.type === 'DateTimePicker')).toHaveLength(0);

    await tocar(r, 'fotos-galeria-ladoEsquerdo');
    expect(adicionar).toHaveBeenCalledWith('galeria', '2026-11-15', 'ladoEsquerdo');

    // Fechar o seletor sem escolher mantém o dia.
    await tocar(r, 'fotos-data');
    await act(async () => { r.root.findAll((n) => n.type === 'DateTimePicker')[0].props.onChange({}, undefined); });
    await tocar(r, 'fotos-galeria-frente');
    expect(adicionar).toHaveBeenLastCalledWith('galeria', '2026-11-15', 'frente');
  });

  it('desistir na galeria não muda nada nem mostra erro', async () => {
    adicionar.mockResolvedValueOnce(null);
    const r = await montar();
    await tocar(r, 'fotos-adicionar');
    await tocar(r, 'fotos-galeria-frente');
    expect(por(r, 'fotos-erro')).toHaveLength(0);
    expect(imagens(r)).toEqual([]);
  });

  it('câmera sem permissão explica o que fazer; outra falha é registrada', async () => {
    const r = await montar();
    await tocar(r, 'fotos-adicionar');

    adicionar.mockRejectedValueOnce(new FotoSemPermissaoError());
    await tocar(r, 'fotos-camera-frente');
    expect(textos(r)).toContain('fotos.erro.semPermissao');
    expect(deps.registrarErro).not.toHaveBeenCalled();

    const falha = new Error('disco cheio');
    adicionar.mockRejectedValueOnce(falha);
    await tocar(r, 'fotos-galeria-frente');
    expect(textos(r)).toContain('fotos.erro.salvar');
    expect(deps.registrarErro).toHaveBeenCalledWith('fotos.adicionar', falha);

    // A tentativa seguinte limpa o erro e libera os botões.
    await tocar(r, 'fotos-galeria-frente');
    expect(por(r, 'fotos-erro')).toHaveLength(0);
    expect(por(r, 'fotos-galeria-frente')[0].props.disabled).toBe(false);
  });

  it('enquanto uma foto é guardada, os outros botões ficam travados', async () => {
    let liberar!: (f: FotoDeProgresso | null) => void;
    adicionar.mockImplementationOnce(() => new Promise((resolve) => { liberar = resolve; }));
    const r = await montar();
    await tocar(r, 'fotos-adicionar');
    await tocar(r, 'fotos-galeria-frente');

    expect(por(r, 'fotos-camera-costas')[0].props.disabled).toBe(true);
    expect(textos(r)).toContain('fotos.salvando');
    await tocar(r, 'fotos-camera-costas');
    expect(adicionar).toHaveBeenCalledTimes(1);

    await act(async () => { liberar(null); });
    expect(por(r, 'fotos-camera-costas')[0].props.disabled).toBe(false);
  });

  it('exclui só depois da confirmação', async () => {
    guardadas = [foto('2026-12-30', 'frente'), foto('2026-12-30', 'costas')];
    const r = await montar();
    await tocar(r, 'fotos-abrir-dia');
    await tocar(r, 'fotos-excluir-frente');

    const dialogo = () => r.root.findAll((n) => n.type === 'ConfirmDialog');
    expect(dialogo()).toHaveLength(1);
    await act(async () => { dialogo()[0].props.onCancel(); });
    expect(guardadas).toHaveLength(2);

    await tocar(r, 'fotos-excluir-frente');
    await act(async () => { dialogo()[0].props.onConfirm(); });
    expect(guardadas.map((f) => f.pose)).toEqual(['costas']);
    expect(por(r, 'fotos-excluir-frente')).toHaveLength(0);
  });

  it('falha ao excluir é registrada e avisada', async () => {
    guardadas = [foto('2026-12-30', 'frente')];
    const falha = new Error('travou');
    deps.fotos.remover = async () => { throw falha; };
    const r = await montar();
    await tocar(r, 'fotos-abrir-dia');
    await tocar(r, 'fotos-excluir-frente');
    await act(async () => { r.root.findAll((n) => n.type === 'ConfirmDialog')[0].props.onConfirm(); });
    expect(deps.registrarErro).toHaveBeenCalledWith('fotos.excluir', falha);
    expect(textos(r)).toContain('fotos.erro.excluir');
  });

  it('mostra o dia mais recente e troca de dia pelo seletor', async () => {
    guardadas = [foto('2026-10-01', 'costas'), foto('2026-12-01', 'frente')];
    const r = await montar();
    expect(por(r, 'fotos-dia-2026-12-01')[0].props.accessibilityState).toEqual({ selected: true });
    expect(por(r, 'fotos-miniatura-frente')).toHaveLength(1);

    await tocar(r, 'fotos-dia-2026-10-01');
    expect(por(r, 'fotos-miniatura-frente')).toHaveLength(0);
    expect(por(r, 'fotos-miniatura-costas')).toHaveLength(1);

    // Tocar nas miniaturas abre o editor daquele dia.
    await tocar(r, 'fotos-abrir-dia');
    await tocar(r, 'fotos-galeria-frente');
    expect(adicionar).toHaveBeenCalledWith('galeria', '2026-10-01', 'frente');
  });

  it('compara do primeiro ao último dia e deixa escolher pose e datas', async () => {
    guardadas = [
      foto('2026-10-01', 'frente'), foto('2026-11-01', 'frente'), foto('2026-12-01', 'frente'),
      foto('2026-10-01', 'costas'), foto('2026-12-01', 'costas'),
      foto('2026-12-01', 'ladoDireito'),
    ];
    const r = await montar();
    await tocar(r, 'fotos-comparar');

    // Só entram as poses fotografadas em dois dias.
    expect(por(r, 'fotos-comparar-pose-frente')).toHaveLength(1);
    expect(por(r, 'fotos-comparar-pose-costas')).toHaveLength(1);
    expect(por(r, 'fotos-comparar-pose-ladoDireito')).toHaveLength(0);
    expect(imagens(r, 'fotos-lado-antes')).toEqual(['file:///2026-10-01_frente_0.jpg']);
    expect(imagens(r, 'fotos-lado-depois')).toEqual(['file:///2026-12-01_frente_0.jpg']);

    await tocar(r, 'fotos-antes-2026-11-01');
    expect(imagens(r, 'fotos-lado-antes')).toEqual(['file:///2026-11-01_frente_0.jpg']);
    await tocar(r, 'fotos-depois-2026-11-01');
    expect(imagens(r, 'fotos-lado-depois')).toEqual(['file:///2026-11-01_frente_0.jpg']);

    // Trocar de pose volta ao par primeiro/último da nova pose.
    await tocar(r, 'fotos-comparar-pose-costas');
    expect(por(r, 'fotos-antes-2026-11-01')).toHaveLength(0);
    expect(imagens(r, 'fotos-lado-antes')).toEqual(['file:///2026-10-01_costas_0.jpg']);
    expect(imagens(r, 'fotos-lado-depois')).toEqual(['file:///2026-12-01_costas_0.jpg']);

    await tocar(r, 'fotos-fechar-comparacao');
    expect(por(r, 'fotos-lado-antes')).toHaveLength(0);
  });

  it('recarrega ao voltar para a aba e registra falha de leitura', async () => {
    aba.ativa = false;
    const r = await montar();
    expect(textos(r)).toContain('fotos.vazio');

    guardadas = [foto('2026-12-30', 'frente')];
    aba.ativa = true;
    await act(async () => { r.update(<FotosCard dependencies={deps} />); });
    expect(por(r, 'fotos-miniatura-frente')).toHaveLength(1);

    const falha = new Error('sem acesso');
    const quebrado = { ...deps, fotos: { ...deps.fotos, listar: async () => { throw falha; } } };
    await act(async () => { r.update(<FotosCard dependencies={quebrado} />); });
    expect(deps.registrarErro).toHaveBeenCalledWith('fotos.carregar', falha);
  });

  it('falha na primeira leitura não se passa por "sem fotos" e oferece nova tentativa', async () => {
    let falhar = true;
    guardadas = [foto('2026-12-30', 'frente')];
    deps.fotos.listar = async () => {
      if (falhar) throw new Error('sem acesso');
      return [...guardadas];
    };
    const r = await montar();
    expect(textos(r)).toContain('fotos.erro.ler');
    expect(textos(r)).not.toContain('fotos.vazio');

    falhar = false;
    await tocar(r, 'fotos-tentar');
    expect(textos(r)).not.toContain('fotos.erro.ler');
    expect(por(r, 'fotos-miniatura-frente')).toHaveLength(1);
  });

  it('a confirmação de exclusão abre dentro do editor e as fotos não vão para o cache de disco', async () => {
    guardadas = [foto('2026-12-30', 'frente')];
    const r = await montar();
    await tocar(r, 'fotos-abrir-dia');
    await tocar(r, 'fotos-excluir-frente');
    const editor = r.root.findAll((n) => n.type === 'Modal')[0];
    expect(editor.findAll((n) => n.type === 'ConfirmDialog')).toHaveLength(1);
    for (const imagem of r.root.findAll((n) => n.type === 'Image')) expect(imagem.props.cachePolicy).toBe('none');
  });
});
