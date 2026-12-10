import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

const prefixo = `peca-${randomUUID()}`;
process.env.JWT_ACCESS_SECRET = `pecas-e2e-${'x'.repeat(32)}`;
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

interface Conta { id: string; token: string }

const alturasDasBarras = (svg: string) =>
  [...svg.matchAll(/<rect [^>]*height="(\d+)"[^>]*fill="#2563EB"/g)].map(([, altura]) => Number(altura));

describe('peças de divulgação (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let personal: Conta;
  let outroPersonal: Conta;
  let aluno: Conta;
  let outroAluno: Conta;
  let vinculoId: string;
  let pecaId: string;
  let bytesAutorizados: Buffer;

  const obter = (conta: Conta, path: string) => request(app.getHttpServer()).get(`/api/v1${path}`).auth(conta.token, { type: 'bearer' });
  const obterArquivo = (conta: Conta, path: string) => obter(conta, path).buffer(true).parse((resposta, callback) => {
    const partes: Buffer[] = [];
    resposta.on('data', (parte: Buffer) => partes.push(parte));
    resposta.on('end', () => callback(null, Buffer.concat(partes)));
  });
  const postar = (conta: Conta, path: string, body: object) => request(app.getHttpServer()).post(`/api/v1${path}`).auth(conta.token, { type: 'bearer' }).send(body);

  async function criarConta(nome: string, profissional = false): Promise<Conta> {
    const user = await prisma.user.create({ data: {
      email: `${prefixo}-${randomUUID()}@example.test`, password: randomUUID(), name: nome,
      cadastroProfissional: profissional ? { create: {
        nome: `${nome} CREF`, estado: 'APROVADO', numeroRegistro: '123G', conselhoRegional: 'CREF',
        aprovadoEm: new Date(), revisadoEm: new Date(), revisorId: 'revisor-falso', validadeCip: new Date('2099-12-31'),
      } } : undefined,
      liberacoesPilotoProfissional: profissional ? { create: { concedidoEm: new Date(), concedidoPor: 'operador-falso' } } : undefined,
    } });
    return { id: user.id, token: app.get(JwtService).sign({ sub: user.id, email: user.email }, { secret: process.env.JWT_ACCESS_SECRET }) };
  }

  async function vinculoComCargas(dono: Conta, aluna: Conta, exercicioId: string, cargas: [string, number][], proprio = false) {
    const vinculo = await prisma.vinculoAcompanhamento.create({ data: { personalId: dono.id, alunoId: aluna.id, iniciadoEm: new Date() } });
    const ficha = await prisma.prescricao.create({ data: {
      id: randomUUID(), vinculoId: vinculo.id, nomeAutor: 'Autor falso',
      versoes: { create: { numero: 1, nome: 'Ficha privada', exercicios: { create: {
        exercicioId, ordem: 0, nome: proprio ? 'Nome livre do personal' : 'Levantamento seguro', tipo: 'musculação', proprio,
      } } } },
    } });
    for (const [dia, cargaKg] of cargas) {
      const sessao = await prisma.sessaoPrescrita.create({ data: {
        id: randomUUID(), prescricaoId: ficha.id, versao: 1, iniciadaEm: new Date(`${dia}T10:00:00Z`), concluidaEm: new Date(`${dia}T11:00:00Z`),
      } });
      await prisma.registroSessaoPrescrita.create({ data: { sessaoId: sessao.id, exercicioId, ordem: 0, cargaKg } });
    }
    return vinculo.id;
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(buildValidationPipe());
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = app.get(PrismaService);
    personal = await criarConta('Personal Fixture', true);
    outroPersonal = await criarConta('Outro Personal', true);
    aluno = await criarConta('Aluno Fixture');
    outroAluno = await criarConta('Outro Aluno');
    const vinculo = await prisma.vinculoAcompanhamento.create({ data: { personalId: personal.id, alunoId: aluno.id, iniciadoEm: new Date() } });
    vinculoId = vinculo.id;
    const ficha = await prisma.prescricao.create({ data: {
      id: randomUUID(), vinculoId, nomeAutor: 'Personal Fixture',
      versoes: { create: { numero: 1, nome: 'Ficha privada não exportada', exercicios: { create: {
        exercicioId: 'exercicio-falso', ordem: 0, nome: 'Supino seguro', tipo: 'musculação', proprio: false,
      } } } },
    } });
    for (const [day, load] of [['2026-01-03', 20], ['2026-01-10', 30]] as const) {
      const sessao = await prisma.sessaoPrescrita.create({ data: {
        id: randomUUID(), prescricaoId: ficha.id, versao: 1, iniciadaEm: new Date(`${day}T10:00:00Z`), concluidaEm: new Date(`${day}T11:00:00Z`),
      } });
      await prisma.registroSessaoPrescrita.create({ data: {
        sessaoId: sessao.id, exercicioId: 'exercicio-falso', ordem: 0, cargaKg: load,
      } });
    }
    expect(await prisma.pecaDivulgacao.count({ where: { vinculoId } })).toBe(0);
  });

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
    await app?.close();
  });

  it('congela snapshot privado, dá aceite granular repetível e permite download do titular após encerrar o vínculo', async () => {
    const resposta = await postar(personal, '/pecas-divulgacao', {
      vinculoId, exercicioId: 'exercicio-falso', inicio: '2026-01-01', fim: '2026-01-31', canais: ['Instagram', 'Site próprio'],
    }).expect(200);
    pecaId = resposta.body.id as string;
    expect(resposta.body).toMatchObject({
      snapshot: { exercicio: 'Supino seguro', inicio: '2026-01-01', fim: '2026-01-31', cargas: [
        { data: '2026-01-03', cargaMaximaKg: 20 }, { data: '2026-01-10', cargaMaximaKg: 30 },
      ] },
      canais: [{ nome: 'Instagram', estado: 'pendente', aceitoEm: null }, { nome: 'Site próprio', estado: 'pendente', aceitoEm: null }],
    });
    expect(JSON.stringify(resposta.body)).not.toMatch(/Personal Fixture|Aluno Fixture|Ficha privada|exercicio-falso|sessao/i);

    await obter(outroAluno, '/pecas-divulgacao/aluno').expect(200, []);
    await obter(outroPersonal, '/pecas-divulgacao/personal').expect(200, []);
    await obter(outroPersonal, `/pecas-divulgacao/${pecaId}/arquivo?canal=Instagram`).expect(404);
    await obter(personal, `/pecas-divulgacao/${pecaId}/arquivo?canal=Instagram`).expect(404);
    await postar(outroAluno, `/pecas-divulgacao/${pecaId}/aceites`, { canais: ['Instagram'] }).expect(404);
    await postar(aluno, `/pecas-divulgacao/${pecaId}/aceites`, { canais: ['canal não proposto'] }).expect(404);

    const aceite = await postar(aluno, `/pecas-divulgacao/${pecaId}/aceites`, { canais: ['Instagram'] }).expect(200);
    const aceiteEm = aceite.body.canais.find((canal: { nome: string }) => canal.nome === 'Instagram')?.aceitoEm;
    expect(aceite.body.canais).toEqual(expect.arrayContaining([
      { nome: 'Instagram', estado: 'aceito', aceitoEm: expect.any(String) },
      { nome: 'Site próprio', estado: 'pendente', aceitoEm: null },
    ]));
    const repetido = await postar(aluno, `/pecas-divulgacao/${pecaId}/aceites`, { canais: ['Instagram'] }).expect(200);
    expect(repetido.body.canais.find((canal: { nome: string }) => canal.nome === 'Instagram')?.aceitoEm).toBe(aceiteEm);
    await obter(personal, `/pecas-divulgacao/${pecaId}/arquivo?canal=Site%20pr%C3%B3prio`).expect(404);

    const arquivo = await obterArquivo(personal, `/pecas-divulgacao/${pecaId}/arquivo?canal=Instagram`).expect(200);
    bytesAutorizados = arquivo.body as Buffer;
    expect(arquivo.headers['content-type']).toContain('image/svg+xml');
    expect(arquivo.headers['cache-control']).toBe('private, no-store');
    expect(arquivo.headers['x-content-type-options']).toBe('nosniff');
    const svg = bytesAutorizados.toString('utf8');
    expect(svg).toContain('Supino seguro');
    expect(svg).toContain('2026-01-01');
    expect(svg).toContain('2026-01-31');
    expect(svg).toContain('2026-01-03');
    expect(svg).toContain('2026-01-10');
    expect(svg).toContain('20 kg');
    expect(svg).toContain('30 kg');
    expect(alturasDasBarras(svg)).toEqual([100, 150]);
    expect(svg).not.toMatch(/Personal Fixture|Aluno Fixture|Ficha privada|exercicio-falso|sessao/i);

    const propostaExtra = await postar(personal, `/pecas-divulgacao/${pecaId}/canais`, { canais: ['TikTok'] }).expect(200);
    expect(propostaExtra.body.canais).toEqual(expect.arrayContaining([
      { nome: 'Instagram', estado: 'aceito', aceitoEm: aceiteEm },
      { nome: 'TikTok', estado: 'pendente', aceitoEm: null },
    ]));
    const novoAceite = await postar(aluno, `/pecas-divulgacao/${pecaId}/aceites`, { canais: ['TikTok'] }).expect(200);
    expect(novoAceite.body.canais.find((canal: { nome: string }) => canal.nome === 'Instagram')?.aceitoEm).toBe(aceiteEm);
    await postar(personal, `/pecas-divulgacao/${pecaId}/canais`, { canais: ['YouTube'] }).expect(200);
    await postar(outroPersonal, `/pecas-divulgacao/${pecaId}/canais`, { canais: ['Blog'] }).expect(404);

    await prisma.vinculoAcompanhamento.update({ where: { id: vinculoId }, data: { encerradoEm: new Date(), encerradoPorId: aluno.id } });
    await obter(personal, `/prescricoes/vinculos/${vinculoId}/resumo`).expect(404);
    await obter(personal, '/pecas-divulgacao/personal').expect(200).expect(({ body }) => {
      expect(body).toContainEqual(expect.objectContaining({ id: pecaId }));
    });
    const aposEncerrar = await obterArquivo(personal, `/pecas-divulgacao/${pecaId}/arquivo?canal=Instagram`).expect(200);
    expect(aposEncerrar.body).toEqual(bytesAutorizados);
    await obter(outroPersonal, `/pecas-divulgacao/${pecaId}/arquivo?canal=Instagram`).expect(404);
    await postar(aluno, `/pecas-divulgacao/${pecaId}/aceites`, { canais: ['YouTube'] }).expect(404);
    await obter(personal, `/pecas-divulgacao/${pecaId}/arquivo?canal=YouTube`).expect(404);
    await postar(personal, `/pecas-divulgacao/${pecaId}/canais`, { canais: ['Blog'] }).expect(404);
  });

  it('registra um único aceite sob aprovações concorrentes do mesmo canal', async () => {
    const novoVinculo = await prisma.vinculoAcompanhamento.create({ data: {
      personalId: outroPersonal.id, alunoId: outroAluno.id, iniciadoEm: new Date(),
    } });
    const ficha = await prisma.prescricao.create({ data: {
      id: randomUUID(), vinculoId: novoVinculo.id, nomeAutor: 'Outro Personal',
      versoes: { create: { numero: 1, nome: 'Ficha concorrente', exercicios: { create: {
        exercicioId: 'exercicio-concorrente', ordem: 0, nome: 'Remada segura', tipo: 'musculação', proprio: false,
      } } } },
    } });
    const sessao = await prisma.sessaoPrescrita.create({ data: {
      id: randomUUID(), prescricaoId: ficha.id, versao: 1, iniciadaEm: new Date('2026-03-01T10:00:00Z'), concluidaEm: new Date('2026-03-01T11:00:00Z'),
    } });
    await prisma.registroSessaoPrescrita.create({ data: { sessaoId: sessao.id, exercicioId: 'exercicio-concorrente', ordem: 0, cargaKg: 40 } });
    const peca = await postar(outroPersonal, '/pecas-divulgacao', {
      vinculoId: novoVinculo.id, exercicioId: 'exercicio-concorrente', inicio: '2026-03-01', fim: '2026-03-01', canais: ['Instagram'],
    }).expect(200);
    await postar(personal, '/pecas-divulgacao', {
      vinculoId: novoVinculo.id, exercicioId: 'exercicio-concorrente', inicio: '2026-03-01', fim: '2026-03-01', canais: ['Instagram'],
    }).expect(404);
    const respostas = await Promise.all([0, 1, 2].map(() =>
      postar(outroAluno, `/pecas-divulgacao/${peca.body.id}/aceites`, { canais: ['Instagram'] })));
    expect(respostas.map(({ status }) => status)).toEqual([200, 200, 200]);
    const datas = new Set(respostas.map(({ body }) => body.canais[0].aceitoEm));
    expect(datas.size).toBe(1);
    expect(await prisma.canalPecaDivulgacao.count({ where: { pecaId: peca.body.id, aceitoEm: { not: null } } })).toBe(1);
    await postar(outroAluno, `/pecas-divulgacao/${peca.body.id}/canais`, { canais: ['Blog'] }).expect(404);
    await obter(personal, `/pecas-divulgacao/${peca.body.id}/arquivo?canal=Instagram`).expect(404);
  });

  it('documenta os endpoints e schemas completos no OpenAPI', () => {
    const { paths, components } = SwaggerModule.createDocument(app, new DocumentBuilder().addBearerAuth().build());
    expect(paths['/api/v1/pecas-divulgacao']?.post?.requestBody).toBeDefined();
    expect(paths['/api/v1/pecas-divulgacao']?.post?.responses?.['200']).toBeDefined();
    expect(paths['/api/v1/pecas-divulgacao/{id}/aceites']?.post?.responses?.['404']).toBeDefined();
    expect(paths['/api/v1/pecas-divulgacao/{id}/arquivo']?.get?.responses?.['200']).toBeDefined();
    expect(components?.schemas?.['CriarPecaDivulgacaoDto']).toMatchObject({ required: ['vinculoId', 'exercicioId', 'inicio', 'fim', 'canais'] });
    expect(components?.schemas?.['PecaDivulgacaoDto']).toBeDefined();
  });

  it('escapa o rótulo seguro de exercício personalizado no artefato SVG', async () => {
    const novoVinculo = await prisma.vinculoAcompanhamento.create({ data: {
      personalId: personal.id, alunoId: aluno.id, iniciadoEm: new Date(),
    } });
    const ficha = await prisma.prescricao.create({ data: {
      id: randomUUID(), vinculoId: novoVinculo.id, nomeAutor: 'Personal Fixture',
      versoes: { create: { numero: 1, nome: 'Ficha privada', exercicios: { create: {
        exercicioId: 'exercicio-personalizado-falso', ordem: 0, nome: 'Nome identificável removido', tipo: 'musculação', proprio: true,
      } } } },
    } });
    const sessao = await prisma.sessaoPrescrita.create({ data: {
      id: randomUUID(), prescricaoId: ficha.id, versao: 1, iniciadaEm: new Date('2026-02-01T10:00:00Z'), concluidaEm: new Date('2026-02-01T11:00:00Z'),
    } });
    await prisma.registroSessaoPrescrita.create({ data: {
      sessaoId: sessao.id, exercicioId: 'exercicio-personalizado-falso', ordem: 0, cargaKg: 25,
    } });
    const peca = await postar(personal, '/pecas-divulgacao', {
      vinculoId: novoVinculo.id, exercicioId: 'exercicio-personalizado-falso', tituloDivulgacao: 'Corda & <script>alert(1)</script>',
      inicio: '2026-02-01', fim: '2026-02-01', canais: ['Instagram'],
    }).expect(200);
    expect(peca.body.snapshot.exercicio).toBe('Corda & <script>alert(1)</script>');
    await postar(aluno, `/pecas-divulgacao/${peca.body.id}/aceites`, { canais: ['Instagram'] }).expect(200);
    const arquivo = await obterArquivo(personal, `/pecas-divulgacao/${peca.body.id}/arquivo?canal=Instagram`).expect(200);
    const svg = (arquivo.body as Buffer).toString('utf8');
    expect(svg).toContain('Corda &amp; &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(svg).not.toContain('<script>');
  });

  it('recusa com 400, sem gravar, rótulos identificáveis, duplicados, longos após NFKC, período inválido e título com nome', async () => {
    const vinculo = await vinculoComCargas(personal, outroAluno, 'exercicio-guardas', [['2026-04-01', 10]], true);
    const base = { vinculoId: vinculo, exercicioId: 'exercicio-guardas', inicio: '2026-04-01', fim: '2026-04-01', tituloDivulgacao: 'Puxada', canais: ['Instagram'] };
    const recusas: object[] = [
      { canais: ['contato a@b.c'] },
      { canais: [`Site ${randomUUID()}`] },
      { canais: ['WhatsApp 27999998888'] },
      { canais: ['   '] },
      { canais: ['Insta', ' insta '] },
      { canais: ['Instagram', 'ÍNSTAGRAM'] },
      { canais: ['ﷺ'.repeat(5)] },
      { canais: ['ﬁ'.repeat(60)] },
      { inicio: '2026-04-02', fim: '2026-04-01' },
      { inicio: '2025-01-01', fim: '2026-04-01' },
      { tituloDivulgacao: undefined },
      { tituloDivulgacao: '  outro   ALUNO ' },
      { tituloDivulgacao: 'Personal Fixture' },
      { tituloDivulgacao: 'Puxada de a@b.c' },
      { tituloDivulgacao: 'ﷺ'.repeat(5) },
    ];
    for (const recusa of recusas) {
      const resposta = await postar(personal, '/pecas-divulgacao', { ...base, ...recusa });
      expect({ recusa, status: resposta.status }).toEqual({ recusa, status: 400 });
    }
    expect(await prisma.pecaDivulgacao.count({ where: { vinculoId: vinculo } })).toBe(0);

    const peca = await postar(personal, '/pecas-divulgacao', base).expect(200);
    expect(peca.body.snapshot.exercicio).toBe('Puxada');
    for (const canais of [['ﷺ'.repeat(5)], ['ﬁ'.repeat(60)], ['Blog', 'blog'], ['a@b.c']]) {
      await postar(personal, `/pecas-divulgacao/${peca.body.id}/canais`, { canais }).expect(400);
    }
    expect(await prisma.canalPecaDivulgacao.count({ where: { pecaId: peca.body.id } })).toBe(1);
  });

  it('mantém a evolução visível acima de 75 kg e fecha aceite, proposta e download da peça revogada', async () => {
    const vinculo = await vinculoComCargas(outroPersonal, aluno, 'exercicio-pesado', [['2026-05-01', 80], ['2026-05-08', 120]]);
    const peca = await postar(outroPersonal, '/pecas-divulgacao', {
      vinculoId: vinculo, exercicioId: 'exercicio-pesado', inicio: '2026-05-01', fim: '2026-05-31', canais: ['Instagram', 'Site'],
    }).expect(200);
    const idRevogada = peca.body.id as string;
    await postar(aluno, `/pecas-divulgacao/${idRevogada}/aceites`, { canais: ['Instagram'] }).expect(200);
    const arquivo = await obterArquivo(outroPersonal, `/pecas-divulgacao/${idRevogada}/arquivo?canal=Instagram`).expect(200);
    expect(alturasDasBarras((arquivo.body as Buffer).toString('utf8'))).toEqual([100, 150]);

    const canal = await prisma.canalPecaDivulgacao.findFirstOrThrow({ where: { pecaId: idRevogada, nome: 'Site' } });
    await expect(prisma.canalPecaDivulgacao.update({ where: { id: canal.id }, data: { aceitoEm: new Date(), aceitoPorId: outroAluno.id } }))
      .rejects.toThrow(/canais_peca_divulgacao_peca_id_aceito_por_id_fkey|Foreign key constraint/);
    await expect(prisma.pecaDivulgacao.update({ where: { id: idRevogada }, data: { revogadaEm: new Date(), revogadaPorId: outroPersonal.id } }))
      .rejects.toThrow(/pecas_divulgacao_revogada_pelo_aluno/);

    await prisma.pecaDivulgacao.update({ where: { id: idRevogada }, data: { revogadaEm: new Date(), revogadaPorId: aluno.id } });
    await postar(aluno, `/pecas-divulgacao/${idRevogada}/aceites`, { canais: ['Site'] }).expect(404);
    await postar(aluno, `/pecas-divulgacao/${idRevogada}/aceites`, { canais: ['Instagram'] }).expect(404);
    await obter(outroPersonal, `/pecas-divulgacao/${idRevogada}/arquivo?canal=Instagram`).expect(404);
    await postar(outroPersonal, `/pecas-divulgacao/${idRevogada}/canais`, { canais: ['Blog'] }).expect(404);
    expect(await prisma.canalPecaDivulgacao.count({ where: { pecaId: idRevogada } })).toBe(2);
    await obter(outroPersonal, '/pecas-divulgacao/personal').expect(200).expect(({ body }) => {
      expect(body).toContainEqual(expect.objectContaining({ id: idRevogada, revogadaEm: expect.any(String) }));
    });
  });
});
