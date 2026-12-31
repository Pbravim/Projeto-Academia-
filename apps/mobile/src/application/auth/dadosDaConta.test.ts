import { describe, expect, it, vi } from 'vitest';

import { criarDadosDaConta } from './dadosDaConta';

function montar() {
  const estado = { conectado: false, conta: null as string | null };
  const ouvintesDaSessao: (() => void)[] = [];
  const acertar = vi.fn(async (_conta: string | null) => true);
  const registrarErro = vi.fn();
  const dados = criarDadosDaConta({
    sessao: {
      isAuthenticated: () => estado.conectado,
      get accountId() { return estado.conta; },
      subscribe: (ouvinte) => { ouvintesDaSessao.push(ouvinte); return () => undefined; },
    },
    acertar, registrarErro,
  });
  const mudar = async (conta: string | null, conectado = conta !== null) => {
    estado.conta = conta; estado.conectado = conectado;
    for (const ouvinte of ouvintesDaSessao) ouvinte();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { dados, acertar, registrarErro, mudar, estado };
}

describe('criarDadosDaConta', () => {
  it('antes de a sessão salva ser lida, "sem conta" não mexe nos dados; depois de lida, mexe', async () => {
    const { dados, acertar, mudar } = montar();
    await mudar(null);
    await dados.acertar();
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
    const { dados, acertar, mudar } = montar();
    await dados.sessaoLida();
    const ordem: string[] = [];
    acertar.mockImplementation(async (conta) => { ordem.push(`acertou:${conta}`); return true; });
    const parar = dados.acompanhar(() => ordem.push('avisou'));
    await mudar('conta-a');
    await mudar(null);
    await mudar('conta-b');
    expect(ordem).toEqual(['acertou:conta-a', 'avisou', 'acertou:null', 'avisou', 'acertou:conta-b', 'avisou']);
    parar();
    await mudar(null);
    expect(ordem.filter((passo) => passo === 'avisou')).toHaveLength(3);
  });

  it('conta conectada que não se identifica não mexe nos dados', async () => {
    const { dados, acertar, mudar } = montar();
    await dados.sessaoLida();
    acertar.mockClear();
    await mudar(null, true);
    expect(acertar).not.toHaveBeenCalled();
  });

  it('falha ao acertar fica registrada e as telas são avisadas mesmo assim', async () => {
    const { dados, acertar, registrarErro, mudar } = montar();
    acertar.mockRejectedValueOnce(new Error('banco ocupado'));
    const avisou = vi.fn();
    dados.acompanhar(avisou);
    await mudar('conta-a');
    expect(registrarErro).toHaveBeenCalledTimes(1);
    expect(avisou).toHaveBeenCalledTimes(1);
  });
});
