import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { AssinaturaProfissionalService } from '../src/assinatura-profissional/assinatura-profissional.service';
import { PRAZO_TOLERANCIA_DIAS } from '../src/assinatura-profissional/oferta-assinatura-profissional';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = randomUUID().repeat(2);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const api = '/api/v1';
// Curto: a parte local do e-mail (prefixo + UUID da conta) precisa caber em 64 caracteres.
const prefixo = `avc-${randomUUID().slice(0, 8)}`;
const DIA = 24 * 60 * 60 * 1_000;
const DIAS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'];
const periodo = { inicio: '2026-04-01', fim: '2026-04-30', fuso: 'UTC' };
interface Conta { id: string; token: string }

/**
 * #150: num vínculo em Modo de consulta o aluno deixa de gerar trabalho ou conteúdo novo para o
 * personal (aplicar dia de proposta, compartilhar sessões, aprovar canal de peça, enviar o relatório
 * de ciclo). O que é dele (registrar sessão, arquivar ficha, revogar o que já concedeu) continua liberado.
 */
describe('Aluno em vínculo em Modo de consulta (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let assinatura: AssinaturaProfissionalService;
  const supino = `${prefixo}-supino`;

  const http = () => request(app.getHttpServer());
  const com = (conta: Conta, pedido: request.Test) => pedido.auth(conta.token, { type: 'bearer' });
  const post = (conta: Conta, path: string, body: object = {}) => com(conta, http().post(`${api}${path}`)).send(body);
  const put = (conta: Conta, path: string, body: object = {}) => com(conta, http().put(`${api}${path}`)).send(body);
  const del = (conta: Conta, path: string) => com(conta, http().delete(`${api}${path}`));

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

  /** Vínculo ativo já com ficha publicada, proposta de plano e peça de divulgação, tudo criado antes do Modo de consulta. */
  async function vinculoAtendido(personal: Conta) {
    const aluno = await criarConta();
    const vinculo = await prisma.vinculoAcompanhamento.create({ data: { personalId: personal.id, alunoId: aluno.id, iniciadoEm: new Date() } });
    const fichaId = randomUUID();
    await post(personal, '/prescricoes', { id: fichaId, vinculoId: vinculo.id, nome: 'Ficha A', exercicioIds: [supino] }).expect(200);
    const propostaId = randomUUID();
    await post(personal, '/prescricoes/propostas-plano', {
      id: propostaId, vinculoId: vinculo.id, dias: DIAS.map((dia) => ({ dia, prescricaoId: dia === 'seg' ? fichaId : null })),
    }).expect(200);
    const peca = await prisma.pecaDivulgacao.create({ data: {
      id: randomUUID(), vinculoId: vinculo.id, personalId: personal.id, alunoId: aluno.id,
      snapshot: { exercicio: 'Supino', inicio: '2026-01-01', fim: '2026-01-31', cargas: [{ data: '2026-01-05', cargaMaximaKg: 40 }] },
      canais: { create: { id: randomUUID(), nome: 'Instagram', chave: 'instagram' } },
    } });
    // Plano em blocos do personal e o compartilhamento do relatório já ligado pelo aluno.
    const planoId = randomUUID();
    await prisma.planoPrescrito.create({ data: { id: planoId, versao: 1, vinculoId: vinculo.id, nomePersonal: 'Profissional CREF', nome: 'Ciclo A', blocos: [] } });
    await prisma.compartilhamentoRelatorioCiclo.create({ data: { vinculoId: vinculo.id } });
    return { aluno, vinculoId: vinculo.id, fichaId, propostaId, pecaId: peca.id, planoId };
  }
  type Vinculo = Awaited<ReturnType<typeof vinculoAtendido>>;

  const aplicarDia = ({ aluno, propostaId }: Vinculo) => post(aluno, `/prescricoes/propostas-plano/${propostaId}/aplicar`, { dia: 'seg' });
  const compartilharSessoes = ({ aluno, vinculoId }: Vinculo) => put(aluno, `/vinculos-acompanhamento/aluno/${vinculoId}/compartilhamentos/sessoes`, periodo);
  const aprovarCanal = ({ aluno, pecaId }: Vinculo) => post(aluno, `/pecas-divulgacao/${pecaId}/aceites`, { canais: ['Instagram'] });
  const enviarRelatorio = ({ aluno, vinculoId, planoId }: Vinculo) => post(aluno, `/relatorios-ciclo/vinculos/${vinculoId}`, {
    planoId, versao: 1, estado: 'em-andamento', inicio: '2026-04-01', fim: null, ate: '2026-04-30', semanasDecorridas: 4, totalSemanas: null,
    aderencia: { feitos: 0, previstos: 0, cumpridos: 0, percentual: null }, semanas: [], blocos: [], totalSeries: 0, volume: [], cargas: [], medidas: [],
  });
  const acoesBloqueadas = [aplicarDia, compartilharSessoes, aprovarCanal, enviarRelatorio];

  /** Recusa neutra: o motivo é da conta do personal, então nem o código nem o texto o revelam. */
  async function esperarRecusaNeutra(pedido: request.Test) {
    const { body } = await pedido.expect(403);
    expect(body).toEqual({ statusCode: 403, code: 'ACOMPANHAMENTO_SOMENTE_LEITURA', message: expect.any(String) });
    expect(JSON.stringify(body)).not.toMatch(/consulta|limite|redu|capacidade|vaga|assinatura|renov|venc|piloto|contrat/i);
  }

  async function nadaFoiGravado({ vinculoId, pecaId }: Vinculo) {
    expect(await prisma.compartilhamentoSessoes.count({ where: { vinculoId } })).toBe(0);
    expect(await prisma.canalPecaDivulgacao.count({ where: { pecaId, aceitoEm: { not: null } } })).toBe(0);
    expect(await prisma.relatorioCiclo.count({ where: { vinculoId } })).toBe(0);
  }

  const porEmConsulta = (vinculoId: string, personal: Conta) => prisma.vinculoEmConsulta.create({ data: { vinculoId, personalId: personal.id } });

  /** Assinatura do personal cuja vigência terminou há `ms`. */
  async function assinaturaVencidaHa(personal: Conta, ms: number) {
    const fim = new Date(Date.now() - ms);
    const inicio = new Date(fim.getTime() - 30 * DIA);
    await assinatura.processarEventos([{
      provedor: 'teste', eventoId: randomUUID(), userId: personal.id, tipo: 'ATIVACAO', ocorridoEm: inicio, vigenciaInicio: inicio, vigenciaFim: fim,
    }]);
  }

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = modulo.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(buildValidationPipe());
    await app.init();
    prisma = app.get(PrismaService);
    assinatura = app.get(AssinaturaProfissionalService);
    await prisma.exercise.create({ data: {
      id: supino, name: `${prefixo} Supino`, normalizedName: `${prefixo} supino`,
      category: 'Teste', groupMuscle: 'Teste', createdAt: '2026-01-01', updatedAt: '2026-01-01', isCustom: false,
    } });
  });

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
    await prisma?.exercise.deleteMany({ where: { id: { startsWith: prefixo } } });
    await app?.close();
  });

  it('vínculo em consulta pela redução de capacidade: aplicar dia, compartilhar sessões, aprovar canal e enviar o relatório de ciclo são recusados com o motivo neutro, e nada é gravado', async () => {
    const personal = await criarConta(true);
    const consultado = await vinculoAtendido(personal);
    const ativo = await vinculoAtendido(personal);
    await porEmConsulta(consultado.vinculoId, personal);

    for (const acao of acoesBloqueadas) await esperarRecusaNeutra(acao(consultado));
    await nadaFoiGravado(consultado);

    // O outro aluno do mesmo personal, cujo vínculo seguiu ativo, não é afetado.
    for (const acao of acoesBloqueadas) await acao(ativo).expect(200);
  });

  it('o que é do próprio aluno continua liberado no vínculo em consulta: registrar sessão, arquivar ficha e revogar o que já tinha concedido', async () => {
    const personal = await criarConta(true);
    const vinculo = await vinculoAtendido(personal);
    await compartilharSessoes(vinculo).expect(200);
    await aprovarCanal(vinculo).expect(200);
    await porEmConsulta(vinculo.vinculoId, personal);
    const { aluno, vinculoId, fichaId, pecaId } = vinculo;

    const sessaoId = randomUUID();
    await post(aluno, `/prescricoes/${fichaId}/sessoes`, { id: sessaoId }).expect(200);
    await post(aluno, `/prescricoes/sessoes/${sessaoId}/concluir`, { registros: [{ exercicioId: supino, repeticoes: 10, cargaKg: 40 }] }).expect(200);
    await post(aluno, `/prescricoes/${fichaId}/arquivamento`, { arquivada: true }).expect(200);

    // Revogar reduz o que o personal recebe: não é conteúdo novo, então segue aberto.
    await del(aluno, `/vinculos-acompanhamento/aluno/${vinculoId}/compartilhamentos/sessoes`).expect(200);
    await post(aluno, `/pecas-divulgacao/${pecaId}/revogacao`).expect(200);
    await post(aluno, `/relatorios-ciclo/vinculos/${vinculoId}/compartilhamento`, { compartilhando: false }).expect(200);
    expect((await prisma.compartilhamentoSessoes.findUniqueOrThrow({ where: { vinculoId } })).revogadoEm).not.toBeNull();
  });

  it('quando o vínculo volta à ativa, as quatro ações voltam a funcionar', async () => {
    const personal = await criarConta(true);
    const vinculo = await vinculoAtendido(personal);
    await porEmConsulta(vinculo.vinculoId, personal);
    await esperarRecusaNeutra(compartilharSessoes(vinculo));

    await prisma.vinculoEmConsulta.delete({ where: { vinculoId: vinculo.vinculoId } });
    for (const acao of acoesBloqueadas) await acao(vinculo).expect(200);
  });

  it('assinatura do personal vencida além da tolerância: mesma recusa neutra; dentro da tolerância nada muda', async () => {
    const [emTolerancia, vencido] = await Promise.all([criarConta(true), criarConta(true)]);
    const tolerado = await vinculoAtendido(emTolerancia);
    const suspenso = await vinculoAtendido(vencido);
    await assinaturaVencidaHa(emTolerancia, DIA);
    await assinaturaVencidaHa(vencido, PRAZO_TOLERANCIA_DIAS * DIA + 60_000);

    for (const acao of acoesBloqueadas) await esperarRecusaNeutra(acao(suspenso));
    await nadaFoiGravado(suspenso);
    for (const acao of acoesBloqueadas) await acao(tolerado).expect(200);
  });

  it('vínculo encerrado segue com a resposta de sempre (404), não com a recusa do Modo de consulta', async () => {
    const personal = await criarConta(true);
    const vinculo = await vinculoAtendido(personal);
    await porEmConsulta(vinculo.vinculoId, personal);
    await prisma.vinculoAcompanhamento.update({ where: { id: vinculo.vinculoId }, data: { encerradoEm: new Date() } });

    for (const acao of acoesBloqueadas) await acao(vinculo).expect(404);
  });

  it('outra conta não descobre pelo 403 que o vínculo alheio está em consulta: segue recebendo 404', async () => {
    const personal = await criarConta(true);
    const vinculo = await vinculoAtendido(personal);
    await porEmConsulta(vinculo.vinculoId, personal);
    const intruso = { ...vinculo, aluno: await criarConta() };

    for (const acao of acoesBloqueadas) await acao(intruso).expect(404);
  });
});
