import { describe, expect, it, vi } from 'vitest';

import type { RelatorioDoCiclo } from '../../../domain/plano/relatorioDoCiclo';

import { EnviarRelatorioDoCicloUseCase } from './EnviarRelatorioDoCicloUseCase';

const aderencia = { feitos: 1, previstos: 1, cumpridos: 1, percentual: 100 };
const relatorio = {
  nome: 'Ciclo', estado: 'em-andamento', inicio: '2026-12-07', fim: null, ate: '2026-12-31', semanasDecorridas: 4, totalSemanas: null,
  aderencia, semanas: [], blocos: [], totalSeries: 0, volume: [], cargas: [], medidas: [], fotos: [],
} as unknown as RelatorioDoCiclo;

function montar({ emUso = { prescritoId: 'plano-1', versao: 2 } as { prescritoId: string; versao: number } | null, compartilhando = true, gerado = relatorio as RelatorioDoCiclo | null } = {}) {
  const api = {
    compartilhamento: vi.fn(async () => ({ compartilhando, desde: compartilhando ? '2026-12-01T00:00:00.000Z' : null })),
    enviar: vi.fn(async () => ({ atualizadoEm: '2026-12-31T10:00:00.000Z' })),
  };
  const gerar = vi.fn(async () => gerado);
  const caso = new EnviarRelatorioDoCicloUseCase({
    relatorio: { execute: gerar }, planoEmUso: async () => emUso,
    planosRecebidos: async () => [{ id: 'outro', vinculoId: 'v-outro' }, { id: 'plano-1', vinculoId: 'v-1' }], api,
  });
  return { caso, api, gerar };
}

describe('EnviarRelatorioDoCicloUseCase', () => {
  it('envia a cópia ao vínculo do personal que publicou o plano em uso', async () => {
    const { caso, api } = montar();
    await expect(caso.execute()).resolves.toBe('enviado');
    expect(api.compartilhamento).toHaveBeenCalledWith('v-1');
    expect(api.enviar).toHaveBeenCalledWith('v-1', expect.objectContaining({ planoId: 'plano-1', versao: 2, inicio: '2026-12-07' }));
  });

  it('plano do próprio aluno, ou plano que não está mais publicado para ele: nada é consultado nem enviado', async () => {
    const proprio = montar({ emUso: null });
    await expect(proprio.caso.execute()).resolves.toBe('sem-plano-do-personal');
    expect(proprio.api.compartilhamento).not.toHaveBeenCalled();
    const retirado = montar({ emUso: { prescritoId: 'sumiu', versao: 1 } });
    await expect(retirado.caso.execute()).resolves.toBe('sem-plano-do-personal');
    expect(retirado.api.enviar).not.toHaveBeenCalled();
  });

  it('com o compartilhamento desligado, o relatório nem é montado', async () => {
    const { caso, api, gerar } = montar({ compartilhando: false });
    await expect(caso.execute()).resolves.toBe('desligado');
    expect(gerar).not.toHaveBeenCalled();
    expect(api.enviar).not.toHaveBeenCalled();
  });

  it('sem relatório (plano sem data de início), não envia', async () => {
    const { caso, api } = montar({ gerado: null });
    await expect(caso.execute()).resolves.toBe('nao-cabe');
    expect(api.enviar).not.toHaveBeenCalled();
  });
});
