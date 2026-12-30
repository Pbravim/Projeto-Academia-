import { describe, expect, it } from 'vitest';

import { ErroDaApi } from '../../api/cliente';
import type { ContaDoPiloto, Liberacao } from '../../api/piloto';

import { acaoPossivel, aplicarEstado, mensagemDeFalha, situacao } from './situacao';

const liberacao = (revogadoEm: string | null = null): Liberacao => ({
  concedidoPor: 'op', concedidoEm: '2026-11-25T10:00:00.000Z', revogadoPor: revogadoEm ? 'op' : null, revogadoEm,
});
const conta = (over: Partial<ContaDoPiloto> = {}): ContaDoPiloto => ({
  userId: 'u1', nome: 'Ana Lima', numeroRegistro: '012345-G/SP', conselhoRegional: 'CREF4/SP',
  estadoCadastro: 'APROVADO', acessoLiberado: false, ultimaLiberacao: null, ...over,
});

describe('piloto: o que a equipe pode fazer', () => {
  it('cadastro aprovado sem liberação ativa pode ser liberado', () => {
    expect(acaoPossivel(conta())).toBe('liberar');
    expect(acaoPossivel(conta({ ultimaLiberacao: liberacao('2026-12-01T10:00:00.000Z') }))).toBe('liberar');
  });

  it('liberação ativa pode ser revogada, mesmo com o cadastro de volta à revisão', () => {
    expect(acaoPossivel(conta({ acessoLiberado: true, ultimaLiberacao: liberacao() }))).toBe('revogar');
    expect(acaoPossivel(conta({ estadoCadastro: 'PENDENTE', ultimaLiberacao: liberacao() }))).toBe('revogar');
  });

  it('cadastro não aprovado e sem liberação ativa não tem ação', () => {
    expect(acaoPossivel(conta({ estadoCadastro: 'PENDENTE', ultimaLiberacao: liberacao('2026-12-01T10:00:00.000Z') }))).toBeNull();
  });
});

describe('piloto: textos', () => {
  it('descreve a situação da conta', () => {
    expect(situacao(conta())).toBe('Nunca liberado');
    expect(situacao(conta({ acessoLiberado: true, ultimaLiberacao: liberacao() }))).toBe('Liberado desde 25/11/2026');
    expect(situacao(conta({ ultimaLiberacao: liberacao('2026-12-01T10:00:00.000Z') }))).toBe('Revogado em 01/12/2026');
    expect(situacao(conta({ estadoCadastro: 'RECUSADO', ultimaLiberacao: liberacao() })))
      .toBe('Liberado em 25/11/2026, mas o cadastro não está aprovado');
  });

  it('traduz as falhas, repassando o motivo da recusa', () => {
    expect(mensagemDeFalha(new ErroDaApi(0, 'x'))).toMatch(/Sem resposta/);
    expect(mensagemDeFalha(new ErroDaApi(401, 'x'))).toMatch(/sessão acabou/);
    expect(mensagemDeFalha(new ErroDaApi(403, 'O cadastro profissional precisa estar aprovado.'))).toBe('O cadastro profissional precisa estar aprovado.');
    expect(mensagemDeFalha(new ErroDaApi(404, 'x'))).toMatch(/não existe mais/);
    expect(mensagemDeFalha(new ErroDaApi(500, 'x'))).toMatch(/Tente de novo/);
    expect(mensagemDeFalha('qualquer')).toMatch(/Tente de novo/);
  });
});

describe('piloto: atualizar a lista com a resposta da API', () => {
  it('troca só o estado da conta alterada e mantém nome e registro', () => {
    const outra = conta({ userId: 'u2', nome: 'Bia' });
    const depois = aplicarEstado([conta(), outra], {
      userId: 'u1', estadoCadastro: 'APROVADO', acessoLiberado: true, ultimaLiberacao: liberacao(),
    });

    expect(depois[0]).toEqual(conta({ acessoLiberado: true, ultimaLiberacao: liberacao() }));
    expect(depois[1]).toBe(outra);
  });
});
