import { describe, expect, it, vi } from 'vitest';

import { criarDadosDaConta, DadosDeOutraContaError } from './dadosDaConta';

function montar() {
  const estado = { conectado: false, conta: null as string | null, dono: undefined as string | null | undefined };
  const ouvintesDaSessao: (() => void)[] = [];
  const acertar = vi.fn(async (conta: string | null) => { estado.dono = conta; return true; });
  const registrarErro = vi.fn();
  const dados = criarDadosDaConta({
    sessao: {
      isAuthenticated: () => estado.conectado,
      get accountId() { return estado.conta; },
      subscribe: (ouvinte) => { ouvintesDaSessao.push(ouvinte); return () => undefined; },
    },
    dados: { acertar, dono: async () => estado.dono },
    registrarErro, novaTentativa: { esperaMs: 1, vezes: 2 },
  });
  const pausa = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
  const mudar = async (conta: string | null, conectado = conta !== null) => {
    estado.conta = conta; estado.conectado = conectado;
    for (const ouvinte of ouvintesDaSessao) ouvinte();
    await pausa();
  };
  return { dados, acertar, registrarErro, mudar, estado, pausa };
}

describe('criarDadosDaConta', () => {
  it('antes de a sessão salva ser lida, "sem conta" não mexe nos dados; depois de lida, mexe', async () => {
    const { dados, acertar, mudar } = montar();
    await mudar(null);
    expect(acertar).not.toHaveBeenCalled();
    await dados.sessaoLida();
    expect(acertar).toHaveBeenLastCalledWith(null);
  });

  it('entrar numa conta acerta os dados mesmo antes de a sessão salva ser lida', async () => {
    const { acertar, mudar } = montar();
    await mudar('conta-a');
    expect(acertar).toHaveBeenLastCalledWith('conta-a');
  });

  it('sair e trocar de conta acertam os dados e só então avisam as telas', async () => {
    const { dados, acertar, mudar, estado } = montar();
    await dados.sessaoLida();
    const ordem: string[] = [];
    acertar.mockImplementation(async (conta) => { ordem.push(`acertou:${conta}`); estado.dono = conta; return true; });
    const parar = dados.acompanhar(() => ordem.push('avisou'));
    await mudar('conta-a');
    await mudar(null);
    await mudar('conta-b');
    expect(ordem).toEqual(['acertou:conta-a', 'avisou', 'acertou:null', 'avisou', 'acertou:conta-b', 'avisou']);
    parar();
    await mudar(null);
    expect(ordem.filter((passo) => passo === 'avisou')).toHaveLength(3);
  });

  it('conta conectada que não se identifica não mexe nos dados e não pode fazer backup', async () => {
    const { dados, acertar, mudar } = montar();
    await dados.sessaoLida();
    acertar.mockClear();
    await mudar(null, true);
    expect(acertar).not.toHaveBeenCalled();
    await expect(dados.garantir()).rejects.toBeInstanceOf(DadosDeOutraContaError);
  });

  it('renovar o token da mesma conta notifica a sessão mas não manda as telas relerem', async () => {
    const { dados, acertar, mudar } = montar();
    await mudar('conta-a');
    const avisou = vi.fn();
    dados.acompanhar(avisou);
    acertar.mockResolvedValue(false);
    await mudar('conta-a');
    await mudar('conta-a');
    expect(avisou).not.toHaveBeenCalled();
    await mudar(null);
    expect(avisou).toHaveBeenCalledTimes(1);
  });

  it('se a leitura da sessão salva falhou, uma conta que entra e sai já basta para "sem conta" valer', async () => {
    const { acertar, mudar } = montar();
    await mudar('conta-b');
    await mudar(null);
    expect(acertar).toHaveBeenLastCalledWith(null);
  });

  it('troca que só acontece na hora do backup também avisa as telas', async () => {
    const { dados, acertar, mudar, estado } = montar();
    await mudar('conta-a');
    acertar.mockRejectedValueOnce(new Error('banco ocupado')).mockRejectedValueOnce(new Error('banco ocupado')).mockRejectedValueOnce(new Error('banco ocupado'));
    const avisou = vi.fn();
    dados.acompanhar(avisou);
    await mudar('conta-b');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(avisou).not.toHaveBeenCalled();
    await expect(dados.garantir()).resolves.toBe('conta-b');
    expect(estado.dono).toBe('conta-b');
    expect(avisou).toHaveBeenCalledTimes(1);
  });

  it('falha ao acertar fica registrada, a troca é tentada de novo sozinha e as telas são avisadas quando ela acontece', async () => {
    const { dados, acertar, registrarErro, mudar, pausa, estado } = montar();
    acertar.mockRejectedValueOnce(new Error('banco ocupado'));
    const avisou = vi.fn();
    dados.acompanhar(avisou);
    await mudar('conta-a');
    expect(registrarErro).toHaveBeenCalledTimes(1);
    // Enquanto a troca não acontece, as telas não são mandadas reler os dados de quem saiu.
    expect(avisou).not.toHaveBeenCalled();
    await pausa(10);
    expect(acertar).toHaveBeenCalledTimes(2);
    expect(estado.dono).toBe('conta-a');
    expect(avisou).toHaveBeenCalledTimes(1);
  });

  it('desiste de tentar de novo depois do limite de falhas seguidas', async () => {
    const { acertar, mudar, pausa } = montar();
    acertar.mockRejectedValue(new Error('banco ocupado'));
    await mudar('conta-a');
    await pausa(30);
    expect(acertar).toHaveBeenCalledTimes(3);
  });

  describe('garantir (antes do backup)', () => {
    it('devolve a conta quando os dados em uso são dela', async () => {
      const { dados, mudar } = montar();
      await mudar('conta-a');
      await expect(dados.garantir()).resolves.toBe('conta-a');
      await expect(dados.saoDe('conta-a')).resolves.toBe(true);
      await expect(dados.saoDe('conta-b')).resolves.toBe(false);
    });

    it('se a troca falha, o backup não roda: os dados em uso ainda são de quem saiu', async () => {
      const { dados, acertar, mudar, estado } = montar();
      await mudar('conta-a');
      acertar.mockRejectedValue(new Error('banco ocupado'));
      await mudar('conta-b');
      expect(estado.dono).toBe('conta-a');
      await expect(dados.garantir()).rejects.toBeInstanceOf(DadosDeOutraContaError);
    });

    it('sem conta conectada, não roda', async () => {
      const { dados } = montar();
      await dados.sessaoLida();
      await expect(dados.garantir()).rejects.toBeInstanceOf(DadosDeOutraContaError);
    });

    it('se a conta muda enquanto os dados são acertados, não roda', async () => {
      const { dados, acertar, mudar, estado } = montar();
      await mudar('conta-a');
      acertar.mockImplementationOnce(async (conta) => { estado.dono = conta; estado.conta = 'conta-b'; return true; });
      await expect(dados.garantir()).rejects.toBeInstanceOf(DadosDeOutraContaError);
    });

    it('depois de a sessão acabar, os dados deixam de ser "da conta" para quem ia gravar a resposta do backup', async () => {
      const { dados, mudar } = montar();
      await mudar('conta-a');
      await dados.sessaoLida();
      await mudar(null);
      await expect(dados.saoDe('conta-a')).resolves.toBe(false);
    });
  });
});
