import type { DiaPlanoAplicado, PrescricaoRecebida } from '@academia/contracts';
import { describe, expect, it, vi } from 'vitest';

import { diaSemanaHoje } from '../../domain/plano/entities/DiaSemana';
import { DiaPlanejadoIndisponivelError } from '../../domain/plano/repositories/PlanoSemanalRepository';
import { SqliteDashboardRepository } from '../../infrastructure/dashboard/SqliteDashboardRepository';
import { SQLitePlanoSemanalRepository } from '../../infrastructure/plano/SQLitePlanoSemanalRepository';
import { PrescricoesOffline } from '../../infrastructure/prescricoes/PrescricoesOffline';
import { SQLitePrescricoesLocais } from '../../infrastructure/prescricoes/SQLitePrescricoesLocais';
import { createTestDatabase } from '../../test/db-setup';
import { SugerirTreinoUseCase } from '../sessoes/use-cases/SugerirTreinoUseCase';

import { PropostasPlano } from './PropostasPlano';

const aluno = { id: 'aluno', nome: 'Aluno' };
const publicadaEm = '2026-12-01T10:00:00.000Z';
const original: PrescricaoRecebida = {
  id: 'original', vinculoId: 'vinculo', aluno, autor: { id: 'personal', nome: 'Personal' },
  nome: 'Treino A', versao: 1, publicadaEm, exercicios: [], arquivada: false, estadoRev: 0,
};
const alternativa = { ...original, id: 'alternativa', nome: 'Treino B', vinculoId: 'outro-vinculo' };
const hoje = diaSemanaHoje();
const outroDia = hoje === 'seg' ? 'ter' : 'seg';

function montarPlano() {
  let conta = aluno.id;
  let ficha = original;
  const db = createTestDatabase();
  const locais = new SQLitePrescricoesLocais(db);
  const plano = new SQLitePlanoSemanalRepository(db, () => conta);
  const api = {
    recebidas: async () => [ficha, alternativa], consultar: async () => ficha, historico: async () => [],
    iniciar: vi.fn(async () => { throw new TypeError('Sem conexão'); }),
    sincronizar: vi.fn(async () => { throw new TypeError('Sem conexão'); }),
    arquivar: async (_id: string, arquivada: boolean) => (ficha = { ...ficha, arquivada, estadoRev: (ficha.estadoRev ?? 0) + 1 }),
    propostasRecebidas: async () => [],
    aplicarDiaProposto: vi.fn(async (): Promise<DiaPlanoAplicado> => ({ dia: hoje, prescricaoId: original.id, nome: original.nome })),
  };
  const prescricoes = new PrescricoesOffline(locais, () => conta, () => api);
  const propostas = new PropostasPlano(() => conta, () => api, plano);
  const sugerir = new SugerirTreinoUseCase({ dashboardRepository: new SqliteDashboardRepository(db), planoRepository: plano });
  return { db, plano, locais, prescricoes, propostas, sugerir, api,
    trocarConta: (id: string) => { conta = id; }, retirar: () => { ficha = { ...ficha, retiradaEm: publicadaEm, estadoRev: (ficha.estadoRev ?? 0) + 1 }; } };
}

describe('substituição de ficha planejada (#89)', () => {
  it('preserva a pendência após arquivar, ignora a ficha na sugestão e protege os outros dias e contas', async () => {
    const { plano, prescricoes, propostas, sugerir, trocarConta, db } = montarPlano();
    await plano.aplicarDia(aluno.id, { dia: outroDia, prescricaoId: null, nome: null });
    await propostas.aplicar('proposta-anterior', hoje);
    await prescricoes.arquivar(original.id, true);

    expect(await sugerir.execute()).toBeNull();
    expect(await new SQLitePlanoSemanalRepository(db, () => aluno.id).getDiasConectados()).toEqual({
      [hoje]: { dia: hoje, prescricaoId: original.id, nome: original.nome, aguardandoSubstituicao: 'arquivada' },
      [outroDia]: { dia: outroDia, prescricaoId: null, nome: null },
    });
    await expect(propostas.aplicar('proposta-anterior', hoje)).rejects.toBeInstanceOf(DiaPlanejadoIndisponivelError);
    trocarConta('outro-aluno');
    expect(await plano.getDiasConectados()).toEqual({});
  });

  it('mantém o dia pendente após receber a retirada e permite concluir a sessão já iniciada', async () => {
    const { prescricoes, propostas, plano, retirar, sugerir } = montarPlano();
    await propostas.aplicar('proposta-anterior', hoje);
    const sessao = await prescricoes.iniciar(original.id, 'sessao-original');
    retirar();
    await prescricoes.verificarAvisos();

    expect(await plano.getDiasConectados()).toMatchObject({ [hoje]: { aguardandoSubstituicao: 'retirada' } });
    expect(await sugerir.execute()).toBeNull();
    await expect(prescricoes.iniciar(original.id, 'nova-sessao')).rejects.toMatchObject({ status: 409 });
    const concluida = await prescricoes.concluir(sessao.id, []);
    expect(concluida).toMatchObject({ id: sessao.id, ficha: original, concluidaEm: expect.any(String) });
  });

  it('confirma a sugestão só para a ficha e dia pendentes e preserva a decisão do aluno em um reenvio', async () => {
    const { prescricoes, propostas, plano, api, retirar } = montarPlano();
    await propostas.aplicar('proposta-anterior', hoje);
    await plano.aplicarDia(aluno.id, { dia: outroDia, prescricaoId: original.id, nome: original.nome });
    retirar();
    await prescricoes.verificarAvisos();
    const sugerida = { dia: hoje, prescricaoId: 'sugerida', nome: 'Substituta', substituiPrescricaoId: original.id };
    api.aplicarDiaProposto.mockResolvedValueOnce({ ...sugerida, substituiPrescricaoId: 'ficha-indisponivel-de-outro-vinculo' });
    await expect(propostas.aplicar('proposta-de-outro-vinculo', hoje)).rejects.toBeInstanceOf(DiaPlanejadoIndisponivelError);
    expect((await plano.getDiasConectados())[hoje]).toMatchObject({ prescricaoId: original.id, aguardandoSubstituicao: 'retirada' });
    api.aplicarDiaProposto.mockResolvedValue(sugerida);
    await propostas.aplicar('sugestao', hoje);
    await expect(propostas.aplicar('sugestao', hoje)).rejects.toBeInstanceOf(DiaPlanejadoIndisponivelError);
    expect(await plano.getDiasConectados()).toEqual({
      [hoje]: { dia: hoje, prescricaoId: sugerida.prescricaoId, nome: sugerida.nome },
      [outroDia]: { dia: outroDia, prescricaoId: original.id, nome: original.nome, aguardandoSubstituicao: 'retirada' },
    });
  });

  it('escolhe outra ficha disponível ou descanso e mantém a pendência mesmo depois de restaurar a original', async () => {
    const { prescricoes, propostas, plano, api } = montarPlano();
    await propostas.aplicar('proposta-anterior', hoje);
    await plano.aplicarDia(aluno.id, { dia: outroDia, prescricaoId: original.id, nome: original.nome });
    await prescricoes.arquivar(original.id, true);
    await prescricoes.recebidas();
    await prescricoes.arquivar(original.id, false);
    expect((await plano.getDiasConectados())[hoje]).toMatchObject({ aguardandoSubstituicao: 'arquivada' });
    await expect(propostas.escolherSubstituta(hoje, original.id, original)).rejects.toBeInstanceOf(DiaPlanejadoIndisponivelError);
    await expect(propostas.escolherSubstituta(hoje, original.id, { ...alternativa, id: 'ficha-de-outra-conta' }))
      .rejects.toBeInstanceOf(DiaPlanejadoIndisponivelError);
    await propostas.escolherSubstituta(hoje, original.id, alternativa);
    await propostas.escolherSubstituta(outroDia, original.id, null);
    api.aplicarDiaProposto.mockResolvedValue({ dia: hoje, prescricaoId: 'sugerida', nome: 'Substituta', substituiPrescricaoId: original.id });
    await expect(propostas.aplicar('sugestao-tardia', hoje)).rejects.toBeInstanceOf(DiaPlanejadoIndisponivelError);
    expect(await plano.getDiasConectados()).toEqual({
      [hoje]: { dia: hoje, prescricaoId: alternativa.id, nome: alternativa.nome },
      [outroDia]: { dia: outroDia, prescricaoId: null, nome: null },
    });
  });

  it('aguarda mesmo com uma sugestão de rotação disponível e reconhece a ficha própria escolhida', async () => {
    const { db, plano, prescricoes, propostas, sugerir, trocarConta } = montarPlano();
    await db.run(`INSERT INTO treinos (id, name, created_at, updated_at) VALUES ('proprio', 'Treino próprio', ?, ?)`, [publicadaEm, publicadaEm]);
    await db.run(`INSERT INTO exercises
      (id, name, normalized_name, group_muscle, category, equipment, load_unit, is_custom, created_at, updated_at)
      VALUES ('supino', 'Supino', 'supino', 'Peito', 'Composto', 'Barra', 'kg', 0, ?, ?)`, [publicadaEm, publicadaEm]);
    await db.run(`INSERT INTO treino_exercicios (id, treino_id, exercicio_id, ordem) VALUES ('serie-propria', 'proprio', 'supino', 1)`);
    expect(await sugerir.execute()).toMatchObject({ treino: { id: 'proprio' }, fonte: 'rotacao' });
    await plano.aplicarDia('outro-aluno', { dia: hoje, prescricaoId: null, nome: null });
    await propostas.aplicar('proposta-anterior', hoje);
    await prescricoes.arquivar(original.id, true);
    expect(await sugerir.execute()).toBeNull();
    await expect(plano.substituirPorTreinoLocal(hoje, 'outra-ficha', 'proprio')).rejects.toBeInstanceOf(DiaPlanejadoIndisponivelError);
    await plano.substituirPorTreinoLocal(hoje, original.id, 'proprio');
    expect(await sugerir.execute()).toMatchObject({ treino: { id: 'proprio' }, fonte: 'plano' });
    expect((await plano.getDiasConectados())[hoje]).toBeUndefined();
    trocarConta('outro-aluno');
    expect((await plano.getDiasConectados())[hoje]).toEqual({ dia: hoje, prescricaoId: null, nome: null });
    expect(await sugerir.execute()).toBeNull();
  });

  it('usa a revisão confirmada pela API e volta a aguardar se a substituta ficar indisponível', async () => {
    const { locais, plano, prescricoes, propostas, api } = montarPlano();
    await propostas.aplicar('proposta-anterior', hoje);
    await prescricoes.arquivar(original.id, true);
    await locais.salvarFicha(aluno.id, { ...alternativa, arquivada: true, estadoRev: 1 });
    api.aplicarDiaProposto.mockResolvedValueOnce({ dia: hoje, nome: alternativa.nome, prescricaoId: alternativa.id,
      substituiPrescricaoId: original.id, estadoRev: 2 });
    await propostas.aplicar('sugestao-com-ficha-restaurada', hoje);
    expect((await plano.getDiasConectados())[hoje]).toEqual({ dia: hoje, nome: alternativa.nome, prescricaoId: alternativa.id });
    await locais.salvarFicha(aluno.id, { ...alternativa, arquivada: true, estadoRev: 3 });
    expect((await plano.getDiasConectados())[hoje]).toMatchObject({ prescricaoId: alternativa.id, aguardandoSubstituicao: 'arquivada' });
  });
});
