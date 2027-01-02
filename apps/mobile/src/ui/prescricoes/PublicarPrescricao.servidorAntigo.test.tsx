import type { PrescricaoRecebida } from '@academia/contracts';
import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';

import { mascararData } from './dadosDaFicha';
import { periodoDaFicha } from './fichaRecebida';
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
const ficha: PrescricaoRecebida = {
  id: 'f', vinculoId: 'v', autor: { id: 'p', nome: 'Marina' }, aluno: { id: 'a', nome: 'Ana' }, nome: 'Treino A', versao: 3,
  publicadaEm: '2026-12-10T12:00:00.000Z', exercicios: [{ id: 'supino', nome: 'Supino', tipo: 'reps_load' }],
};

let ui: ReactTestRenderer | undefined;
const nos = (tipo: string) => ui!.root.findAll((node) => String(node.type) === tipo);
const textos = () => nos('Text').map(({ props }) => [props.children].flat().join(''));
const tocar = (rotulo: string) => act(async () => {
  await nos('Pressable').filter((node) => node.findAll((filho) => String(filho.type) === 'Text').some(({ props }) => props.children === rotulo))
    .at(-1)!.props.onPress();
});
const campo = (rotulo: string) => nos('TextInput').find(({ props }) => props.accessibilityLabel === rotulo)!.props;
const digitar = (rotulo: string, valor: string) => act(async () => { campo(rotulo).onChangeText(valor); });

/** A API real do app diante de um servidor que responde a publicação com `mensagem`, ou a aceita. */
async function editarFicha(mensagem?: string[]) {
  const corpos: Record<string, unknown>[] = [];
  const respostas: Record<string, unknown> = {
    '/vinculos-publicaveis': [{ id: 'v', aluno: { id: 'a', nome: 'Ana' }, emailAluno: 'ana@example.test' }], '/vinculos/v': [ficha], '/f/versoes': ficha,
  };
  const api = new PrescricoesApi('', async () => 't', async (url, init) => {
    const caminho = String(url).replace('/prescricoes', '');
    if (caminho === '/f/versoes') {
      corpos.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      if (mensagem) return new Response(JSON.stringify({ message: mensagem }), { status: 400 });
    }
    return new Response(JSON.stringify(respostas[caminho] ?? []));
  });
  await act(async () => { ui = TestRenderer.create(<PublicarPrescricao api={api} />); });
  await tocar(texto.publicar);
  await tocar('Ana · ana@example.test');
  await tocar(texto.editarFicha);
  return corpos;
}

afterEach(async () => { await act(async () => { ui?.unmount(); }); ui = undefined; });

describe('servidor que ainda não aceita objetivo e período', () => {
  it('diz o que fazer', async () => {
    await editarFicha(['property objetivo should not exist', 'property vigenciaFim should not exist']);
    await digitar(texto.objetivoOpcional, 'Força');
    await tocar(texto.publicarVersao);
    await tocar(texto.publicarAssimMesmo);
    expect(textos()).toContain(texto.erroServidorSemDadosDaFicha);
    expect(textos()).not.toContain(texto.erroPublicar);
  });

  it.each([[['property outro should not exist']], [['property objetivo should not exist', 'nome inválido']], [['O fim do período não pode ser antes.']]])(
    'não esconde outra recusa: %j', async (mensagem) => {
      await editarFicha(mensagem);
      await digitar(texto.objetivoOpcional, 'Força');
      await tocar(texto.publicarVersao);
      await tocar(texto.publicarAssimMesmo);
      expect(textos()).toContain(texto.erroPublicar);
    });

  it('apagar o que só estava digitado não manda o campo', async () => {
    const corpos = await editarFicha();
    await digitar(texto.objetivoOpcional, 'Força');
    await digitar(texto.objetivoOpcional, '');
    await digitar(texto.vigenciaFimOpcional, '01');
    await digitar(texto.vigenciaFimOpcional, '');
    await tocar(texto.publicarVersao);
    await tocar(texto.publicarAssimMesmo);
    expect(Object.keys(corpos[0]).sort()).toEqual(['exercicioIds', 'nome', 'versaoBase']);
  });
});

describe('digitar a data', () => {
  it('quem volta ao campo com erro ouve o erro', async () => {
    await editarFicha();
    expect(campo(texto.vigenciaInicioOpcional).accessibilityHint).toBeUndefined();
    await digitar(texto.vigenciaInicioOpcional, '0501');
    expect(campo(texto.vigenciaInicioOpcional).accessibilityHint).toBe(texto.erroDataDaFicha);
    await act(async () => { campo(texto.vigenciaInicioOpcional).onFocus(); });
    expect(campo(texto.vigenciaInicioOpcional).accessibilityHint).toBe(texto.erroDataDaFicha);
  });

  it('corrigir um dígito no meio não reescreve o texto, e por isso o cursor fica onde está', () => {
    for (const meio of ['05/1/2027', '05//2027', '5/01/2027', '/01/2027', '05/01/227', '5/01']) expect(mascararData(meio)).toBe(meio);
    expect(['05/01/', '05/', '05/012', '05012027', 'ab05'].map(mascararData)).toEqual(['05/01', '05', '05/01/2', '05/01/2027', '05']);
  });
});

describe('fuso do aparelho', () => {
  const original = process.env.TZ;
  afterEach(() => { if (original === undefined) delete process.env.TZ; else process.env.TZ = original; });

  it.each([['America/Sao_Paulo', 180], ['Pacific/Kiritimati', -840], ['Pacific/Pago_Pago', 660]])('em %s as datas não mudam de dia', (fuso, atraso) => {
    process.env.TZ = fuso;
    expect(new Date('2027-01-05T00:00:00Z').getTimezoneOffset()).toBe(atraso);
    expect(periodoDaFicha({ ...ficha, vigenciaInicio: '2027-01-05', vigenciaFim: '2027-02-01' }, 'pt-BR', texto, new Date('2020-06-01T12:00:00Z')))
      .toBe('De 05/01/2027 a 01/02/2027');
  });
});
