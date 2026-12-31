import type { Avaliacao } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AvaliacoesClient } from '../../infrastructure/avaliacoes/AvaliacoesApi';

import { AvaliacoesVinculo } from './AvaliacoesVinculo';
import { EditarAvaliacao } from './EditarAvaliacao';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));
const midia = vi.hoisted(() => ({ pick: vi.fn(), manipulate: vi.fn() }));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), TextInput: host('TextInput'), Modal: host('Modal'),
  StyleSheet: { create: (styles: unknown) => styles }, Platform: { OS: 'android' },
  AppState: { addEventListener: () => ({ remove: () => undefined }) },
}));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('expo-image-picker', () => ({ MediaTypeOptions: { Images: 'images' }, launchImageLibraryAsync: midia.pick }));
vi.mock('expo-image-manipulator', () => ({ ImageManipulator: { manipulate: midia.manipulate }, SaveFormat: { JPEG: 'jpeg' } }));
vi.mock('expo-file-system', () => ({
  Paths: { cache: 'cache://' },
  File: class {
    uri: string;
    exists = true;
    size = 512;
    constructor(path: string) { this.uri = path; }
    delete() { this.exists = false; }
  },
}));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));

const composicao = { dobrasMm: { peito: 12, abdomen: 20, coxa: 18 }, sexo: 'masculino' as const, nascimento: '1990-05-17' };
const novembro: Avaliacao = {
  id: 'av-nov', vinculoId: 'vinculo-1', data: '2026-11-01', publicadaEm: '2026-11-01T14:00:00Z', revisao: 1, pesoKg: 70,
  composicao, gordura: { percentual: 18.2, protocolo: 'jp3' },
  fotos: [{ id: 'f-nov', tipo: 'image/jpeg', tamanho: 1, pose: 'frente' }],
};
const dezembro: Avaliacao = {
  id: 'av-dez', vinculoId: 'vinculo-1', data: '2026-12-01', publicadaEm: '2026-12-01T14:00:00Z', revisao: 1, pesoKg: 72,
  gordura: { percentual: 16.1, protocolo: 'jp7' }, fotos: [{ id: 'f-dez', tipo: 'image/jpeg', tamanho: 1, pose: 'frente' }],
};
const rascunho: Avaliacao = { id: 'av-r', vinculoId: 'vinculo-1', data: '2026-12-20', publicadaEm: null, revisao: 1, fotos: [] };

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  midia.pick.mockReset();
  midia.manipulate.mockReset();
});

const cliente = (parcial: Partial<Record<keyof AvaliacoesClient, unknown>>) =>
  ({ listar: vi.fn(), salvar: vi.fn(), publicar: vi.fn(), corrigir: vi.fn(), anexarFoto: vi.fn(), abrirFoto: vi.fn(), historico: vi.fn(), marcarVista: vi.fn(), ...parcial }) as unknown as AvaliacoesClient;
const textoDe = (node: ReactTestInstance) => node.findAllByType('Text').map((t) => [t.props.children].flat().join('')).join('');
const botoes = () => renderer!.root.findAllByType('Pressable').map(textoDe);
const textos = () => renderer!.root.findAllByType('Text').map((t) => [t.props.children].flat().join(''));
async function tocar(rotulo: string) {
  const node = renderer!.root.findAllByType('Pressable').find((n) => textoDe(n) === rotulo);
  if (!node) throw new Error(`Sem botão "${rotulo}". Há: ${botoes().join(' | ')}`);
  await act(async () => { await node.props.onPress(); });
}
async function digitar(rotulo: string, valor: string) {
  const campo = renderer!.root.findAllByType('TextInput').find((n) => n.props.accessibilityLabel === rotulo);
  if (!campo) throw new Error(`Sem campo "${rotulo}".`);
  await act(async () => { campo.props.onChangeText(valor); });
}
const editar = async (props: Partial<Parameters<typeof EditarAvaliacao>[0]> & { api: AvaliacoesClient }) => {
  await act(async () => {
    renderer = TestRenderer.create(<EditarAvaliacao vinculoId="vinculo-1" onSalvar={vi.fn()} onPublicar={vi.fn()} onVoltar={vi.fn()} {...props} />);
  });
};

describe('avaliação com dobras e % de gordura', () => {
  it('o personal informa dobras, sexo e nascimento, e o rascunho vai com a composição', async () => {
    const api = cliente({ salvar: vi.fn().mockResolvedValue({ ...rascunho, composicao }) });
    await editar({ api, avaliacao: rascunho });
    await digitar('Peito (mm)', '12');
    await digitar('Abdômen (mm)', '20');
    await digitar('Coxa (mm)', '18');
    await tocar('Masculino');
    expect(botoes()).toContain('Masculino · selecionado');
    await digitar('Data de nascimento (AAAA-MM-DD)', '1990-05-17');
    await tocar('Salvar rascunho');
    expect(api.salvar).toHaveBeenCalledWith('vinculo-1', 'av-r', { data: '2026-12-20', composicao });
  });

  it('apagar a composição depois de salvar manda vazio, para o servidor apagar também', async () => {
    const api = cliente({ salvar: vi.fn().mockResolvedValue(rascunho) });
    await editar({ api, avaliacao: rascunho });
    await digitar('Coxa (mm)', '18');
    await tocar('Salvar rascunho');
    expect(api.salvar).toHaveBeenLastCalledWith('vinculo-1', 'av-r', { data: '2026-12-20', composicao: { dobrasMm: { coxa: 18 } } });
    await digitar('Coxa (mm)', '');
    await tocar('Salvar rascunho');
    expect(api.salvar).toHaveBeenLastCalledWith('vinculo-1', 'av-r', { data: '2026-12-20', composicao: {} });
  });

  it('mesmo que o primeiro envio falhe, esvaziar depois manda vazio (o servidor pode ter gravado)', async () => {
    const api = cliente({ salvar: vi.fn().mockRejectedValueOnce(new Error('sem resposta')).mockResolvedValue(rascunho) });
    await editar({ api, avaliacao: rascunho });
    await digitar('Coxa (mm)', '18');
    await tocar('Salvar rascunho');
    await digitar('Coxa (mm)', '');
    await tocar('Salvar rascunho');
    expect(api.salvar).toHaveBeenLastCalledWith('vinculo-1', 'av-r', { data: '2026-12-20', composicao: {} });
  });

  it('nascimento depois da data da avaliação mostra o erro no campo e não envia', async () => {
    const api = cliente({});
    await editar({ api, avaliacao: rascunho });
    await digitar('Data de nascimento (AAAA-MM-DD)', '2090-05-17');
    await tocar('Salvar rascunho');
    expect(api.salvar).not.toHaveBeenCalled();
    expect(textos()).toContain('Informe uma data de nascimento válida no formato AAAA-MM-DD, anterior à data da avaliação.');
  });

  it('dobra fora do limite mostra o erro e não envia', async () => {
    const api = cliente({});
    await editar({ api, avaliacao: rascunho });
    await digitar('Coxa (mm)', '300');
    await tocar('Salvar rascunho');
    expect(api.salvar).not.toHaveBeenCalled();
    expect(textos()).toContain('Informe a dobra em milímetros, de 0 a 150.');
  });

  it('avaliação nova já abre com sexo e nascimento da avaliação anterior', async () => {
    const api = cliente({ salvar: vi.fn().mockResolvedValue(rascunho) });
    await editar({ api, anterior: novembro });
    expect(botoes()).toContain('Masculino · selecionado');
    const nascimento = renderer!.root.findAllByType('TextInput').find((n) => n.props.accessibilityLabel === 'Data de nascimento (AAAA-MM-DD)');
    expect(nascimento?.props.value).toBe('1990-05-17');
    // Tocar de novo no sexo selecionado desmarca.
    await tocar('Masculino · selecionado');
    expect(botoes()).toContain('Masculino');
  });

  it('a foto vai com a pose escolhida, e sem pose o envio é o de antes', async () => {
    midia.pick.mockResolvedValue({ canceled: false, assets: [{ uri: 'file://original.jpg', width: 800 }] });
    midia.manipulate.mockReturnValue({ resize: () => ({ renderAsync: async () => ({ saveAsync: async () => ({ uri: 'cache://normalizada.jpg' }) }) }) });
    const anexarFoto = vi.fn().mockResolvedValue({ id: 'foto-1' });
    const api = cliente({ anexarFoto });
    const onSalvar = vi.fn();
    await editar({ api, avaliacao: rascunho, onSalvar });
    expect(textos()).toContain('Pose da próxima foto: Sem pose');
    const arquivo = { uri: 'cache://normalizada.jpg', name: 'foto-avaliacao.jpg', type: 'image/jpeg' };

    await tocar('Costas');
    expect(textos()).toContain('Pose da próxima foto: Costas');
    await tocar('Adicionar foto');
    expect(api.anexarFoto).toHaveBeenLastCalledWith('vinculo-1', 'av-r', arquivo, 'costas');
    expect(onSalvar).toHaveBeenLastCalledWith({ ...rascunho, fotos: [{ id: 'foto-1', tipo: 'image/jpeg', tamanho: 512, pose: 'costas' }] });

    // A mesma foto de novo, agora como frente: só a marcação muda.
    await tocar('Frente');
    await tocar('Adicionar foto');
    expect(onSalvar).toHaveBeenLastCalledWith({ ...rascunho, fotos: [{ id: 'foto-1', tipo: 'image/jpeg', tamanho: 512, pose: 'frente' }] });

    await tocar('Frente · selecionado');
    await tocar('Adicionar foto');
    expect(anexarFoto.mock.calls.at(-1)).toEqual(['vinculo-1', 'av-r', arquivo]);
  });
});

describe('avaliações publicadas: gordura, pose e comparação', () => {
  const abrir = async (api: AvaliacoesClient, papel: 'aluno' | 'personal' = 'aluno') => {
    await act(async () => { renderer = TestRenderer.create(<AvaliacoesVinculo api={api} vinculoId="vinculo-1" papel={papel} />); });
    await tocar(papel === 'aluno' ? 'Avaliações publicadas' : 'Avaliações');
  };

  it('o detalhe mostra o percentual de gordura, as dobras e a pose da foto', async () => {
    await abrir(cliente({ listar: vi.fn().mockResolvedValue([novembro]) }));
    await tocar('Avaliação · 01/11/2026');
    expect(textos()).toEqual(expect.arrayContaining(['Gordura corporal', '18,2 % · 3 dobras', 'Dobra: peito', '12 mm']));
    expect(botoes()).toContain('Ver foto 1 · Frente');
    // Uma avaliação só: não há o que comparar.
    expect(botoes()).not.toContain('Comparar avaliações');
  });

  it('com duas publicadas, compara as duas últimas: medidas com a diferença e as fotos da mesma pose', async () => {
    await abrir(cliente({ listar: vi.fn().mockResolvedValue([dezembro, novembro, rascunho]) }), 'personal');
    await tocar('Comparar avaliações');
    expect(botoes()).toEqual(expect.arrayContaining(['Antes: 01/11/2026', 'Depois: 01/12/2026', 'Ver foto · Antes · Frente', 'Ver foto · Depois · Frente']));
    expect(textos()).toEqual(expect.arrayContaining([
      'Peso (kg)', '70 kg → 72 kg (+2 kg)', 'Gordura corporal', '18,2 % → 16,1 % (-2,1 %)', 'Dobra: peito', '12 mm → sem registro', 'Fotos · Frente',
    ]));
    await tocar('Fechar comparação');
    expect(botoes()).not.toContain('Antes: 01/11/2026');
  });

  it('com três publicadas dá para trocar qual avaliação entra em cada lado, sem repetir a do outro', async () => {
    const outubro = { ...novembro, id: 'av-out', data: '2026-10-01', pesoKg: 68, fotos: [] };
    await abrir(cliente({ listar: vi.fn().mockResolvedValue([dezembro, novembro, outubro]) }));
    await tocar('Comparar avaliações');
    await tocar('Antes: 01/11/2026 · trocar');
    expect(botoes()).toContain('Antes: 01/10/2026 · trocar');
    expect(textos()).toContain('68 kg → 72 kg (+4 kg)');
    await tocar('Antes: 01/10/2026 · trocar');
    expect(botoes()).toContain('Antes: 01/11/2026 · trocar');
    // Com "Antes" em novembro, só dezembro é mais nova: "Depois" não tem o que trocar.
    expect(botoes()).toContain('Depois: 01/12/2026');
  });

  it('"Depois" só percorre avaliações mais novas que "Antes": a comparação nunca fica invertida no tempo', async () => {
    const outubro = { ...novembro, id: 'av-out', data: '2026-10-01', pesoKg: 68, fotos: [] };
    await abrir(cliente({ listar: vi.fn().mockResolvedValue([dezembro, novembro, outubro]) }));
    await tocar('Comparar avaliações');
    await tocar('Antes: 01/11/2026 · trocar');
    // "Antes" em outubro: "Depois" alterna entre dezembro e novembro, nunca outubro.
    await tocar('Depois: 01/12/2026 · trocar');
    expect(botoes()).toEqual(expect.arrayContaining(['Antes: 01/10/2026', 'Depois: 01/11/2026 · trocar']));
    expect(textos()).toContain('68 kg → 70 kg (+2 kg)');
    await tocar('Depois: 01/11/2026 · trocar');
    expect(botoes()).toContain('Depois: 01/12/2026 · trocar');
  });
});
