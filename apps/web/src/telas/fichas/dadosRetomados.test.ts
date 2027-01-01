import type { AtualizarPrescricao, PrescricaoRecebida, PublicarPrescricao } from '@academia/contracts';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { criarChamada } from '../../api/chamada';
import type { ApiDePrescricoes } from '../../api/prescricoes';
import { FichasPublicadas } from '../alunos/BlocoPlano';
import { periodoDaFicha } from '../alunos/formato';

import { DATA_INCOMPLETA } from './dados';
import { Publicacao } from './publicacao';
import { mensagemDaRecusa } from './publicacaoBase';
import { type Rascunho, rascunhoDaFicha } from './rascunho';
import { Rascunhos } from './rascunhos';

const completos = { objetivo: 'Ganhar força', vigenciaInicio: '2027-01-05', vigenciaFim: '2027-02-01' };
const ficha: PrescricaoRecebida = {
  id: 'f', vinculoId: 'v', autor: { id: 'p', nome: 'Marina' }, aluno: { id: 'a', nome: 'Ana' }, nome: 'Treino A', versao: 3,
  publicadaEm: '2026-12-10T12:00:00.000Z', exercicios: [{ id: 'e', nome: 'Supino', tipo: 'reps_load' }], ...completos,
};
const { objetivo: _o, vigenciaInicio: _i, vigenciaFim: _f, ...fichaSemDados } = ficha;

function montar() {
  const itens = new Map<string, string>();
  const guarda = {
    get length() { return itens.size; }, key: (i: number) => [...itens.keys()][i] ?? null, getItem: (k: string) => itens.get(k) ?? null,
    setItem: (k: string, v: string) => { itens.set(k, v); }, removeItem: (k: string) => { itens.delete(k); },
  };
  const publicar = vi.fn(async (_dados: PublicarPrescricao) => ficha);
  const atualizar = vi.fn(async (_id: string, _dados: AtualizarPrescricao) => ficha);
  const rascunhos = new Rascunhos(guarda, 'c');
  return { montagem: { api: { publicar, atualizar } as unknown as ApiDePrescricoes, rascunhos }, rascunhos, publicar, atualizar };
}
const antigo = (campos: Partial<Rascunho> = {}): Rascunho => ({ ...rascunhoDaFicha(fichaSemDados), nome: 'Em edição', ...campos });

describe('rascunho retomado', () => {
  it('guardado antes de existirem os campos, mostra os da ficha da mesma versão', () => {
    const { montagem, rascunhos } = montar();
    rascunhos.guardar(antigo(), 'v', 'f');
    expect(new Publicacao(montagem, 'v', ficha).estado.rascunho).toMatchObject({ nome: 'Em edição', ...completos });
  });

  it('o que foi apagado ou mudado continua como estava', async () => {
    const { montagem, rascunhos, atualizar } = montar();
    rascunhos.guardar(antigo({ objetivo: '', vigenciaFim: '2027-03-01' }), 'v', 'f');
    const retomada = new Publicacao(montagem, 'v', ficha);
    expect(retomada.estado.rascunho).toMatchObject({ objetivo: '', vigenciaInicio: '2027-01-05', vigenciaFim: '2027-03-01' });
    await retomada.publicar();
    await retomada.confirmar();
    expect(atualizar.mock.calls[0][1]).toMatchObject({ objetivo: null, vigenciaInicio: '2027-01-05', vigenciaFim: '2027-03-01' });
  });

  it('sobre uma versão mais nova, não mistura os dados dela', () => {
    const { montagem, rascunhos } = montar();
    rascunhos.guardar(antigo({ versaoBase: 2 }), 'v', 'f');
    expect(new Publicacao(montagem, 'v', ficha).estado.rascunho).not.toHaveProperty('objetivo');
  });

  it('data que ficou pela metade volta à publicada, e não vira "apagar"', async () => {
    const { montagem, rascunhos, atualizar } = montar();
    rascunhos.guardar(antigo({ ...completos, vigenciaFim: DATA_INCOMPLETA }), 'v', 'f');
    const retomada = new Publicacao(montagem, 'v', ficha);
    expect(retomada.estado.rascunho.vigenciaFim).toBe('2027-02-01');
    await retomada.publicar();
    await retomada.confirmar();
    expect(atualizar.mock.calls[0][1]).toMatchObject(completos);
  });

  it('sem data publicada para voltar, a data pela metade sai do rascunho', () => {
    const { montagem, rascunhos } = montar();
    rascunhos.guardar({ nome: 'Nova', exercicios: [], vigenciaInicio: DATA_INCOMPLETA }, 'v');
    expect(new Publicacao(montagem, 'v').estado.rascunho).not.toHaveProperty('vigenciaInicio');
  });
});

describe('servidor que ainda não aceita os campos', () => {
  const recusa = async (message: string[]) => {
    const { json } = criarChamada('', async () => new Response(JSON.stringify({ message }), { status: 400 }));
    return json('/prescricoes').catch((erro: unknown) => mensagemDaRecusa(erro));
  };

  it('explica o que fazer, e deixa as outras recusas como vieram', async () => {
    const texto = 'O servidor ainda não aceita objetivo e período. Apague esses campos para publicar agora, ou tente de novo quando ele for atualizado.';
    for (const campo of Object.keys(completos)) expect(await recusa([`property ${campo} should not exist`])).toBe(texto);
    expect(await recusa(['property outro should not exist'])).toBe('property outro should not exist');
    expect(await recusa(['O fim do período da ficha não pode ser antes do início.'])).toBe('O fim do período da ficha não pode ser antes do início.');
  });

  it('apagar o que só estava digitado não manda o campo, e a publicação passa', async () => {
    const { montagem, publicar, atualizar } = montar();
    const vazios = { objetivo: '', vigenciaInicio: '', vigenciaFim: '' };
    const nova = new Publicacao(montagem, 'v');
    nova.alterar(() => ({ ...rascunhoDaFicha(fichaSemDados), versaoBase: undefined, ...vazios }));
    await nova.publicar();
    const edicao = new Publicacao(montagem, 'v', fichaSemDados);
    edicao.alterar((atual) => ({ ...atual, ...vazios }));
    await edicao.publicar();
    await edicao.confirmar();
    for (const corpo of [publicar.mock.calls[0][0], atualizar.mock.calls[0][1]]) {
      for (const campo of Object.keys(completos)) expect(corpo).not.toHaveProperty(campo);
    }
  });
});

it('o objetivo mantém as quebras de linha na ficha publicada', () => {
  const saida = renderToStaticMarkup(createElement(FichasPublicadas, {
    estado: { dados: [{ ...ficha, objetivo: 'Força\nResistência' }], carregando: false, falha: null }, onTentar: () => {},
  }));
  expect(saida).toMatch(/<span class="texto-livre">Para que serve: Força\nResistência<\/span>/);
  expect(readFileSync('src/estilo.css', 'utf8')).toMatch(/\.texto-livre \{[^}]*white-space: pre-line/);
});

describe('fuso de quem olha', () => {
  const original = process.env.TZ;
  afterEach(() => { if (original === undefined) delete process.env.TZ; else process.env.TZ = original; });

  it.each([['America/Sao_Paulo', 180], ['Pacific/Kiritimati', -840], ['Pacific/Pago_Pago', 660]])('em %s as datas não mudam de dia', (fuso, atraso) => {
    process.env.TZ = fuso;
    expect(new Date('2027-01-05T00:00:00Z').getTimezoneOffset()).toBe(atraso);
    expect(periodoDaFicha(ficha)).toBe('De 05/01/2027 a 01/02/2027');
  });
});
