import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DatabaseExportPort } from '../../../domain/dashboard/ports/DatabaseExportPort';

import { ExportarBancoUseCase } from './ExportarBancoUseCase';

const arquivos = vi.hoisted(() => ({
  criados: 0,
  origem: { exists: true, uri: 'file:///docs/SQLite/academia.db', copy: vi.fn(), delete: vi.fn() },
  copia: { exists: true, uri: 'file:///data/user/0/app/cache/academia%20backup.db', copy: vi.fn(), delete: vi.fn() },
}));

vi.mock('expo-file-system', () => ({
  File: vi.fn(function () { arquivos.criados += 1; return arquivos.criados === 1 ? arquivos.origem : arquivos.copia; }) as never,
  Directory: vi.fn(function () { return { exists: true }; }) as never,
  Paths: { document: 'file:///docs/', cache: 'file:///cache/' },
}));
vi.mock('expo-sharing', () => ({ isAvailableAsync: vi.fn().mockResolvedValue(true), shareAsync: vi.fn().mockResolvedValue(undefined) }));

const databaseClient = { checkpointWal: vi.fn().mockResolvedValue(undefined), databaseFileName: 'academia.db' } as unknown as DatabaseExportPort;

describe('ExportarBancoUseCase — registros de outras contas', () => {
  beforeEach(() => { arquivos.criados = 0; vi.clearAllMocks(); });

  it('limpa a cópia, pelo caminho do arquivo, antes de compartilhar', async () => {
    const { shareAsync } = await import('expo-sharing');
    const ordem: string[] = [];
    vi.mocked(shareAsync).mockImplementationOnce(async () => { ordem.push('compartilhou'); });
    const limparCopia = vi.fn(async () => { ordem.push('limpou'); });
    await new ExportarBancoUseCase({ databaseClient, limparCopia }).execute();
    expect(limparCopia).toHaveBeenCalledWith('/data/user/0/app/cache/academia backup.db');
    expect(ordem).toEqual(['limpou', 'compartilhou']);
  });

  it('se a limpeza falha, a cópia é apagada e nada é compartilhado', async () => {
    const { shareAsync } = await import('expo-sharing');
    const limparCopia = vi.fn().mockRejectedValue(new Error('não abriu a cópia'));
    await expect(new ExportarBancoUseCase({ databaseClient, limparCopia }).execute()).rejects.toThrow('não abriu a cópia');
    expect(shareAsync).not.toHaveBeenCalled();
    expect(arquivos.copia.delete).toHaveBeenCalled();
  });
});
