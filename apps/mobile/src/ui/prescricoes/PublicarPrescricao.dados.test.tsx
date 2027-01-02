import type { AtualizarPrescricao, PrescricaoRecebida, PublicarPrescricao as Publicacao } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';
import { PrescricoesOffline } from '../../infrastructure/prescricoes/PrescricoesOffline';
import { SQLitePrescricoesLocais } from '../../infrastructure/prescricoes/SQLitePrescricoesLocais';
import { createTestDatabase } from '../../test/db-setup';

import { prescricaoText } from './prescricaoText';
import { PublicarPrescricao } from './PublicarPrescricao';

const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (styles: unknown) => styles }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR', useT: () => (key: string) => key }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));

const texto = prescricaoText['pt-BR'];
const completos = { objetivo: 'Ganhar força', vigenciaInicio: '2020-01-05', vigenciaFim: '2020-02-01' };
const ficha: PrescricaoRecebida = {
  id: 'f', vinculoId: 'v', autor: { id: 'p', nome: 'Marina' }, aluno: { id: 'a', nome: 'Ana' }, nome: 'Treino A', versao: 3,
  publicadaEm: '2026-12-10T12:00:00.000Z', exercicios: [{ id: 'supino', nome: 'Supino', tipo: 'reps_load' }], ...completos,
};

let ui: ReactTestRenderer;
afterEach(async () => { await act(async () => { ui.unmount(); }); });
const nos = (tipo: string) => ui.root.findAll((node) => String(node.type) === tipo);
const textos = () => nos('Text').map(({ props }) => [props.children].flat().join(''));
const botoes = (rotulo: string) => nos('Pressable').filter((node) =>
  node.findAll((filho) => String(filho.type) === 'Text').some(({ props }) => props.children === rotulo));
const tocar = (rotulo: string) => act(async () => { await botoes(rotulo).at(-1)!.props.onPress(); });
const campo = (rotulo: string) => nos('TextInput').find(({ props }) => props.accessibilityLabel === rotulo)!.props;
const digitar = (rotulo: string, valor: string) => act(async () => { campo(rotulo).onChangeText(valor); });

async function abrir() {
  const api = {
    vinculosPublicaveis: vi.fn(async () => [{ id: 'v', aluno: { id: 'a', nome: 'Ana' }, emailAluno: 'ana@example.test' }]),
    doVinculo: vi.fn(async () => [ficha]), planosPublicados: vi.fn(async () => []),
    catalogo: vi.fn(async () => [{ id: 'remada', nome: 'Remada', tipo: 'reps_load' }]),
    publicar: vi.fn(async (_dados: Publicacao) => ficha), atualizar: vi.fn(async (_id: string, _dados: AtualizarPrescricao) => ficha),
  };
  await act(async () => { ui = TestRenderer.create(<PublicarPrescricao api={api as unknown as PrescricoesApi} />); });
  await tocar(texto.publicar);
  await tocar('Ana · ana@example.test');
  return api;
}
async function preencherNova() {
  await digitar(texto.nomeFicha, 'Treino B');
  await digitar(texto.nomeExercicio, 'remada');
  await tocar(texto.buscar);
  await tocar(`${texto.adicionar} · Remada`);
}

describe('publicar ficha com objetivo e período', () => {
  it('manda os campos na ficha nova e limpa o formulário', async () => {
    const api = await abrir();
    await preencherNova();
    await digitar(texto.objetivoOpcional, ' Ganhar força ');
    await digitar(texto.vigenciaInicioOpcional, '05012020');
    expect(campo(texto.vigenciaInicioOpcional).value).toBe('05/01/2020');
    await digitar(texto.vigenciaFimOpcional, '01022020');
    await tocar(texto.publicar);
    await tocar(texto.publicarAssimMesmo);
    expect(api.publicar.mock.calls[0][0]).toMatchObject({ nome: 'Treino B', ...completos });
    expect(campo(texto.objetivoOpcional).value).toBe('');
    expect(campo(texto.vigenciaInicioOpcional).value).toBe('');
  });

  it('sem tocar neles, não manda nada, como antes', async () => {
    const api = await abrir();
    await preencherNova();
    await tocar(texto.publicar);
    await tocar(texto.publicarAssimMesmo);
    expect(Object.keys(api.publicar.mock.calls[0][0]).sort()).toEqual(['exercicioIds', 'id', 'nome', 'vinculoId']);
  });

  it('explica a data inválida junto do campo e não publica', async () => {
    const api = await abrir();
    await preencherNova();
    await digitar(texto.vigenciaInicioOpcional, '02022020');
    await digitar(texto.vigenciaFimOpcional, '01022020');
    expect(textos()).toContain(texto.erroPeriodo);
    expect(botoes(texto.publicar).at(-1)!.props.disabled).toBe(true);
    await digitar(texto.vigenciaFimOpcional, '0102');
    // Ainda digitando não é erro; ao sair do campo, é.
    await act(async () => { campo(texto.vigenciaFimOpcional).onFocus(); });
    expect(textos()).not.toContain(texto.erroDataDaFicha);
    await act(async () => { campo(texto.vigenciaFimOpcional).onBlur(); });
    expect(textos()).toContain(texto.erroDataDaFicha);
    expect(api.publicar).not.toHaveBeenCalled();
  });

  it('a edição abre com os valores publicados, e apagar um campo tira só ele', async () => {
    const api = await abrir();
    expect(textos()).toEqual(expect.arrayContaining(['Para que serve · Ganhar força', 'De 05/01/2020 a 01/02/2020']));
    await tocar(texto.editarFicha);
    expect([campo(texto.objetivoOpcional).value, campo(texto.vigenciaInicioOpcional).value, campo(texto.vigenciaFimOpcional).value])
      .toEqual(['Ganhar força', '05/01/2020', '01/02/2020']);
    await digitar(texto.vigenciaFimOpcional, '');
    await tocar(texto.publicarVersao);
    await tocar(texto.publicarAssimMesmo);
    expect(api.atualizar.mock.calls[0]).toEqual(['f', expect.objectContaining({ ...completos, vigenciaFim: null, versaoBase: 3 })]);
  });
});

it('a ficha guardada no aparelho traz os campos sem rede, também quando eles chegam na mesma versão', async () => {
  await abrir();
  const { objetivo: _o, vigenciaInicio: _i, vigenciaFim: _f, ...antiga } = ficha;
  let resposta: () => Promise<PrescricaoRecebida[]> = async () => [antiga];
  const offline = new PrescricoesOffline(new SQLitePrescricoesLocais(createTestDatabase()), () => 'a', () => ({
    recebidas: () => resposta(), consultar: vi.fn(), historico: async () => [], iniciar: vi.fn(), sincronizar: vi.fn(),
  }));
  await offline.recebidas();
  resposta = async () => [ficha];
  await offline.recebidas();
  resposta = () => Promise.reject(new TypeError('Sem rede'));
  expect(await offline.recebidas()).toEqual([ficha]);
});
