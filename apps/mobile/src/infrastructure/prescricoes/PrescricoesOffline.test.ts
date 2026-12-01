import type { PrescricaoRecebida, SessaoPrescritaRecebida, SincronizarSessaoPrescrita } from '@academia/contracts';
import { describe, expect, it, vi } from 'vitest';

import { createTestDatabase } from '../../test/db-setup';

import { PrescricoesOffline } from './PrescricoesOffline';
import { SQLitePrescricoesLocais } from './SQLitePrescricoesLocais';

const inicio = '2026-11-28T15:00:00.000Z';
const fim = '2026-11-28T15:30:00.000Z';
const ficha: PrescricaoRecebida = {
  id: 'ficha', vinculoId: 'vinculo', versao: 1, publicadaEm: inicio, nome: 'Treino A',
  aluno: { id: 'aluno', nome: 'Aluno' }, autor: { id: 'personal', nome: 'Personal' },
  exercicios: [{ id: 'supino', nome: 'Supino', tipo: 'reps_load' }],
};
const registros = [{ exercicioId: 'supino', repeticoes: 8, cargaKg: 10 }];

describe('Prescrições offline', () => {
  it('avisa da versão arquivada e aplica a retirada ao reconectar sem reabrir a ficha por uma resposta antiga', async () => {
    const locais = new SQLitePrescricoesLocais(createTestDatabase());
    let remota = ficha;
    let conectada = true;
    const carregar = <T,>(valor: T) => conectada ? Promise.resolve(valor) : Promise.reject(new TypeError('Sem rede'));
    const offline = new PrescricoesOffline(locais, () => 'aluno', () => ({
      recebidas: () => carregar([remota]), consultar: () => carregar(remota), historico: () => carregar([]),
      iniciar: vi.fn(), sincronizar: vi.fn(),
      arquivar: async (_id, arquivada) => {
        remota = { ...remota, arquivada, estadoRev: (remota.estadoRev ?? 0) + 1 };
        return remota;
      },
    }), () => Date.parse(inicio));
    await offline.recebidas();
    await offline.arquivar(ficha.id, true);
    const arquivada = { ...remota, versao: 2 };
    remota = arquivada;
    const avisos = vi.fn();
    offline.acompanharAvisos(avisos);
    await offline.verificarAvisos();
    expect(avisos).toHaveBeenLastCalledWith([arquivada]);
    await expect(offline.iniciar(ficha.id, 'arquivada')).rejects.toMatchObject({ status: 409 });
    await offline.lerAviso(arquivada);
    await expect(offline.avisos()).resolves.toEqual([]);

    await offline.arquivar(ficha.id, false);
    const retirada = { ...remota, retiradaEm: fim, estadoRev: (remota.estadoRev ?? 0) + 1 };
    remota = retirada;
    await offline.verificarAvisos();
    expect(avisos).toHaveBeenLastCalledWith([retirada]);
    remota = arquivada;
    await offline.verificarAvisos();
    conectada = false;
    await expect(offline.consultar(ficha.id)).resolves.toEqual(retirada);
    await expect(offline.iniciar(ficha.id, 'retirada')).rejects.toMatchObject({ status: 409 });
    await expect(offline.historico(ficha.id)).resolves.toEqual([]);
  });

  it('reabre a ficha da conta offline e reenvia a mesma sessão e versão após perder a resposta', async () => {
    const db = createTestDatabase();
    let conta = 'aluno';
    let agora = Date.parse(inicio);
    let online = true;
    const ler = <T,>(dados: T) => online ? Promise.resolve(dados) : Promise.reject(new TypeError('Sem rede'));
    const sincronizar = vi.fn((_id: string, dados: SincronizarSessaoPrescrita) => ler<SessaoPrescritaRecebida>({ ...dados, ficha }));
    const api = {
      recebidas: () => ler([ficha]), consultar: () => ler(ficha), historico: () => ler([]),
      iniciar: vi.fn(() => Promise.reject(new TypeError('Sem rede'))), sincronizar,
    };
    const abrirApp = () => new PrescricoesOffline(new SQLitePrescricoesLocais(db), () => conta, () => api, () => agora);

    expect(await abrirApp().recebidas()).toEqual([ficha]);
    online = false;
    const offline = abrirApp();
    expect(await offline.recebidas()).toEqual([ficha]);
    expect(await offline.consultar(ficha.id)).toEqual(ficha);
    await expect(offline.iniciar(ficha.id, 'sessao')).resolves.toMatchObject({ ficha, iniciadaEm: inicio });
    await offline.sincronizar();
    agora = Date.parse(fim);
    await expect(offline.concluir('sessao', registros)).resolves.toMatchObject({ concluidaEm: fim, sincronizacao: 'pendente' });
    await offline.sincronizar();
    sincronizar.mockClear();

    conta = 'outra-conta';
    const reaberto = abrirApp();
    await expect(reaberto.recebidas()).rejects.toMatchObject({ status: 503 });
    await expect(reaberto.historico(ficha.id)).resolves.toEqual([]);
    await reaberto.sincronizar();
    expect(sincronizar).not.toHaveBeenCalled();

    conta = 'aluno';
    await expect(reaberto.historico(ficha.id)).resolves.toEqual([
      expect.objectContaining({ id: 'sessao', ficha, registros, sincronizacao: 'pendente' }),
    ]);
    online = true;
    await new SQLitePrescricoesLocais(db).salvarFicha(conta, { ...ficha, versao: 2 });
    sincronizar.mockRejectedValueOnce(new TypeError('Resposta perdida'));
    await reaberto.sincronizar();
    const atualizada = vi.fn();
    reaberto.acompanharSincronizacao(atualizada);
    await Promise.all([reaberto.sincronizar(), reaberto.sincronizar()]);
    const esperado = { id: 'sessao', versao: 1, iniciadaEm: inicio, concluidaEm: fim, registros };
    expect(sincronizar.mock.calls).toEqual([[ficha.id, esperado], [ficha.id, esperado]]);
    expect(atualizada).toHaveBeenCalledOnce();
    const [salva] = await abrirApp().historico(ficha.id);
    expect(salva).toMatchObject({ id: 'sessao', ficha, registros });
    expect(salva.sincronizacao).toBeUndefined();
  });

  it('mantém o registro concluído quando a confirmação de início chega depois', async () => {
    const db = new SQLitePrescricoesLocais(createTestDatabase());
    await db.salvarFicha('aluno', ficha);
    let confirmarInicio!: (sessao: SessaoPrescritaRecebida) => void;
    const iniciar = vi.fn(() => new Promise<SessaoPrescritaRecebida>((resolve) => { confirmarInicio = resolve; }));
    const sincronizar = vi.fn(async (_id: string, dados: SincronizarSessaoPrescrita) => ({ ...dados, ficha }));
    const offline = new PrescricoesOffline(db, () => 'aluno', () => ({
      recebidas: async () => [ficha], consultar: async () => ficha, historico: async () => [], iniciar, sincronizar,
    }), () => Date.parse(inicio));
    const sessao = await offline.iniciar(ficha.id, 'sessao');
    await vi.waitFor(() => expect(iniciar).toHaveBeenCalledOnce());
    await offline.concluir(sessao.id, registros);
    confirmarInicio(sessao);
    await offline.sincronizar();
    await offline.sincronizar();
    expect(sincronizar).toHaveBeenCalledOnce();
    await expect(db.historico('aluno', ficha.id)).resolves.toEqual([
      expect.objectContaining({ id: 'sessao', concluidaEm: inicio, registros }),
    ]);
  });
});
