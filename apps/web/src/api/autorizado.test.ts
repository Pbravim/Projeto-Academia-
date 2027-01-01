import { describe, expect, it, vi } from 'vitest';

import { criarBuscaAutorizada, type FonteDeToken } from './autorizado';

const resposta = (status: number) => new Response(null, { status });
const cabecalho = (chamada: unknown[]) => ((chamada[1] as RequestInit).headers as Record<string, string>).Authorization;

function fonte(over: Partial<FonteDeToken> = {}): FonteDeToken {
  return { tokenDeAcesso: () => 'a1', renovarAcesso: vi.fn(async () => 'a2'), ...over };
}

describe('busca autorizada', () => {
  it('manda o token de acesso e preserva os outros cabeçalhos', async () => {
    const buscar = vi.fn(async () => resposta(200));
    const f = fonte();
    await criarBuscaAutorizada(f, buscar)('/x', { method: 'POST', headers: { 'Content-Type': 'application/json' } });

    expect(buscar).toHaveBeenCalledWith('/x', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer a1' },
    });
    expect(f.renovarAcesso).not.toHaveBeenCalled();
  });

  it('token vencido: renova e repete a chamada uma vez', async () => {
    const buscar = vi.fn().mockResolvedValueOnce(resposta(401)).mockResolvedValueOnce(resposta(200));
    const r = await criarBuscaAutorizada(fonte(), buscar)('/x');

    expect(r.status).toBe(200);
    expect(buscar).toHaveBeenCalledTimes(2);
    expect(cabecalho(buscar.mock.calls[1])).toBe('Bearer a2');
  });

  it('sessão acabada: devolve o 401 sem repetir', async () => {
    const buscar = vi.fn(async () => resposta(401));
    const r = await criarBuscaAutorizada(fonte({ renovarAcesso: async () => null }), buscar)('/x');

    expect(r.status).toBe(401);
    expect(buscar).toHaveBeenCalledTimes(1);
  });

  it('não repete para sempre quando o token novo também é recusado', async () => {
    const buscar = vi.fn(async () => resposta(401));
    const r = await criarBuscaAutorizada(fonte(), buscar)('/x');

    expect(r.status).toBe(401);
    expect(buscar).toHaveBeenCalledTimes(2);
  });

  it('sem token na memória, renova antes da primeira chamada', async () => {
    const buscar = vi.fn(async () => resposta(200));
    await criarBuscaAutorizada(fonte({ tokenDeAcesso: () => null }), buscar)('/x');

    expect(buscar).toHaveBeenCalledTimes(1);
    expect(cabecalho(buscar.mock.calls[0])).toBe('Bearer a2');
  });

  it('sem token e sem como renovar, nem chama a API', async () => {
    const buscar = vi.fn(async () => resposta(200));
    const r = await criarBuscaAutorizada(fonte({ tokenDeAcesso: () => null, renovarAcesso: async () => null }), buscar)('/x');

    expect(r.status).toBe(401);
    expect(buscar).not.toHaveBeenCalled();
  });
});
