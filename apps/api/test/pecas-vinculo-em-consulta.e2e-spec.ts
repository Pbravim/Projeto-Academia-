import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = randomUUID().repeat(2);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const api = '/api/v1';
const prefixo = `pvc-${randomUUID().slice(0, 8)}`;
interface Conta { id: string; token: string }

describe('Peças de divulgação com o vínculo em modo de consulta (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const http = () => request(app.getHttpServer());
  const get = (conta: Conta, path: string) => http().get(`${api}${path}`).auth(conta.token, { type: 'bearer' });
  const post = (conta: Conta, path: string, body: object = {}) => http().post(`${api}${path}`).auth(conta.token, { type: 'bearer' }).send(body);

  async function criarConta(profissional = false): Promise<Conta> {
    const conta = await prisma.user.create({ data: {
      email: `${prefixo}-${randomUUID()}@example.test`, password: randomUUID(), name: 'Conta de teste',
      cadastroProfissional: profissional ? { create: {
        nome: 'Profissional CREF', estado: 'APROVADO', numeroRegistro: '123G', conselhoRegional: 'CREF',
        aprovadoEm: new Date(), revisadoEm: new Date(), revisorId: 'revisor-e2e', validadeCip: new Date('2099-12-31'),
      } } : undefined,
      liberacoesPilotoProfissional: profissional ? { create: { concedidoEm: new Date(), concedidoPor: 'operador-e2e' } } : undefined,
    } });
    return { id: conta.id, token: app.get(JwtService).sign({ sub: conta.id, email: conta.email }, { secret: process.env.JWT_ACCESS_SECRET }) };
  }

  /** Vínculo ativo com uma peça já criada, como ficou antes de o limite de alunos ativos ser reduzido. */
  async function vinculoComPeca(personal: Conta, exercicio: string) {
    const aluno = await criarConta();
    const vinculo = await prisma.vinculoAcompanhamento.create({ data: { personalId: personal.id, alunoId: aluno.id, iniciadoEm: new Date() } });
    const peca = await prisma.pecaDivulgacao.create({ data: {
      id: randomUUID(), vinculoId: vinculo.id, personalId: personal.id, alunoId: aluno.id,
      snapshot: { exercicio, inicio: '2026-01-01', fim: '2026-01-31', cargas: [{ data: '2026-01-05', cargaMaximaKg: 40 }] },
      canais: { create: { id: randomUUID(), nome: 'Instagram', chave: 'instagram' } },
    } });
    return { aluno, vinculoId: vinculo.id, pecaId: peca.id };
  }
  const porEmConsulta = (vinculoId: string, personal: Conta) => prisma.vinculoEmConsulta.create({ data: { vinculoId, personalId: personal.id } });
  const listar = async (conta: Conta, papel: 'personal' | 'aluno'): Promise<{ id: string; emConsulta?: true }[]> =>
    (await get(conta, `/pecas-divulgacao/${papel}`).expect(200)).body;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = modulo.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(buildValidationPipe());
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
    await app?.close();
  });

  it('a lista do personal marca só as peças do vínculo em consulta, e a marca acompanha a recusa de propor canais', async () => {
    const personal = await criarConta(true);
    const ativa = await vinculoComPeca(personal, 'Supino');
    const consultada = await vinculoComPeca(personal, 'Agachamento');

    // Sem ninguém em consulta o campo nem aparece: nada muda para quem não teve redução.
    expect((await listar(personal, 'personal')).some((peca) => 'emConsulta' in peca)).toBe(false);

    await porEmConsulta(consultada.vinculoId, personal);
    const doPersonal = await listar(personal, 'personal');
    expect(doPersonal.map(({ id }) => id).sort()).toEqual([ativa.pecaId, consultada.pecaId].sort());
    expect(doPersonal.find(({ id }) => id === consultada.pecaId)).toMatchObject({ emConsulta: true });
    expect(doPersonal.find(({ id }) => id === ativa.pecaId)).not.toHaveProperty('emConsulta');

    // A marca corresponde ao que o servidor recusa: propor canais só passa na peça do vínculo que seguiu ativo.
    await post(personal, `/pecas-divulgacao/${consultada.pecaId}/canais`, { canais: ['TikTok'] }).expect(403)
      .expect(({ body }) => expect(body).toEqual({ statusCode: 403, code: 'VINCULO_EM_CONSULTA', message: expect.any(String) }));
    const proposta = (await post(personal, `/pecas-divulgacao/${ativa.pecaId}/canais`, { canais: ['TikTok'] }).expect(200)).body;
    expect(proposta.canais.map(({ nome }: { nome: string }) => nome)).toEqual(['Instagram', 'TikTok']);
    expect(proposta).not.toHaveProperty('emConsulta');
    expect(await prisma.canalPecaDivulgacao.count({ where: { pecaId: consultada.pecaId } })).toBe(1);
  });

  it('o aluno do vínculo em consulta lista a peça sem a marca: o motivo é da conta do personal', async () => {
    const personal = await criarConta(true);
    const consultada = await vinculoComPeca(personal, 'Remada');
    await porEmConsulta(consultada.vinculoId, personal);

    const doAluno = await listar(consultada.aluno, 'aluno');
    expect(doAluno.map(({ id }) => id)).toEqual([consultada.pecaId]);
    expect(doAluno[0]).not.toHaveProperty('emConsulta');
    expect(JSON.stringify(doAluno)).not.toMatch(/consulta|limite|redu|capacidade|vaga/i);
  });

  it('com o vínculo encerrado a peça segue listada sem a marca, e quando o vínculo volta à ativa a marca some', async () => {
    const personal = await criarConta(true);
    const encerrada = await vinculoComPeca(personal, 'Terra');
    const reativada = await vinculoComPeca(personal, 'Desenvolvimento');
    await porEmConsulta(encerrada.vinculoId, personal);
    await porEmConsulta(reativada.vinculoId, personal);
    await prisma.vinculoAcompanhamento.update({ where: { id: encerrada.vinculoId }, data: { encerradoEm: new Date() } });
    await prisma.vinculoEmConsulta.delete({ where: { vinculoId: reativada.vinculoId } });

    const doPersonal = await listar(personal, 'personal');
    expect(doPersonal.map(({ id }) => id).sort()).toEqual([encerrada.pecaId, reativada.pecaId].sort());
    expect(doPersonal.some((peca) => 'emConsulta' in peca)).toBe(false);
  });
});
