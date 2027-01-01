import { projetarRevisaoPublicada } from '../avaliacoes/avaliacoes.service';
import type { PrismaService } from '../prisma/prisma.service';

import { CompartilhamentoItensService } from './compartilhamento-itens.service';
import type { VinculoAcompanhamentoPolicy } from './vinculo-acompanhamento.policy';

const concedidoEm = new Date('2026-12-05T12:00:00.000Z');
const data = new Date('2026-12-01T00:00:00.000Z');

function servico(linhas: unknown[]) {
  const tx = { $queryRaw: jest.fn().mockResolvedValue(linhas) };
  const prisma = { $transaction: (fn: (cliente: unknown) => unknown) => fn(tx) };
  const politica = { exigirAcompanhamentoDoPersonal: jest.fn().mockResolvedValue({ alunoId: 'aluno-1' }) };
  return { tx, service: new CompartilhamentoItensService(prisma as unknown as PrismaService, politica as unknown as VinculoAcompanhamentoPolicy) };
}

describe('fotos compartilhadas com pose e avaliação (#255)', () => {
  const foto = { tipo: 'foto', concedidoEm, data, revisao: null, formato: 'image/jpeg', tamanho: 9 };

  it('leva pose e data; o id da avaliação só quando a consulta o devolve; pose desconhecida não sai', async () => {
    const { service } = servico([
      { ...foto, id: 'f1', pose: 'frente', avaliacaoId: 'av-1' },
      { ...foto, id: 'f2', pose: 'costas', avaliacaoId: null },
      { ...foto, id: 'f3', pose: 'outra', avaliacaoId: null },
    ]);
    const base = { tipo: 'foto', concedidoEm: concedidoEm.toISOString(), data: '2026-12-01', revisao: null, formato: 'image/jpeg', tamanho: 9 };

    const { itens } = await service.listarCompartilhados('personal-1', 'destino');

    expect(itens).toStrictEqual([
      { ...base, id: 'f1', pose: 'frente', avaliacaoId: 'av-1' }, { ...base, id: 'f2', pose: 'costas' }, { ...base, id: 'f3' },
    ]);
  });

  it('a consulta só traz o id da avaliação por uma concessão vigente do mesmo vínculo e aluno', async () => {
    const { service, tx } = servico([]);
    await service.listarCompartilhados('personal-1', 'destino');
    const sql = (tx.$queryRaw.mock.calls[0][0] as string[]).join('?').replace(/\s+/g, ' ');
    expect(sql).toContain('f.pose, ca.avaliacao_id FROM compartilhamentos_fotos c');
    expect(sql).toContain('LEFT JOIN compartilhamentos_avaliacoes ca ON ca.vinculo_id = c.vinculo_id AND ca.aluno_id = c.aluno_id'
      + ' AND ca.avaliacao_id = c.avaliacao_id AND ca.vinculo_origem_id = c.vinculo_origem_id AND ca.revogado_em IS NULL');
  });
});

describe('dobras e gordura na avaliação compartilhada (#255)', () => {
  const linha = (composicao: unknown, gordura: unknown) => ({
    id: 'av-1', data, objetivos: null, experiencia: null, limitacoes: null, observacoes: null, pesoKg: 70, alturaCm: null,
    circunferencias: [], testes: [], publicadaEm: concedidoEm, revisaoAtual: 2, composicao, gordura,
  });
  const pessoais = { sexo: 'feminino', nascimento: '1990-01-01' };
  const ler = (atual: unknown, snapshot: unknown, revisao: number) => projetarRevisaoPublicada({
    avaliacao: { findFirst: jest.fn().mockResolvedValue(atual) }, revisaoAvaliacao: { findUnique: jest.fn().mockResolvedValue(snapshot) },
  } as never, 'av-1', revisao);

  it('usa a revisão concedida, não a mais nova, e nunca leva sexo nem nascimento', async () => {
    const atual = linha({ dobrasMm: { coxa: 10 }, ...pessoais }, { percentual: 15, protocolo: 'jp7' });
    const anterior = linha({ dobrasMm: { coxa: 20 }, ...pessoais }, { percentual: 22, protocolo: 'jp3' });

    const concedida = await ler(atual, anterior, 1);

    expect(concedida).toMatchObject({ composicao: { dobrasMm: { coxa: 20 } }, gordura: { percentual: 22, protocolo: 'jp3' } });
    expect(JSON.stringify(concedida)).not.toMatch(/sexo|nascimento|feminino|1990/);
    expect((await ler(atual, anterior, 2))?.composicao).toStrictEqual({ dobrasMm: { coxa: 10 } });
  });

  it('sem dobras na revisão concedida, nada é dito, mesmo que a mais nova tenha', async () => {
    const concedida = await ler(linha({ dobrasMm: { coxa: 10 } }, { percentual: 15, protocolo: 'jp7' }), linha(pessoais, null), 1);
    expect(concedida).not.toHaveProperty('composicao');
    expect(concedida).not.toHaveProperty('gordura');
  });
});
