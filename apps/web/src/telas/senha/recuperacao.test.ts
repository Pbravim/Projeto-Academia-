import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ErroDaApi } from '../../api/cliente';
import { Entrar } from '../Entrar';

import { type EstadoDaRecuperacao, RecuperacaoDeSenha } from './recuperacao';
import { TelaDeRecuperacao } from './RecuperarSenha';

const email = 'conta@example.test';
const codigo = 'abcd'.repeat(6);
const senhaFake = (tamanho = 12) => 'n'.repeat(tamanho);

function montar() {
  const api = { pedirCodigo: vi.fn(async (_email: string) => undefined), redefinir: vi.fn(async (_e: string, _c: string, _s: string) => undefined) };
  return { api, recuperacao: new RecuperacaoDeSenha(api) };
}

describe('recuperação de senha', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('do e-mail ao código e à senha nova', async () => {
    const { api, recuperacao } = montar();
    const avisos = vi.fn();
    recuperacao.acompanhar(avisos);
    await recuperacao.pedir(` ${email} `);
    expect(api.pedirCodigo).toHaveBeenCalledWith(email);
    expect(recuperacao.estado).toEqual({ passo: 'codigo', email, enviando: false, falha: null, esperando: true });
    await expect(recuperacao.redefinir(` ${codigo} `, senhaFake())).resolves.toBe(true);
    expect(api.redefinir).toHaveBeenCalledWith(email, codigo, senhaFake());
    expect(avisos).toHaveBeenCalled();
  });

  it('confere o código e a senha antes de gastar uma tentativa', async () => {
    const { api, recuperacao } = montar();
    await recuperacao.pedir(email);
    await expect(recuperacao.redefinir('123', senhaFake())).resolves.toBe(false);
    expect(recuperacao.estado.falha).toBe('O código tem 24 letras e números. Copie-o inteiro do e-mail.');
    for (const tamanho of [7, 73]) {
      await expect(recuperacao.redefinir(codigo, senhaFake(tamanho))).resolves.toBe(false);
      expect(recuperacao.estado.falha).toBe('A senha nova precisa ter de 8 a 72 caracteres; acentos e emojis contam mais de um.');
    }
    await expect(recuperacao.redefinir(codigo, 'é'.repeat(37))).resolves.toBe(false);
    expect(api.redefinir).not.toHaveBeenCalled();
    await expect(recuperacao.redefinir(codigo, 'é'.repeat(36))).resolves.toBe(true);
  });

  it.each([
    [new ErroDaApi(400, 'x', 'CODIGO_SENHA_INVALIDO'), 'Código inválido ou expirado. Confira o mais recente ou peça outro.'],
    [new ErroDaApi(400, 'novaSenha must be...'), 'Confira os dados informados e tente de novo.'],
    [new ErroDaApi(429, 'x'), 'Muitas tentativas em pouco tempo. Aguarde um minuto e tente de novo.'],
    [new ErroDaApi(0, 'x'), 'Sem resposta do servidor. Confira a conexão e tente de novo.'],
    [new ErroDaApi(500, 'x'), 'Não foi possível concluir agora. Tente de novo em instantes.'],
  ])('explica a recusa e continua no passo do código (%#)', async (erro, texto) => {
    const { api, recuperacao } = montar();
    await recuperacao.pedir(email);
    api.redefinir.mockRejectedValueOnce(erro);
    await expect(recuperacao.redefinir(codigo, senhaFake())).resolves.toBe(false);
    expect(recuperacao.estado).toMatchObject({ passo: 'codigo', enviando: false, falha: texto });
  });

  it('falha ao pedir o código fica no passo do e-mail', async () => {
    const { api, recuperacao } = montar();
    api.pedirCodigo.mockRejectedValueOnce(new ErroDaApi(0, 'x'));
    await recuperacao.pedir(email);
    expect(recuperacao.estado).toMatchObject({ passo: 'email', esperando: false });
    expect(recuperacao.estado.falha).toContain('Sem resposta');
  });

  it('só reenvia depois de um minuto e não envia duas vezes ao mesmo tempo', async () => {
    const { api, recuperacao } = montar();
    await Promise.all([recuperacao.pedir(email), recuperacao.pedir(email)]);
    await recuperacao.pedir(email);
    expect(api.pedirCodigo).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect(recuperacao.estado.esperando).toBe(false);
    await recuperacao.pedir(email);
    expect(api.pedirCodigo).toHaveBeenCalledTimes(2);
  });

  it('ao fechar, não deixa temporizador', async () => {
    const { recuperacao } = montar();
    await recuperacao.pedir(email);
    recuperacao.encerrar();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('telas', () => {
  const nada = () => {};
  const tela = (estado: Partial<EstadoDaRecuperacao>) => renderToStaticMarkup(createElement(TelaDeRecuperacao, {
    estado: { passo: 'email', email: '', enviando: false, falha: null, esperando: false, ...estado },
    emailInicial: email, onPedir: nada, onRedefinir: nada, onVoltar: nada,
  }));
  const rotulado = (html: string, rotulo: string) => {
    const id = new RegExp(`<label for="([^"]+)">${rotulo}</label>`).exec(html)?.[1];
    return id ? new RegExp(`<input[^>]*id="${id}"[^>]*>`).exec(html)?.[0] : undefined;
  };

  it('o passo do e-mail traz o que já estava digitado', () => {
    const html = tela({});
    expect(rotulado(html, 'E-mail')).toContain(`value="${email}"`);
    expect(html).toContain('Enviar código</button>');
    expect(html).toContain('Voltar para entrar</button>');
  });

  it('o passo do código rotula os campos, não diz se a conta existe e segura o reenvio', () => {
    const html = tela({ passo: 'codigo', email, esperando: true });
    expect(rotulado(html, 'Código recebido')).toContain('autoComplete="one-time-code"');
    expect(rotulado(html, 'Senha nova')).toMatch(/type="password".*autoComplete="new-password"|autoComplete="new-password".*type="password"/);
    expect(html).toContain('role="status"');
    expect(html).toContain(`Se ${email} estiver cadastrado, o código chega em instantes`);
    expect(html).toContain('Um novo pedido só vale depois de 1 minuto');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Reenviar código<\/button>/);
  });

  it('a falha é um alerta', () => {
    expect(tela({ falha: 'Deu errado.' })).toMatch(/role="alert"[^>]*>Deu errado\./);
  });

  it('a entrada só oferece quando há como recuperar', () => {
    const entrar = (senha?: ReturnType<typeof montar>['api']) => renderToStaticMarkup(createElement(Entrar, { erro: null, onEntrar: async () => {}, senha }));
    expect(entrar(montar().api)).toContain('Esqueci minha senha</button>');
    expect(entrar()).not.toContain('Esqueci minha senha');
  });
});
