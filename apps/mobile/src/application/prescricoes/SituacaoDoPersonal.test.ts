import type { RegistroVinculoAcompanhamento } from '@academia/contracts';
import { describe, expect, it, vi } from 'vitest';

import { criarSituacaoDoPersonal, SEM_PERSONAL } from './SituacaoDoPersonal';

const vinculo = (over: Partial<RegistroVinculoAcompanhamento> = {}): RegistroVinculoAcompanhamento => ({
  id: 'v1', papel: 'aluno', nome: 'Marina', estado: 'ativo', iniciadoEm: '2026-12-01T10:00:00.000Z', encerradoEm: null, encerradoPor: null, ...over,
});
const assentar = () => new Promise((resolve) => { setTimeout(resolve, 0); });

function cenario({ conta = 'aluno' as string | null, salvo = null as string | null, fichas = false } = {}) {
  const estado = { conta, salvo, agora: 0 };
  let avisarConta = () => {};
  const vinculos = vi.fn(async () => [vinculo()]);
  const fonte = criarSituacaoDoPersonal({
    contaAtual: () => estado.conta,
    aoMudarConta: (ouvinte) => { avisarConta = ouvinte; return () => {}; },
    vinculos, temFichas: async () => fichas,
    guardado: { ler: async () => estado.salvo, gravar: async (valor) => { estado.salvo = valor; } },
  }, 30_000, () => estado.agora);
  return { estado, vinculos, fonte, trocarConta: (nova: string | null) => { estado.conta = nova; avisarConta(); } };
}

describe('SituacaoDoPersonal', () => {
  it('sem conta conectada não consulta nem mostra nada', async () => {
    const { fonte, vinculos } = cenario({ conta: null, fichas: true });
    fonte.acompanhar(() => {});
    await fonte.atualizar(true);
    await assentar();
    expect(vinculos).not.toHaveBeenCalled();
    expect(fonte.atual()).toBe(SEM_PERSONAL);
  });

  it('com vínculo ativo diz quem é o personal e guarda para a próxima abertura', async () => {
    const { fonte, estado } = cenario();
    const ouvinte = vi.fn();
    fonte.acompanhar(ouvinte);
    await assentar();
    expect(fonte.atual()).toEqual({ ativos: [{ vinculoId: 'v1', nome: 'Marina' }], temOuTeve: true });
    expect(ouvinte).toHaveBeenCalledTimes(1);
    expect(JSON.parse(estado.salvo!)).toMatchObject({ conta: 'aluno', situacao: { temOuTeve: true } });
  });

  it('vínculo encerrado mantém as entradas, sem personal ativo', async () => {
    const { fonte, vinculos } = cenario();
    vinculos.mockResolvedValue([vinculo({ estado: 'encerrado' })]);
    fonte.acompanhar(() => {});
    await assentar();
    expect(fonte.atual()).toEqual({ ativos: [], temOuTeve: true });
  });

  it('quem só atende alunos, ou não tem vínculo, não vê as entradas', async () => {
    const { fonte, vinculos } = cenario();
    vinculos.mockResolvedValue([vinculo({ papel: 'personal' })]);
    fonte.acompanhar(() => {});
    await assentar();
    expect(fonte.atual()).toEqual(SEM_PERSONAL);
  });

  it('sem rede vale o que o aparelho já sabia desta conta', async () => {
    const situacao = { ativos: [{ vinculoId: 'v1', nome: 'Marina' }], temOuTeve: true };
    const { fonte, vinculos } = cenario({ salvo: JSON.stringify({ conta: 'aluno', situacao }) });
    vinculos.mockRejectedValue(new TypeError('Network request failed'));
    fonte.acompanhar(() => {});
    await assentar();
    expect(fonte.atual()).toEqual(situacao);
  });

  it('não usa o que foi guardado de outra conta, mas ficha recebida no aparelho já basta', async () => {
    const situacao = { ativos: [{ vinculoId: 'x', nome: 'Outro' }], temOuTeve: true };
    const { fonte, vinculos } = cenario({ salvo: JSON.stringify({ conta: 'outra', situacao }), fichas: true });
    vinculos.mockRejectedValue(new TypeError('Network request failed'));
    fonte.acompanhar(() => {});
    await assentar();
    expect(fonte.atual()).toEqual({ ativos: [], temOuTeve: true });
  });

  it('consulta no máximo uma vez por intervalo, salvo quando forçada', async () => {
    const { fonte, vinculos, estado } = cenario();
    fonte.acompanhar(() => {});
    await assentar();
    await fonte.atualizar();
    expect(vinculos).toHaveBeenCalledTimes(1);
    await fonte.atualizar(true);
    expect(vinculos).toHaveBeenCalledTimes(2);
    estado.agora = 30_000;
    await fonte.atualizar();
    expect(vinculos).toHaveBeenCalledTimes(3);
  });

  it('sair da conta some com tudo, inclusive o guardado e a resposta que ainda vinha', async () => {
    const { fonte, vinculos, estado, trocarConta } = cenario();
    fonte.acompanhar(() => {});
    await assentar();
    let responder = (_: RegistroVinculoAcompanhamento[]) => {};
    vinculos.mockReturnValue(new Promise((resolve) => { responder = resolve; }));
    const emCurso = fonte.atualizar(true);
    trocarConta(null);
    expect(fonte.atual()).toBe(SEM_PERSONAL);
    responder([vinculo()]);
    await emCurso;
    expect(fonte.atual()).toBe(SEM_PERSONAL);
    expect(estado.salvo).toBe('');
  });

  const guardadoDe = (conta: string) => JSON.stringify({ conta, situacao: { ativos: [{ vinculoId: 'v1', nome: 'Marina' }], temOuTeve: true } });

  it('sem rede, outro pedido durante a leitura do aparelho não apaga o que se sabia', async () => {
    const { fonte, vinculos } = cenario({ salvo: guardadoDe('aluno') });
    vinculos.mockRejectedValue(new TypeError('sem rede'));
    fonte.acompanhar(() => {});
    // No app, a tela pede a situação logo ao montar, antes de o aparelho terminar de ler.
    void fonte.atualizar();
    await assentar();
    expect(fonte.atual()).toEqual({ ativos: [{ vinculoId: 'v1', nome: 'Marina' }], temOuTeve: true });
  });

  it('o que está guardado aparece antes de a rede responder', async () => {
    const { fonte, vinculos } = cenario({ salvo: guardadoDe('aluno') });
    let responder = (_: RegistroVinculoAcompanhamento[]) => {};
    vinculos.mockImplementation(() => new Promise((resolve) => { responder = resolve; }));
    fonte.acompanhar(() => {});
    void fonte.atualizar();
    await assentar();
    expect(fonte.atual().ativos).toHaveLength(1);
    responder([]);
    await assentar();
    expect(fonte.atual()).toEqual({ ativos: [], temOuTeve: false });
  });

  it('depois de uma falha, o próximo pedido tenta de novo sem esperar o intervalo', async () => {
    const { fonte, vinculos } = cenario();
    vinculos.mockRejectedValueOnce(new TypeError('sem rede'));
    fonte.acompanhar(() => {});
    await assentar();
    expect(fonte.atual()).toBe(SEM_PERSONAL);
    await fonte.atualizar();
    expect(vinculos).toHaveBeenCalledTimes(2);
    expect(fonte.atual().ativos).toHaveLength(1);
  });

  it('trocar direto de uma conta para outra não mostra o personal da anterior', async () => {
    const { fonte, vinculos, trocarConta } = cenario();
    fonte.acompanhar(() => {});
    await assentar();
    expect(fonte.atual().ativos).toHaveLength(1);
    vinculos.mockRejectedValue(new TypeError('sem rede'));
    trocarConta('outra');
    expect(fonte.atual()).toBe(SEM_PERSONAL);
    await assentar();
    expect(fonte.atual()).toBe(SEM_PERSONAL);
  });
});
