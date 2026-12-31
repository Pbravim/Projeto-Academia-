import { describe, expect, it, vi } from 'vitest';

import { ErroDaApi } from '../../api/cliente';

import { Consulta, mensagemDaFalha } from './consulta';

describe('Consulta', () => {
  it('passa de carregando a dados, avisando quem acompanha', async () => {
    const consulta = new Consulta(async () => [1]);
    const ouvinte = vi.fn();
    const cancelar = consulta.acompanhar(ouvinte);
    expect(consulta.estado).toEqual({ dados: null, carregando: true, falha: null });
    await consulta.carregar();
    expect(consulta.estado).toEqual({ dados: [1], carregando: false, falha: null });
    expect(ouvinte).toHaveBeenCalledTimes(2);
    cancelar();
    await consulta.carregar();
    expect(ouvinte).toHaveBeenCalledTimes(2);
  });

  it('a nova tentativa limpa a falha anterior', async () => {
    const ler = vi.fn(async () => 'ok').mockRejectedValueOnce(new ErroDaApi(0, 'x'));
    const consulta = new Consulta(ler);
    await consulta.carregar();
    expect(consulta.estado.falha).toContain('Sem resposta');
    await consulta.carregar();
    expect(consulta.estado).toEqual({ dados: 'ok', carregando: false, falha: null });
  });

  it('carregar mais mantém o que está na tela quando falha', async () => {
    const consulta = new Consulta(async () => [1]);
    const proxima = vi.fn(async (atuais: number[]) => [...atuais, 2]);
    await consulta.mais(proxima);
    expect(proxima).not.toHaveBeenCalled();
    await consulta.carregar();
    await consulta.mais(async () => { throw new ErroDaApi(500, 'x'); });
    expect(consulta.estado).toMatchObject({ dados: [1], carregando: false, falha: 'Não foi possível consultar. Tente de novo.' });
    await consulta.mais(proxima);
    expect(consulta.estado).toEqual({ dados: [1, 2], carregando: false, falha: null });
  });

  it('ignora a resposta de um pedido superado', async () => {
    const respostas: ((valor: string) => void)[] = [];
    const consulta = new Consulta(() => new Promise<string>((resolver) => { respostas.push(resolver); }));
    const primeiro = consulta.carregar();
    const segundo = consulta.carregar();
    respostas[1]('nova');
    respostas[0]('velha');
    await Promise.all([primeiro, segundo]);
    expect(consulta.estado.dados).toBe('nova');
  });

  it('403 e 404 mostram a explicação da API', () => {
    expect(mensagemDaFalha(new ErroDaApi(403, 'Esta conta não tem acesso ao piloto profissional.'))).toContain('piloto');
    expect(mensagemDaFalha(new ErroDaApi(404, 'Vínculo ativo não encontrado.'))).toBe('Vínculo ativo não encontrado.');
    expect(mensagemDaFalha(new ErroDaApi(401, 'x'))).toContain('sessão acabou');
    expect(mensagemDaFalha(new Error('x'))).toBe('Não foi possível consultar. Tente de novo.');
  });
});
