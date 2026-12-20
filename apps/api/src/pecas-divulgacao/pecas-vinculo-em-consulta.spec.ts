import type { PrismaService } from '../prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { PecasDivulgacaoController } from './pecas-divulgacao.controller';
import { PecasDivulgacaoService } from './pecas-divulgacao.service';

const criadaEm = new Date('2026-01-11T00:00:00Z');
const snapshot = { exercicio: 'Supino', inicio: '2026-01-01', fim: '2026-01-31', cargas: [{ data: '2026-01-03', cargaMaximaKg: 80 }] };
const peca = (id: string, vinculo?: { encerradoEm: Date | null; emConsulta: { vinculoId: string }[] }) => ({
  id, snapshot, criadaEm, revogadaEm: null, canais: [], ...(vinculo ? { vinculo } : {}),
});
const emConsulta = [{ vinculoId: 'vinculo' }];

function simular(pecas: ReturnType<typeof peca>[]) {
  const findMany = jest.fn().mockResolvedValue(pecas);
  const service = new PecasDivulgacaoService({ pecaDivulgacao: { findMany } } as unknown as PrismaService, {} as VinculoAcompanhamentoPolicy);
  return { findMany, controller: new PecasDivulgacaoController(service) };
}

describe('Peças de divulgação: vínculo em modo de consulta', () => {
  it('a lista do personal marca só as peças de vínculo ativo em consulta', async () => {
    const { controller, findMany } = simular([
      peca('em-consulta', { encerradoEm: null, emConsulta }),
      peca('ativa', { encerradoEm: null, emConsulta: [] }),
      peca('encerrada', { encerradoEm: criadaEm, emConsulta }),
    ]);

    const lista = await controller.listarPersonal({ id: 'personal' });

    expect(lista.map(({ id, emConsulta: marca }) => [id, marca])).toEqual([['em-consulta', true], ['ativa', undefined], ['encerrada', undefined]]);
    expect(lista[1]).not.toHaveProperty('emConsulta');
    expect(lista[2]).not.toHaveProperty('emConsulta');
    expect(findMany.mock.calls[0][0].include.vinculo).toEqual({ select: { encerradoEm: true, emConsulta: { select: { vinculoId: true } } } });
  });

  it('a lista do aluno não lê nem devolve a marca, mesmo com o vínculo em consulta', async () => {
    const { controller, findMany } = simular([peca('em-consulta', { encerradoEm: null, emConsulta })]);

    const [doAluno] = await controller.listarAluno({ id: 'aluno' });

    expect(doAluno).not.toHaveProperty('emConsulta');
    expect(findMany.mock.calls[0][0].include).not.toHaveProperty('vinculo');
  });
});
