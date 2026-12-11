import { describe, expect, it, vi } from 'vitest';

import { VinculoAcompanhamentoApi } from '../vinculos-acompanhamento/VinculoAcompanhamentoApi';

import { PrescricoesApi } from './PrescricoesApi';

describe('PrescricoesApi · proposta de canais da peça', () => {
  it('envia os canais propostos por POST na rota da peça', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => Response.json({ id: 'peca/1' }));
    const api = new PrescricoesApi('https://example.test/api/v1', async () => 'token', fetchFn);
    await expect(api.proporCanaisPeca('peca/1', ['TikTok'])).resolves.toEqual({ id: 'peca/1' });
    const [url, init] = fetchFn.mock.calls[0];
    expect(String(url)).toBe('https://example.test/api/v1/pecas-divulgacao/peca%2F1/canais');
    expect(init).toMatchObject({ method: 'POST', body: JSON.stringify({ canais: ['TikTok'] }) });
  });
});

describe('VinculoAcompanhamentoApi · revogação do retorno', () => {
  it('revoga o retorno com DELETE e aceita 204 como ausência de concessão', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    const api = new VinculoAcompanhamentoApi('https://api.example.test/api/v1', async () => 'token', fetchFn);
    await expect(api.revogarRetorno('vinculo/a')).resolves.toBeNull();
    expect(fetchFn).toHaveBeenCalledWith(
      'https://api.example.test/api/v1/vinculos-acompanhamento/aluno/vinculo%2Fa/compartilhamentos/retorno',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });
});
