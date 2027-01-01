import { describe, expect, it } from 'vitest';

import type { Pedido } from '../../api/cadastros';
import { ErroDaApi } from '../../api/cliente';

import { espera, formatarDia, hojeIso, mensagemDeFalha, montarDecisao, type Rascunho, rodadaDoPedido, rotuloDaRevalidacao } from './decisao';

const HOJE = '2026-12-30';
const pedido = (over: Partial<Pedido> = {}): Pedido => ({
  id: 'p1', nome: 'Ana Lima', numeroRegistro: '012345-G/SP', conselhoRegional: 'CREF4/SP',
  estado: 'PENDENTE', solicitadoEm: '2026-12-27T10:00:00.000Z', revisadoEm: null, temCip: true, ...over,
});
const rascunho = (over: Partial<Rascunho> = {}): Rascunho => ({ resultado: 'APROVADO', motivo: '', validadeCip: '', ...over });

describe('montar a decisão', () => {
  it('aprovar exige a validade da CIP', () => {
    expect(montarDecisao(pedido(), rascunho(), HOJE)).toEqual({ ok: false, erro: 'Informe a data de validade que está na CIP.' });
    expect(montarDecisao(pedido(), rascunho({ validadeCip: '2027-02-31' }), HOJE)).toMatchObject({ ok: false });
  });

  it('não aprova com CIP vencida, mas aceita a que vence hoje', () => {
    expect(montarDecisao(pedido(), rascunho({ validadeCip: '2026-12-29' }), HOJE)).toMatchObject({ ok: false });
    expect(montarDecisao(pedido(), rascunho({ validadeCip: HOJE }), HOJE)).toEqual({
      ok: true, decisao: { resultado: 'APROVADO', validadeCip: HOJE },
    });
  });

  it('devolver e pedir a CIP exigem motivo; recusar não', () => {
    expect(montarDecisao(pedido(), rascunho({ resultado: 'DEVOLVIDO', motivo: '   ' }), HOJE)).toMatchObject({ ok: false });
    expect(montarDecisao(pedido(), rascunho({ resultado: 'CIP_SOLICITADA' }), HOJE)).toMatchObject({ ok: false });
    expect(montarDecisao(pedido(), rascunho({ resultado: 'RECUSADO' }), HOJE)).toEqual({ ok: true, decisao: { resultado: 'RECUSADO' } });
  });

  it('apara o motivo e não manda a validade fora da aprovação', () => {
    expect(montarDecisao(pedido(), rascunho({ resultado: 'DEVOLVIDO', motivo: '  Número não confere.  ', validadeCip: '2027-01-01' }), HOJE))
      .toEqual({ ok: true, decisao: { resultado: 'DEVOLVIDO', motivo: 'Número não confere.' } });
  });

  it('recusa motivo acima de 500 caracteres', () => {
    expect(montarDecisao(pedido(), rascunho({ resultado: 'RECUSADO', motivo: 'a'.repeat(501) }), HOJE)).toMatchObject({ ok: false });
    expect(montarDecisao(pedido(), rascunho({ resultado: 'RECUSADO', motivo: 'a'.repeat(500) }), HOJE)).toMatchObject({ ok: true });
  });

  it('a partir da segunda rodada, manda a rodada que a pessoa viu', () => {
    expect(montarDecisao(pedido({ rodada: 3 }), rascunho({ resultado: 'RECUSADO' }), HOJE))
      .toEqual({ ok: true, decisao: { resultado: 'RECUSADO', rodada: 3 } });
  });
});

describe('textos da fila', () => {
  it('traduz as falhas da API', () => {
    expect(mensagemDeFalha(new ErroDaApi(0, 'x'))).toMatch(/Sem resposta/);
    expect(mensagemDeFalha(new ErroDaApi(401, 'x'))).toMatch(/sessão acabou/);
    expect(mensagemDeFalha(new ErroDaApi(403, 'x'))).toMatch(/não pode revisar/);
    expect(mensagemDeFalha(new ErroDaApi(404, 'x'))).toMatch(/não existe mais/);
    expect(mensagemDeFalha(new ErroDaApi(409, 'x'))).toMatch(/mudou/);
    expect(mensagemDeFalha(new ErroDaApi(400, 'Para aprovar, informe a data.'))).toBe('Para aprovar, informe a data.');
    expect(mensagemDeFalha(new ErroDaApi(500, 'x'))).toMatch(/Tente de novo/);
    expect(mensagemDeFalha(new Error('qualquer'))).toMatch(/Tente de novo/);
  });

  it('formata o dia sem depender de fuso', () => {
    expect(formatarDia('2027-06-30')).toBe('30/06/2027');
    expect(formatarDia('2026-12-27T23:59:00.000Z')).toBe('27/12/2026');
  });

  it('diz há quanto tempo o pedido espera', () => {
    const agora = new Date('2026-12-30T12:00:00.000Z');
    expect(espera('2026-12-30T09:00:00.000Z', agora)).toBe('hoje');
    expect(espera('2026-12-29T09:00:00.000Z', agora)).toBe('há 1 dia');
    expect(espera('2026-12-20T09:00:00.000Z', agora)).toBe('há 10 dias');
    expect(espera('lixo', agora)).toBe('hoje');
  });

  it('nomeia o motivo da revalidação e a rodada', () => {
    expect(rotuloDaRevalidacao('VENCIMENTO')).toBe('CIP vencida');
    expect(rotuloDaRevalidacao('ANUAL')).toBe('Revisão anual');
    expect(rotuloDaRevalidacao('SEM_VALIDADE')).toBe('Sem validade registrada');
    expect(rodadaDoPedido(pedido())).toBe(1);
    expect(rodadaDoPedido(pedido({ rodada: 2 }))).toBe(2);
  });

  it('hoje sai no dia local, com zeros à esquerda', () => {
    expect(hojeIso(new Date(2027, 0, 5, 23, 30))).toBe('2027-01-05');
  });
});
