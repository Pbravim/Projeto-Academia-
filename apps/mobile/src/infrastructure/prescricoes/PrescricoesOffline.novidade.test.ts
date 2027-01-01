import type { PrescricaoRecebida } from '@academia/contracts';
import { describe, expect, it, vi } from 'vitest';

import { createTestDatabase } from '../../test/db-setup';
import { passosParaEsquecer } from '../persistence/sqlite/passosParaEsquecer';

import { PrescricoesOffline } from './PrescricoesOffline';
import { SQLitePrescricoesLocais } from './SQLitePrescricoesLocais';

const agora = '2026-12-20T12:00:00.000Z';
const ficha = (id: string, campos: Partial<PrescricaoRecebida> = {}): PrescricaoRecebida => ({
  id, vinculoId: 'v', versao: 1, publicadaEm: '2026-12-19T12:00:00.000Z', nome: id,
  aluno: { id: 'aluno', nome: 'Aluno' }, autor: { id: 'p', nome: 'Marina' },
  exercicios: [{ id: 'supino', nome: 'Supino', tipo: 'reps_load' }, { id: 'remada', nome: 'Remada', tipo: 'reps_load' }], ...campos,
});
const antiga = { publicadaEm: '2026-10-01T12:00:00.000Z' };

function criar() {
  const db = createTestDatabase();
  const locais = new SQLitePrescricoesLocais(db);
  const remotas: PrescricaoRecebida[] = [];
  const recebidas = vi.fn(async () => remotas);
  const consultar = vi.fn(async (id: string) => remotas.find((remota) => remota.id === id)!);
  const offline = new PrescricoesOffline(locais, () => 'aluno', () => ({
    recebidas, consultar, historico: async () => [], iniciar: vi.fn(), sincronizar: vi.fn(),
  }), () => Date.parse(agora), undefined, async () => new Map([['supino', ['Peito', 'Triceps']], ['remada', ['Costas', 'Triceps']]]));
  const ids = async () => (await offline.avisos()).map(({ id }) => id);
  return { db, locais, remotas, recebidas, offline, ids };
}

describe('ficha nova', () => {
  it('num aparelho vazio anuncia só a recente, e não a antiga, a arquivada nem a retirada', async () => {
    const { remotas, offline, ids } = criar();
    remotas.push(ficha('recente'), ficha('antiga', { ...antiga, versao: 3 }), ficha('arquivada', { arquivada: true }), ficha('retirada', { retiradaEm: agora }));
    await offline.recebidas();
    expect(await ids()).toEqual(['recente']);
    await offline.lerAviso(remotas[0]);
    expect(await ids()).toEqual([]);
  });

  it('abrir uma ficha direto antes da primeira listagem não faz as antigas virarem novas', async () => {
    const { remotas, offline, ids } = criar();
    remotas.push(ficha('do-plano', { ...antiga, versao: 3 }), ficha('antiga', antiga));
    await offline.consultar('do-plano');
    await offline.recebidas();
    expect(await ids()).toEqual([]);
    remotas.push(ficha('chegou-depois', antiga));
    await offline.recebidas();
    expect(await ids()).toEqual(['chegou-depois']);
  });

  it('conta excluída do aparelho volta a ter primeira listagem', async () => {
    const { db, remotas, offline, ids } = criar();
    await offline.recebidas();
    for (const passo of await passosParaEsquecer(db, 'aluno', [])) await db.run(passo);
    remotas.push(ficha('antiga', antiga));
    await offline.recebidas();
    expect(await ids()).toEqual([]);
  });

  it('depois da primeira listagem, mesmo vazia, toda ficha que chega é novidade, e a retirada é anunciada', async () => {
    const { remotas, offline, ids } = criar();
    await offline.recebidas();
    remotas.push(ficha('a', antiga));
    await offline.recebidas();
    await offline.lerAviso(remotas[0]);
    expect(await ids()).toEqual([]);
    remotas[0] = ficha('a', { ...antiga, retiradaEm: agora, estadoRev: 1 });
    await offline.recebidas();
    expect(await ids()).toEqual(['a']);
  });

  it('deixa de anunciar a ficha nova que foi arquivada em outro aparelho', async () => {
    const { remotas, offline, ids } = criar();
    remotas.push(ficha('a'));
    await offline.recebidas();
    expect(await ids()).toEqual(['a']);
    remotas[0] = ficha('a', { arquivada: true, estadoRev: 1 });
    await offline.recebidas();
    expect(await ids()).toEqual([]);
  });

  it('não marca como nova a ficha que já estava no aparelho antes da atualização do app', async () => {
    const { locais, remotas, offline, ids } = criar();
    await locais.salvarFicha('aluno', ficha('conhecida'));
    remotas.push(ficha('conhecida'), ficha('chegou-agora'));
    await offline.recebidas();
    expect(await ids()).toEqual(['chegou-agora']);
  });

  it('consulta a primeira ficha quando há vínculo ativo, e não consulta sem ele', async () => {
    const { remotas, recebidas, offline, ids } = criar();
    remotas.push(ficha('primeira'));
    await offline.verificarAvisos();
    expect(recebidas).not.toHaveBeenCalled();
    await offline.verificarAvisos(true);
    expect(await ids()).toEqual(['primeira']);
  });
});

describe('detalhes da ficha pelo aparelho', () => {
  it('traz os grupos mais trabalhados, o último treino concluído e o uso no plano', async () => {
    const { db, offline } = criar();
    const inserir = (id: string, concluida: string | null) => db.run(
      `INSERT INTO sessoes_prescritas_locais (conta_id, id, prescricao_id, iniciada_em, concluida_em, sessao, estado) VALUES (?, ?, ?, ?, ?, '{}', 'sincronizada')`,
      ['aluno', id, 'a', agora, concluida]);
    await inserir('s1', '2026-12-10T12:00:00.000Z');
    await inserir('s2', '2026-12-12T12:00:00.000Z');
    await inserir('s3', null);
    await db.run('INSERT INTO dias_plano_conectado (conta_id, dia_semana, prescricao_id, nome) VALUES (?, ?, ?, ?)', ['aluno', 'seg', 'a', 'A']);
    expect(await offline.detalhesLocais([ficha('a'), ficha('b')])).toEqual({
      a: { grupos: ['Triceps', 'Peito', 'Costas'], ultimoTreino: '2026-12-12T12:00:00.000Z', noPlano: true },
      b: { grupos: ['Triceps', 'Peito', 'Costas'], ultimoTreino: null, noPlano: false },
    });
  });
});
