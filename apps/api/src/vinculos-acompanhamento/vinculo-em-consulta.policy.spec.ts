import type { Prisma } from '@prisma/client';

import type { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';

import { VinculoAcompanhamentoPolicy } from './vinculo-acompanhamento.policy';

const par = { personalId: 'personal', alunoId: 'aluno' };

function montar(emConsulta: boolean) {
  const piloto = { exigirAcesso: jest.fn(), exigirAtendimento: jest.fn() };
  const tx = { $queryRaw: jest.fn().mockResolvedValue([{ ...par, emConsulta }]) };
  const policy = new VinculoAcompanhamentoPolicy(piloto as unknown as PilotoProfissionalService);
  return { policy, tx, db: tx as unknown as Prisma.TransactionClient };
}

describe('VinculoAcompanhamentoPolicy com o vínculo em Modo de consulta pela redução de capacidade', () => {
  it('recusa o atendimento com erro tipado para o personal', async () => {
    const { policy, db, tx } = montar(true);
    const erro = await policy.exigirAcompanhamentoDoPersonal(db, par.personalId, 'vinculo', 'atendimento').catch((e: unknown) => e);
    expect(erro).toMatchObject({ status: 403, code: 'VINCULO_EM_CONSULTA' });
    expect((erro as { getResponse(): unknown }).getResponse()).toEqual({ statusCode: 403, code: 'VINCULO_EM_CONSULTA', message: expect.any(String) });
    expect((tx.$queryRaw.mock.calls[0][0] as string[]).join('')).toContain('FROM vinculos_em_consulta q WHERE q.vinculo_id = vinculos_acompanhamento.id');
  });

  it('mantém a consulta: os dados do vínculo seguem disponíveis para leitura', async () => {
    const { policy, db } = montar(true);
    await expect(policy.exigirAcompanhamentoDoPersonal(db, par.personalId, 'vinculo', 'consulta')).resolves.toEqual(par);
  });

  it('fora da consulta, atende normalmente e devolve só o par', async () => {
    const { policy, db } = montar(false);
    await expect(policy.exigirAcompanhamentoDoPersonal(db, par.personalId, 'vinculo', 'atendimento')).resolves.toEqual(par);
  });
});
