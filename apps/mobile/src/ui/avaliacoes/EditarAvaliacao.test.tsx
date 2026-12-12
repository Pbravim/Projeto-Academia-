import type { Avaliacao } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AvaliacoesApiError, type AvaliacoesClient } from '../../infrastructure/avaliacoes/AvaliacoesApi';

import { EditarAvaliacao } from './EditarAvaliacao';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) =>
  createElement(name, props, props.children),
);
const midia = vi.hoisted(() => ({ pick: vi.fn(), manipulate: vi.fn(), arquivosApagados: [] as string[] }));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), TextInput: host('TextInput'),
  StyleSheet: { create: (styles: unknown) => styles }, Platform: { OS: 'android' },
}));
vi.mock('expo-image-picker', () => ({ MediaTypeOptions: { Images: 'images' }, launchImageLibraryAsync: midia.pick }));
vi.mock('expo-image-manipulator', () => ({
  ImageManipulator: { manipulate: midia.manipulate }, SaveFormat: { JPEG: 'jpeg' },
}));
vi.mock('expo-file-system', () => ({
  File: class {
    uri: string;
    exists = true;
    size = 512;
    constructor(path: string) { this.uri = path; }
    delete() { midia.arquivosApagados.push(this.uri); this.exists = false; }
  },
}));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR' }));

const publicada: Avaliacao = {
  id: 'avaliacao-1', vinculoId: 'vinculo-1', data: '2026-11-25',
  publicadaEm: '2026-11-25T14:00:00Z', revisao: 1, objetivos: 'Ganhar força',
};
const rascunho: Avaliacao = { ...publicada, publicadaEm: null, fotos: [] };

let renderer: ReactTestRenderer | undefined;

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  midia.pick.mockReset();
  midia.manipulate.mockReset();
  midia.arquivosApagados.length = 0;
});

function cliente(parcial: Partial<AvaliacoesClient>) {
  return { listar: vi.fn(), salvar: vi.fn(), publicar: vi.fn(), corrigir: vi.fn(), anexarFoto: vi.fn(), ...parcial } as unknown as AvaliacoesClient;
}

async function montar(props: Partial<Parameters<typeof EditarAvaliacao>[0]> & { api: AvaliacoesClient }) {
  const callbacks = { onSalvar: vi.fn(), onPublicar: vi.fn(), onVoltar: vi.fn() };
  await act(async () => {
    renderer = TestRenderer.create(<EditarAvaliacao vinculoId="vinculo-1" {...callbacks} {...props} />);
  });
  return callbacks;
}

function botao(label: string) {
  return renderer!.root.findAllByType('Pressable').find((node) =>
    node.findAllByType('Text').some((text) => text.props.children === label),
  );
}

async function tocar(label: string) {
  const node = botao(label);
  expect(node, label).toBeDefined();
  await act(async () => { node!.props.onPress(); });
}

function textos() {
  return renderer!.root.findAllByType('Text').map((node) => node.props.children).flat();
}

function imagemNormalizada(uri = 'cache://normalizada.jpg') {
  const saveAsync = vi.fn(async () => ({ uri }));
  midia.manipulate.mockReturnValue({ resize: () => ({ renderAsync: async () => ({ saveAsync }) }) });
  return saveAsync;
}

describe('EditarAvaliacao', () => {
  it('num 409 da correção sem conseguir recarregar, mantém os dados e pede para voltar à lista', async () => {
    const api = cliente({
      corrigir: vi.fn().mockRejectedValue(new AvaliacoesApiError(409)),
      listar: vi.fn().mockRejectedValue(new Error('rede')),
    });
    const { onPublicar } = await montar({ api, avaliacao: publicada, modoCorrecao: true });
    await tocar('Corrigir avaliação');
    await tocar('Confirmar correção');

    expect(textos()).toContain('Outra sessão alterou esta avaliação, mas não foi possível recarregar a versão atual. Volte à lista e tente novamente.');
    expect(onPublicar).not.toHaveBeenCalled();
    expect(botao('Confirmar correção')).toBeUndefined();
  });

  it('num 409 da correção sem a avaliação na lista, trata como falha de recarga', async () => {
    const api = cliente({
      corrigir: vi.fn().mockRejectedValue(new AvaliacoesApiError(409)),
      listar: vi.fn().mockResolvedValue([]),
    });
    await montar({ api, avaliacao: publicada, modoCorrecao: true });
    await tocar('Corrigir avaliação');
    await tocar('Confirmar correção');
    expect(textos()).toContain('Outra sessão alterou esta avaliação, mas não foi possível recarregar a versão atual. Volte à lista e tente novamente.');
  });

  it('após falha ao publicar, entrega a avaliação se ela já aparece publicada', async () => {
    const api = cliente({
      publicar: vi.fn().mockRejectedValue(new Error('timeout')),
      listar: vi.fn().mockResolvedValue([publicada]),
    });
    const { onPublicar } = await montar({ api, avaliacao: rascunho });
    await tocar('Publicar avaliação');
    await tocar('Confirmar publicação');
    expect(onPublicar).toHaveBeenCalledWith(publicada);
    expect(textos()).not.toContain('Não foi possível publicar. Tente novamente.');
  });

  it('após falha ao publicar e ao recarregar, mostra o erro e mantém a confirmação para tentar de novo', async () => {
    const api = cliente({
      publicar: vi.fn().mockRejectedValue(new Error('timeout')),
      listar: vi.fn().mockRejectedValue(new Error('rede')),
    });
    const { onPublicar } = await montar({ api, avaliacao: rascunho });
    await tocar('Publicar avaliação');
    await tocar('Confirmar publicação');
    expect(onPublicar).not.toHaveBeenCalled();
    expect(textos()).toContain('Não foi possível publicar. Tente novamente.');
    expect(botao('Confirmar publicação')?.props.disabled).toBe(false);

    await tocar('Cancelar publicação');
    expect(botao('Confirmar publicação')).toBeUndefined();
    expect(textos()).not.toContain('Não foi possível publicar. Tente novamente.');
  });

  it('não faz nada quando a escolha da foto é cancelada', async () => {
    midia.pick.mockResolvedValue({ canceled: true, assets: [] });
    const api = cliente({});
    await montar({ api, avaliacao: rascunho });
    await tocar('Adicionar foto');
    expect(midia.manipulate).not.toHaveBeenCalled();
    expect(api.anexarFoto).not.toHaveBeenCalled();
    expect(botao('Adicionar foto')?.props.disabled).toBe(false);
  });

  it('acrescenta a foto enviada sem duplicar a que já estava na lista e apaga a cópia temporária', async () => {
    midia.pick.mockResolvedValue({ canceled: false, assets: [{ uri: 'file://original.jpg', width: 4000 }] });
    const saveAsync = imagemNormalizada();
    const api = cliente({ anexarFoto: vi.fn().mockResolvedValueOnce({ id: 'foto-1' }).mockResolvedValueOnce({ id: 'foto-1' }) });
    const { onSalvar } = await montar({ api, avaliacao: rascunho });

    await tocar('Adicionar foto');
    expect(saveAsync).toHaveBeenCalledWith({ compress: 0.9, format: 'jpeg' });
    expect(api.anexarFoto).toHaveBeenCalledWith('vinculo-1', 'avaliacao-1', {
      uri: 'cache://normalizada.jpg', name: 'foto-avaliacao.jpg', type: 'image/jpeg',
    });
    expect(onSalvar).toHaveBeenLastCalledWith({ ...rascunho, fotos: [{ id: 'foto-1', tipo: 'image/jpeg', tamanho: 512 }] });
    expect(textos()).toContain('Rascunho salvo.');
    expect(midia.arquivosApagados).toEqual(['cache://normalizada.jpg']);

    await tocar('Adicionar foto');
    expect(onSalvar).toHaveBeenLastCalledWith({ ...rascunho, fotos: [{ id: 'foto-1', tipo: 'image/jpeg', tamanho: 512 }] });
    expect(textos()).toContain('Fotos anexadas');
  });

  it('mostra o erro da foto quando o envio falha sem conflito e oferece repetir', async () => {
    midia.pick.mockResolvedValue({ canceled: false, assets: [{ uri: 'file://original.jpg', width: 800 }] });
    imagemNormalizada();
    const api = cliente({ anexarFoto: vi.fn().mockRejectedValue(new AvaliacoesApiError(500)) });
    const { onPublicar } = await montar({ api, avaliacao: rascunho });
    await tocar('Adicionar foto');
    expect(api.listar).not.toHaveBeenCalled();
    expect(onPublicar).not.toHaveBeenCalled();
    expect(textos()).toContain('Não foi possível enviar a foto. Escolha a imagem novamente para tentar.');
    expect(botao('Tentar enviar foto novamente')).toBeDefined();
    expect(midia.arquivosApagados).toEqual(['cache://normalizada.jpg']);
  });

  it('num 409 da foto com a avaliação ainda em rascunho, mostra o erro da foto', async () => {
    midia.pick.mockResolvedValue({ canceled: false, assets: [{ uri: 'file://original.jpg', width: 800 }] });
    imagemNormalizada();
    const api = cliente({
      anexarFoto: vi.fn().mockRejectedValue(new AvaliacoesApiError(409)),
      listar: vi.fn().mockResolvedValue([rascunho]),
    });
    const { onPublicar } = await montar({ api, avaliacao: rascunho });
    await tocar('Adicionar foto');
    expect(api.listar).toHaveBeenCalledWith('vinculo-1', 'personal');
    expect(onPublicar).not.toHaveBeenCalled();
    expect(textos()).toContain('Não foi possível enviar a foto. Escolha a imagem novamente para tentar.');
  });
});
