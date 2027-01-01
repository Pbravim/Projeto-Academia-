import { describe, expect, it, vi } from 'vitest';

import { criarApiDeCadastros } from './cadastros';
import { ErroDaApi } from './cliente';

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

describe('rotas de revisão de cadastro', () => {
  it('lista os pendentes', async () => {
    const buscar = vi.fn(async () => json([{ id: 'p1' }]));
    await expect(criarApiDeCadastros('/api/v1/', buscar).pendentes()).resolves.toEqual([{ id: 'p1' }]);
    expect(buscar).toHaveBeenCalledWith('/api/v1/cadastro-profissional/revisao', {});
  });

  it('pagina as revalidações pelo cursor', async () => {
    const buscar = vi.fn(async (_url: string) => json({ pedidos: [], proximoCursor: 'c2' }));
    const api = criarApiDeCadastros('/api/v1', buscar);

    await api.revalidacoes();
    await expect(api.revalidacoes('c1')).resolves.toEqual({ pedidos: [], proximoCursor: 'c2' });
    expect(buscar.mock.calls.map((c) => c[0])).toEqual([
      '/api/v1/cadastro-profissional/revisao/revalidacoes',
      '/api/v1/cadastro-profissional/revisao/revalidacoes?cursor=c1',
    ]);
  });

  it('envia a decisão como JSON', async () => {
    const buscar = vi.fn(async () => json({ id: 'p1', estado: 'APROVADO' }));
    await criarApiDeCadastros('/api/v1', buscar).revisar('p1', { resultado: 'APROVADO', validadeCip: '2027-06-30', rodada: 2 });

    expect(buscar).toHaveBeenCalledWith('/api/v1/cadastro-profissional/revisao/p1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resultado: 'APROVADO', validadeCip: '2027-06-30', rodada: 2 }),
    });
  });

  it('devolve a CIP como arquivo', async () => {
    const buscar = vi.fn(async () => new Response(new Blob(['img'], { type: 'image/png' }), { status: 200 }));
    const cip = await criarApiDeCadastros('/api/v1', buscar).cip('p1');

    expect(buscar).toHaveBeenCalledWith('/api/v1/cadastro-profissional/p1/cip', {});
    expect(await cip.text()).toBe('img');
  });

  it('repassa o status e a mensagem que a API escreveu', async () => {
    const buscar = vi.fn(async () => json({ message: 'Este pedido ou a rodada de revisão mudou. Atualize a fila.' }, 409));
    const erro = await criarApiDeCadastros('/api/v1', buscar).revisar('p1', { resultado: 'RECUSADO' }).catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(ErroDaApi);
    expect(erro).toMatchObject({ status: 409, message: 'Este pedido ou a rodada de revisão mudou. Atualize a fila.' });
  });

  it('usa o primeiro texto quando a API manda uma lista de erros de validação', async () => {
    const buscar = vi.fn(async () => json({ message: ['motivo must be a string', 'outro'] }, 400));
    await expect(criarApiDeCadastros('/api/v1', buscar).pendentes()).rejects.toMatchObject({ status: 400, message: 'motivo must be a string' });
  });

  it('erro sem corpo vira mensagem genérica; falha de rede vira status 0', async () => {
    const semCorpo = criarApiDeCadastros('/api/v1', async () => new Response(null, { status: 500 }));
    await expect(semCorpo.pendentes()).rejects.toMatchObject({ status: 500, message: 'A API respondeu 500.' });

    const semRede = criarApiDeCadastros('/api/v1', async () => { throw new TypeError('fetch failed'); });
    await expect(semRede.pendentes()).rejects.toMatchObject({ status: 0 });
  });
});
