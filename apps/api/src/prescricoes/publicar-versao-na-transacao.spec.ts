import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import type { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { FichaMudouError, PrescricoesService } from './prescricoes.service';

const publicadaEm = new Date('2026-12-01T05:00:00Z');
const exercicio = (exercicioId: string, nome: string, ordem: number, recomendacao: object | null = null) => ({
  versaoId: 'versao-3', exercicioId, ordem, nome, tipo: 'reps_load', recomendacao, proprio: false, instrucoes: null, midiaId: null, midiaUrl: null,
});
const vigente = {
  id: 'versao-3', prescricaoId: 'ficha', numero: 3, nome: 'Treino A', publicadaEm,
  prescricao: {
    id: 'ficha', nomeAutor: 'Personal', arquivada: false, estadoRev: 0, retiradaEm: null,
    vinculo: { id: 'vinculo', personalId: 'personal', aluno: { id: 'aluno', name: 'Ana', email: 'ana@example.test' } },
  },
  exercicios: [exercicio('supino', 'Supino reto', 0, { series: 3 }), exercicio('prancha', 'Prancha', 1)],
};

function montar({ retiradaEm = null as Date | null, numero = 3 } = {}) {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: 'ficha', arquivada: false, retiradaEm }]),
    prescricao: { findUnique: jest.fn().mockResolvedValue({ vinculoId: 'vinculo' }) },
    exercise: { findMany: jest.fn().mockResolvedValue([
      { id: 'supino', name: 'Supino reto', trackingType: 'reps_load', isCustom: false },
      { id: 'prancha', name: 'Prancha', trackingType: 'hold', isCustom: false },
      { id: 'remada', name: 'Remada curvada', trackingType: 'reps_load', isCustom: false },
    ]) },
    versaoPrescricao: {
      findFirst: jest.fn().mockResolvedValue({ ...vigente, numero }),
      create: jest.fn().mockImplementation(async ({ data }: { data: { numero: number; nome: string } }) => ({ ...vigente, numero: data.numero, nome: data.nome })),
    },
  };
  const vinculos = { exigirAcompanhamentoDoPersonal: jest.fn().mockResolvedValue({ personalId: 'personal', alunoId: 'aluno' }) };
  const service = new PrescricoesService({} as PrismaService, {} as PilotoProfissionalService, vinculos as unknown as VinculoAcompanhamentoPolicy);
  const publicar = (versaoBase: number, alterar = jest.fn().mockReturnValue({ nome: 'Treino A', exercicioIds: ['supino', 'prancha', 'remada'] })) => ({
    alterar, resultado: service.publicarVersaoNaTransacao(tx as unknown as Prisma.TransactionClient, 'personal', 'ficha', versaoBase, alterar),
  });
  return { tx, vinculos, publicar };
}

describe('PrescricoesService.publicarVersaoNaTransacao', () => {
  it('publica a próxima versão na transação de quem chama, a partir da ficha vigente, com o personal como autor', async () => {
    const { tx, vinculos, publicar } = montar();

    const { alterar, resultado } = publicar(3);

    expect(await resultado).toMatchObject({ id: 'ficha', versao: 4, autor: { id: 'personal', nome: 'Personal' } });
    // A ficha é buscada como do personal, o gate é o de atendimento e a linha é travada antes de ler a versão.
    expect(tx.prescricao.findUnique).toHaveBeenCalledWith({ where: { id: 'ficha', vinculo: { personalId: 'personal' } }, select: { vinculoId: true } });
    expect(vinculos.exigirAcompanhamentoDoPersonal).toHaveBeenCalledWith(tx, 'personal', 'vinculo', 'atendimento');
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.versaoPrescricao.findFirst.mock.invocationCallOrder[0]);
    // Quem altera recebe a ficha vigente como o personal a vê.
    expect(alterar).toHaveBeenCalledWith(expect.objectContaining({
      id: 'ficha', versao: 3, nome: 'Treino A',
      exercicios: [{ id: 'supino', nome: 'Supino reto', tipo: 'reps_load', recomendacao: { series: 3 } }, { id: 'prancha', nome: 'Prancha', tipo: 'reps_load' }],
    }));
    expect(tx.versaoPrescricao.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      prescricaoId: 'ficha', numero: 4, nome: 'Treino A',
      exercicios: { create: [
        expect.objectContaining({ exercicioId: 'supino', ordem: 0 }), expect.objectContaining({ exercicioId: 'prancha', ordem: 1 }),
        expect.objectContaining({ exercicioId: 'remada', ordem: 2, nome: 'Remada curvada' }),
      ] },
    }) }));
  });

  it.each([
    ['a ficha está em versão mais nova que a esperada', { numero: 4 }],
    ['a ficha foi retirada', { retiradaEm: new Date() }],
  ])('se %s, recusa com FichaMudouError sem montar nem publicar nada', async (_, estado) => {
    const { tx, publicar } = montar(estado);
    const { alterar, resultado } = publicar(3);
    await expect(resultado).rejects.toBeInstanceOf(FichaMudouError);
    expect(alterar).not.toHaveBeenCalled();
    expect(tx.versaoPrescricao.create).not.toHaveBeenCalled();
  });

  it('ficha que não é deste personal: 404 antes de qualquer gate ou trava', async () => {
    const { tx, vinculos, publicar } = montar();
    tx.prescricao.findUnique.mockResolvedValue(null);
    await expect(publicar(3).resultado).rejects.toBeInstanceOf(NotFoundException);
    expect(vinculos.exigirAcompanhamentoDoPersonal).not.toHaveBeenCalled();
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('a recusa do gate (vínculo ou conta em consulta) segue como veio, sem publicar', async () => {
    const { tx, vinculos, publicar } = montar();
    vinculos.exigirAcompanhamentoDoPersonal.mockRejectedValue(new ForbiddenException({ code: 'VINCULO_EM_CONSULTA' }));
    await expect(publicar(3).resultado).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.versaoPrescricao.create).not.toHaveBeenCalled();
  });

  it('valem as regras de publicação: exercício fora do catálogo do personal e da ficha anterior é recusado', async () => {
    const { tx, publicar } = montar();
    const alterar = jest.fn().mockReturnValue({ nome: 'Treino A', exercicioIds: ['supino', 'inventado'] });
    await expect(publicar(3, alterar).resultado).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.versaoPrescricao.create).not.toHaveBeenCalled();
  });

  it('o erro lançado por quem altera (ficha sem o exercício da proposta) interrompe a publicação', async () => {
    const { tx, publicar } = montar();
    const alterar = jest.fn().mockImplementation(() => { throw new FichaMudouError(); });
    await expect(publicar(3, alterar).resultado).rejects.toBeInstanceOf(FichaMudouError);
    expect(tx.versaoPrescricao.create).not.toHaveBeenCalled();
  });
});
