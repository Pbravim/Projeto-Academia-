import type { Avaliacao } from '@academia/contracts';
import { describe, expect, it, vi } from 'vitest';

import { criarAvaliacoesDoPersonal } from './AvaliacoesDoPersonal';

const avaliacao = (id: string, data: string, publicada = true): Avaliacao =>
  ({ id, vinculoId: 'v', data, publicadaEm: publicada ? `${data}T10:00:00Z` : null, revisao: 1 });

function cenario() {
  const estado = { conta: 'conta-1' as string | null, agora: 0 };
  const vinculos = vi.fn(async () => [{ id: 'v1' }, { id: 'v2' }]);
  const avaliacoes = vi.fn(async (vinculoId: string) => (vinculoId === 'v1'
    ? [avaliacao('a1', '2026-10-01'), avaliacao('rascunho', '2026-12-30', false)]
    : [avaliacao('a2', '2026-12-01')]));
  const servico = criarAvaliacoesDoPersonal({ contaAtual: () => estado.conta, vinculos, avaliacoes }, 60_000, () => estado.agora);
  return { estado, vinculos, avaliacoes, servico };
}

describe('avaliações do personal para o aluno', () => {
  it('junta as publicadas de todos os vínculos, da mais recente para a mais antiga', async () => {
    const { servico } = cenario();
    expect((await servico.publicadas()).map((a) => a.id)).toEqual(['a2', 'a1']);
  });

  it('sem sessão devolve vazio, sem ir ao servidor', async () => {
    const { servico, estado, vinculos } = cenario();
    estado.conta = null;
    expect(await servico.publicadas()).toEqual([]);
    expect(vinculos).not.toHaveBeenCalled();
  });

  it('reaproveita a consulta dentro da validade e volta ao servidor depois dela ou em outra conta', async () => {
    const { servico, estado, vinculos } = cenario();
    await Promise.all([servico.publicadas(), servico.publicadas()]);
    estado.agora = 59_999;
    await servico.publicadas();
    expect(vinculos).toHaveBeenCalledTimes(1);
    estado.agora = 60_000;
    await servico.publicadas();
    expect(vinculos).toHaveBeenCalledTimes(2);
    estado.conta = 'conta-2';
    await servico.publicadas();
    expect(vinculos).toHaveBeenCalledTimes(3);
  });

  it('um vínculo que falha fica de fora; os outros continuam', async () => {
    const { servico, avaliacoes } = cenario();
    avaliacoes.mockImplementationOnce(async () => { throw new Error('403'); });
    expect((await servico.publicadas()).map((a) => a.id)).toEqual(['a2']);
    // Resultado pela metade não fica guardado: a consulta seguinte volta ao servidor e vem inteira.
    expect((await servico.publicadas()).map((a) => a.id)).toEqual(['a2', 'a1']);
  });

  it('falha na lista de vínculos sobe e não fica guardada', async () => {
    const { servico, vinculos } = cenario();
    vinculos.mockRejectedValueOnce(new Error('sem rede'));
    await expect(servico.publicadas()).rejects.toThrow('sem rede');
    expect((await servico.publicadas()).map((a) => a.id)).toEqual(['a2', 'a1']);
  });

  it('se a conta troca durante a consulta, o resultado da conta anterior não é entregue', async () => {
    const { servico, estado, vinculos } = cenario();
    vinculos.mockImplementationOnce(async () => { estado.conta = 'conta-2'; return [{ id: 'v1' }]; });
    expect(await servico.publicadas()).toEqual([]);
  });
});
