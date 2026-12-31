import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { EmailVerificationService } from '../src/email-verification/email-verification.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = 'conta-e2e-' + 'x'.repeat(32);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const prefixo = `conta-${randomUUID()}`;
const T = '2026-12-31T10:00:00.000Z';
const marcas = { createdAt: T, updatedAt: T };

interface Conta { id: string; email: string; senha: string; nome: string; accessToken: string; refreshToken: string }

/**
 * Tabelas presas ao vínculo e o que acontece com cada uma quando o PERSONAL exclui a conta e o vínculo é preservado
 * para o aluno. Tabela nova presa ao vínculo cai no teste do fim do arquivo: decida aqui e em `exclusao-conta.service.ts`.
 */
const FICA_COM_O_ALUNO = [
  'avaliacoes', 'compartilhamentos_avaliacoes', 'compartilhamentos_fotos', 'conversas_acompanhamento', 'planos_prescritos',
  'prescricoes', 'propostas_plano_semanal',
];
const SAI_COM_O_PERSONAL = [
  'avaliacoes_treino_ia', 'compartilhamentos_relatorio_ciclo', 'compartilhamentos_sessoes', 'convites_acompanhamento',
  'escolhas_vinculos_ativos', 'geracoes_treino_ia', 'pecas_divulgacao', 'retornos_sessoes', 'vinculos_em_consulta',
];

describe('Exclusão da conta e exportação dos dados (E2E)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const http = () => request(app.getHttpServer());
  const excluir = (conta: Conta, senhaAtual = conta.senha) =>
    http().post('/api/v1/conta/excluir').auth(conta.accessToken, { type: 'bearer' }).send({ senhaAtual });
  const ler = (conta: Conta, rota: string) => http().get(`/api/v1/${rota}`).auth(conta.accessToken, { type: 'bearer' });

  async function criar(nome: string, profissional = false): Promise<Conta> {
    const email = `${prefixo}-${randomUUID().slice(0, 8)}@example.test`;
    const senha = randomUUID();
    const { body } = await http().post('/api/v1/auth/register').send({ email, password: senha, name: nome }).expect(201);
    const { id } = await prisma.user.findUniqueOrThrow({ where: { email } });
    if (profissional) {
      await prisma.cadastroProfissional.create({ data: {
        userId: id, nome: `${nome} CREF`, estado: 'APROVADO', numeroRegistro: '123G', conselhoRegional: 'CREF',
        aprovadoEm: new Date(), revisadoEm: new Date(), revisorId: 'revisor-interno', validadeCip: new Date('2099-12-31'),
        cip: { create: { tipo: 'image/png', conteudo: Buffer.from('conteudo-da-cip') } },
      } });
      await prisma.liberacaoPilotoProfissional.create({ data: { userId: id, concedidoEm: new Date(), concedidoPor: 'operador-interno' } });
    }
    return { id, email, senha, nome, ...(body as { accessToken: string; refreshToken: string }) };
  }

  const vincular = async (personal: Conta, aluno: Conta) => (await prisma.vinculoAcompanhamento.create({
    data: { personalId: personal.id, alunoId: aluno.id, iniciadoEm: new Date(T) },
  })).id;

  /** Tudo o que o sync guarda para uma conta. */
  async function sincronizados(conta: Conta) {
    const id = randomUUID();
    await prisma.exercise.create({ data: {
      ...marcas, id: `ex-${id}`, name: `Exercício de ${conta.nome}`, normalizedName: 'exercicio', groupMuscle: 'Peito', category: 'forca', userId: conta.id,
    } });
    await prisma.treino.create({ data: {
      ...marcas, id: `tr-${id}`, name: `Treino de ${conta.nome}`, userId: conta.id,
      treinoExercicios: { create: { id: `te-${id}`, exercicioId: `ex-${id}`, ordem: 1 } },
    } });
    await prisma.sessaoTreino.create({ data: {
      ...marcas, id: `se-${id}`, treinoId: `tr-${id}`, treinoNomeSnapshot: 'Treino A', dataHoraInicio: T, status: 'finalizada', userId: conta.id,
      sessaoExercicios: { create: {
        ...marcas, id: `sx-${id}`, exercicioId: `ex-${id}`, ordem: 1, nomeSnapshot: 'Supino', grupoMuscularSnapshot: 'Peito', categoriaSnapshot: 'forca',
        seriesRegistradas: { create: {
          ...marcas, id: `sr-${id}`, tipoSerie: 'valida', ordem: 1, cargaKg: 61.5, repeticoes: 8,
          segmentos: { create: { ...marcas, id: `sg-${id}`, ordem: 2, cargaKg: 40, repeticoes: 5 } },
        } },
      } },
    } });
    await prisma.registroPeso.create({ data: { ...marcas, id: `pe-${id}`, pesoKg: 80.25, dataRegistro: T, userId: conta.id } });
    await prisma.medidaCorporal.create({ data: { ...marcas, id: `me-${id}`, dataRegistro: T, valores: { 'circ.cintura': 84 }, userId: conta.id } });
    await prisma.plano.create({ data: { ...marcas, id: 'plano-padrao', nome: `Plano de ${conta.nome}`, userId: conta.id } });
    await prisma.planoBloco.create({ data: { id: 'bloco-1', planoId: 'plano-padrao', userId: conta.id, ordem: 1, nome: 'Base', semana: { seg: `tr-${id}` }, updatedAt: T } });
    await prisma.exerciseAlternative.create({ data: { userId: conta.id, exercicioId: `ex-${id}`, alternativaId: 'outro' } });
    await prisma.userSetting.create({ data: { userId: conta.id, key: 'perfil.sexo', value: 'f' } });
    return id;
  }

  /** O que o personal manda ao aluno: ficha com mídia e sessão feita, plano, proposta, avaliação com foto e um rascunho. */
  async function publicar(personal: Conta, vinculoId: string) {
    const midia = await prisma.midiaExercicioPrescrito.create({ data: {
      personalId: personal.id, exercicioId: 'supino', hash: randomUUID(), tipo: 'image/png', conteudo: Buffer.from('imagem-do-exercicio'),
    } });
    const [fichaId, planoId, avaliacaoId, rascunhoId, sessaoId] = Array.from({ length: 5 }, () => randomUUID());
    await prisma.prescricao.create({ data: {
      id: fichaId, vinculoId, nomeAutor: `${personal.nome} CREF`,
      versoes: { create: { numero: 1, nome: 'Ficha A', exercicios: { create: {
        exercicioId: 'supino', ordem: 1, nome: 'Supino', tipo: 'peso_reps', midiaId: midia.id,
      } } } },
    } });
    await prisma.sessaoPrescrita.create({ data: {
      id: sessaoId, prescricaoId: fichaId, versao: 1, concluidaEm: new Date(T), registros: { create: { exercicioId: 'supino', ordem: 1, repeticoes: 9, cargaKg: 33 } },
    } });
    await prisma.planoPrescrito.create({ data: { id: planoId, versao: 1, vinculoId, nomePersonal: `${personal.nome} CREF`, nome: 'Plano do ciclo', blocos: [] } });
    await prisma.propostaPlanoSemanal.create({ data: { id: randomUUID(), vinculoId, nomePersonal: `${personal.nome} CREF`, dias: [{ dia: 'seg', prescricaoId: fichaId }] } });
    const conteudo = Buffer.from('foto-da-avaliacao');
    const { createHash } = await import('node:crypto');
    const { fotos: [foto] } = await prisma.avaliacao.create({
      data: {
        id: avaliacaoId, vinculoId, data: new Date('2026-12-01'), objetivos: 'Objetivo publicado', pesoKg: 79, publicadaEm: new Date(T),
        fotos: { create: { tipo: 'image/jpeg', tamanho: conteudo.length, hash: createHash('sha256').update(conteudo).digest('hex'), partes: { create: { ordem: 0, conteudo } } } },
      },
      include: { fotos: true },
    });
    await prisma.avaliacao.create({ data: { id: rascunhoId, vinculoId, data: new Date('2026-12-02'), observacoes: 'Anotação de rascunho' } });
    return { midiaId: midia.id, fichaId, planoId, avaliacaoId, rascunhoId, fotoId: foto.id };
  }

  async function conversar(vinculoId: string, aluno: Conta, personal: Conta) {
    await prisma.conversaAcompanhamento.create({ data: {
      vinculoId, vinculoAtualId: vinculoId, alunoId: aluno.id, nomePersonal: `${personal.nome} CREF`, iniciadoEm: new Date(T),
      mensagens: { create: [
        { autor: 'personal', tentativaId: randomUUID(), texto: `Mensagem de ${personal.nome}` },
        { autor: 'aluno', tentativaId: randomUUID(), texto: `Mensagem de ${aluno.nome}`, anexo: { create: { tipo: 'application/pdf', tamanho: 3, hash: 'a'.repeat(64), partes: { create: { ordem: 0, conteudo: Buffer.from('pdf') } } } } },
      ] },
    } });
  }

  /** Linhas que ainda apontam para a conta, em qualquer tabela com chave estrangeira para `users`. */
  async function restos(contaId: string) {
    const chaves = await prisma.$queryRaw<{ tabela: string; coluna: string }[]>`
      SELECT r.relname AS tabela, a.attname AS coluna FROM pg_constraint c
      JOIN pg_class r ON r.oid = c.conrelid JOIN pg_attribute a ON a.attrelid = r.oid AND a.attnum = c.conkey[1]
      WHERE c.contype = 'f' AND c.confrelid = 'users'::regclass`;
    expect(chaves.length).toBeGreaterThan(30);
    const achados: string[] = [];
    for (const { tabela, coluna } of chaves) {
      const [{ total }] = await prisma.$queryRawUnsafe<{ total: number }[]>(`SELECT count(*)::int AS total FROM "${tabela}" WHERE "${coluna}" = $1`, contaId);
      if (total) achados.push(`${tabela}.${coluna}`);
    }
    return achados;
  }

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideGuard(ThrottlerGuard).useValue({ canActivate: () => true })
      .compile();
    app = modulo.createNestApplication();
    app.useGlobalPipes(buildValidationPipe());
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = app.get(PrismaService);
  });
  afterAll(async () => {
    const contas = await prisma.user.findMany({ where: { email: { startsWith: prefixo } }, select: { id: true } });
    const ids = contas.map(({ id }) => id);
    // As contas anônimas que guardam o que os alunos deste teste receberam.
    await prisma.user.deleteMany({ where: { vinculosComoPersonal: { some: { alunoId: { in: ids } } } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await app?.close();
  });

  it('senha errada, corpo a mais ou falta de token não apagam nada', async () => {
    const conta = await criar('Ana');
    await sincronizados(conta);
    await excluir(conta, randomUUID()).expect(400).expect(({ body }) => {
      expect(body).toMatchObject({ code: 'SENHA_ATUAL_INCORRETA' });
    });
    await http().post('/api/v1/conta/excluir').send({ senhaAtual: conta.senha }).expect(401);
    await http().post('/api/v1/conta/excluir').auth(conta.accessToken, { type: 'bearer' }).send({}).expect(400);
    await http().post('/api/v1/conta/excluir').auth(conta.accessToken, { type: 'bearer' }).send({ senhaAtual: conta.senha, id: 'outra' }).expect(400);
    expect(await prisma.sessaoTreino.count({ where: { userId: conta.id } })).toBe(1);
    await ler(conta, 'auth/me').expect(200);
  });

  it('apaga tudo da conta e nada das outras; os tokens antigos deixam de valer e o e-mail fica livre', async () => {
    const [conta, outra] = [await criar('Bia'), await criar('Caio')];
    const id = await sincronizados(conta);
    await sincronizados(outra);
    await prisma.pushDispositivo.create({ data: { instalacaoId: randomUUID(), contaId: conta.id, token: randomUUID(), expiraEm: new Date(Date.now() + 60_000) } });
    await prisma.redefinicaoSenha.create({ data: { userId: conta.id, email: conta.email, codigoHash: randomUUID(), criadoEm: new Date(), expiraEm: new Date() } });
    await prisma.codigoTreino.create({ data: { codigo: randomUUID(), donoId: conta.id, conteudo: {}, expiraEm: new Date() } });
    const antes = await restos(outra.id);

    await excluir(conta).expect(204, {});

    expect(await prisma.user.findUnique({ where: { id: conta.id } })).toBeNull();
    expect(await restos(conta.id)).toEqual([]);
    expect(await prisma.serieRegistrada.count({ where: { id: `sr-${id}` } })).toBe(0);
    expect(await prisma.serieSegmento.count({ where: { id: `sg-${id}` } })).toBe(0);
    expect(await prisma.treinoExercicio.count({ where: { id: `te-${id}` } })).toBe(0);
    expect(await restos(outra.id)).toEqual(antes);
    await ler(outra, 'auth/me').expect(200);

    await ler(conta, 'auth/me').expect(401);
    await ler(conta, 'conta/exportacao').expect(401);
    await excluir(conta).expect(401);
    await http().post('/api/v1/auth/refresh').send({ refreshToken: conta.refreshToken }).expect(401);
    await http().post('/api/v1/auth/login').send({ email: conta.email, password: conta.senha }).expect(401);
    await http().post('/api/v1/auth/register').send({ email: conta.email, password: randomUUID() }).expect(201);
  });

  it('duas exclusões ao mesmo tempo: uma conclui e a outra é recusada', async () => {
    const conta = await criar('Dora');
    const respostas = await Promise.all([excluir(conta), excluir(conta)]);
    expect(respostas.map(({ status }) => status).sort()).toEqual([204, 401]);
  });

  /** Pesos no formato do sync. */
  const pesosDoSync = (ids: string[]) => ({
    since: null,
    changes: {
      exercises: [], treinos: [], treinoExercicios: [], sessaoTreinos: [], sessaoExercicios: [], seriesRegistradas: [], userSettings: [],
      registrosPeso: ids.map((id) => ({
        id, pesoKg: 80, dataRegistro: T, observacao: null, createdAt: T, updatedAt: new Date().toISOString(), deletedAt: null,
      })),
    },
  });
  const sincronizar = (conta: Conta, ids: string[]) =>
    http().post('/api/v1/sync').auth(conta.accessToken, { type: 'bearer' }).send(pesosDoSync(ids));
  const uuids = (quantos: number) => Array.from({ length: quantos }, () => randomUUID());

  it('exclusão no meio de um sync grande: a conta sai sempre, e o sync conclui ou recebe 401', async () => {
    const respostas: string[] = [];
    for (let rodada = 0; rodada < 25; rodada++) {
      const conta = await criar('Duda');
      const ids = uuids(150);
      await sincronizar(conta, ids).expect(201);
      const exclusao = excluir(conta).then(({ status }) => status);
      await new Promise((resolve) => { setTimeout(resolve, rodada * 6); });
      const sync = await sincronizar(conta, [...ids, ...uuids(50)]);
      respostas.push(`${await exclusao}/${sync.status}`);
      expect(await prisma.registroPeso.count({ where: { userId: conta.id } })).toBe(0);
    }
    expect(respostas.filter((resposta) => !['204/201', '204/401'].includes(resposta))).toEqual([]);
  }, 120_000);

  it('sync que passou pelo guard e esperou a exclusão terminar: 401, e nada é gravado', async () => {
    const conta = await criar('Dani');
    let sync!: Promise<number>;
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${conta.id} FOR UPDATE`;
      sync = sincronizar(conta, uuids(3)).then(({ status }) => status);
      await new Promise((resolve) => { setTimeout(resolve, 500); });
      await tx.user.delete({ where: { id: conta.id } });
    }, { timeout: 20_000 });
    expect(await sync).toBe(401);
    expect(await restos(conta.id)).toEqual([]);
  });

  it('pedido de código de e-mail não espera um sync em curso', async () => {
    const conta = await criar('Duca');
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${conta.id} FOR KEY SHARE`;
      const prazo = new Promise<string>((resolve) => { setTimeout(() => resolve('esperou a trava'), 3000); });
      const situacao = app.get(EmailVerificationService, { strict: false }).getStatus(conta.id).then(({ state }) => state);
      expect(await Promise.race([situacao, prazo])).not.toBe('esperou a trava');
    }, { timeout: 20_000 });
  });

  /** Só um superusuário muda o `deadlock_timeout`. */
  async function podeEscolherAVitima() {
    try {
      await prisma.$transaction((tx) => tx.$executeRaw`SET LOCAL deadlock_timeout = '30s'`);
      return true;
    } catch (erro) {
      if ((erro as { meta?: { code?: string } }).meta?.code === '42501') return false;
      throw erro;
    }
  }

  it('impasse de verdade no banco, com a exclusão como vítima: ela recomeça e conclui', async () => {
    if (!await podeEscolherAVitima()) {
      process.stderr.write('PULADO: o usuário do banco não pode mudar o deadlock_timeout, e sem isso não dá para forçar o impasse.\n');
      return;
    }
    const conta = await criar('Davi');
    const id = randomUUID();
    await sincronizar(conta, [id]).expect(201);
    let exclusao!: Promise<number>;
    // Uma gravação que não trava a conta antes, na ordem que o sync usava. O prazo maior faz o banco escolher a exclusão.
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL deadlock_timeout = '30s'`;
      await tx.registroPeso.update({ where: { id }, data: { pesoKg: 81 } });
      exclusao = excluir(conta).then(({ status }) => status);
      await new Promise((resolve) => { setTimeout(resolve, 700); });
      await tx.registroPeso.create({ data: { ...marcas, id: randomUUID(), pesoKg: 82, dataRegistro: T, userId: conta.id } });
    }, { timeout: 20_000 });
    expect(await exclusao).toBe(204);
    expect(await restos(conta.id)).toEqual([]);
  });

  it('os dois últimos alunos de um personal excluído saem juntos: a linha anônima e as mídias somem', async () => {
    let sobras = 0;
    for (let rodada = 0; rodada < 15; rodada++) {
      const [personal, ...alunos] = [await criar('Eva', true), await criar('Enzo'), await criar('Elis')];
      const vinculos = [await vincular(personal, alunos[0]), await vincular(personal, alunos[1])];
      const publicados = [await publicar(personal, vinculos[0]), await publicar(personal, vinculos[1])];
      await excluir(personal).expect(204);
      const { personalId } = await prisma.vinculoAcompanhamento.findUniqueOrThrow({ where: { id: vinculos[0] } });
      const respostas = await Promise.all(alunos.map((aluno) => excluir(aluno)));
      expect(respostas.map(({ status }) => status)).toEqual([204, 204]);
      sobras += await prisma.user.count({ where: { id: personalId } });
      sobras += await prisma.midiaExercicioPrescrito.count({ where: { id: { in: publicados.map(({ midiaId }) => midiaId) } } });
      await prisma.user.deleteMany({ where: { id: personalId } });
    }
    expect(sobras).toBe(0);
  }, 120_000);

  it('um dos alunos de um personal excluído sai: a mídia que só ele usava some, a do outro fica', async () => {
    const [personal, aluno, outro] = [await criar('Gael', true), await criar('Gina'), await criar('Guto')];
    const doAluno = await publicar(personal, await vincular(personal, aluno));
    const doOutro = await publicar(personal, await vincular(personal, outro));
    await excluir(personal).expect(204);
    await excluir(aluno).expect(204);
    const midias = await prisma.midiaExercicioPrescrito.findMany({ where: { id: { in: [doAluno.midiaId, doOutro.midiaId] } }, select: { id: true } });
    expect(midias).toEqual([{ id: doOutro.midiaId }]);
    await ler(outro, `prescricoes/${doOutro.fichaId}/versoes/1/exercicios/supino/midia`).expect(200);
  });

  it('exportação: convite ainda não aceito aparece para o e-mail confirmado, e só para ele', async () => {
    const [personal, aluno] = [await criar('Gabi', true), await criar('Igor')];
    await prisma.conviteAcompanhamento.create({ data: {
      personalId: personal.id, email: aluno.email.toUpperCase(), tokenHash: randomUUID(), criadoEm: new Date(T), expiraEm: new Date(T),
    } });
    const recebidos = async () => (await ler(aluno, 'conta/exportacao').expect(200)).body.secoes.convites.recebidos as unknown[];
    expect(await recebidos()).toEqual([]);
    await prisma.user.update({ where: { id: aluno.id }, data: { emailVerifiedAt: new Date() } });
    expect(await recebidos()).toMatchObject([{ personal: 'Gabi CREF', criadoEm: T, aceitoEm: null }]);
  });

  it('personal exclui: o aluno mantém o que recebeu, com o vínculo encerrado e sem nada além do nome do documento', async () => {
    const [personal, aluno, semNada, outroPersonal] = [await criar('Edu', true), await criar('Fabi'), await criar('Gil'), await criar('Hugo', true)];
    const [vinculo, vinculoVazio, vinculoOutro] = [await vincular(personal, aluno), await vincular(personal, semNada), await vincular(outroPersonal, aluno)];
    const publicado = await publicar(personal, vinculo);
    const doOutro = await publicar(outroPersonal, vinculoOutro);
    await conversar(vinculo, aluno, personal);
    await conversar(vinculoVazio, semNada, personal);
    await sincronizados(personal);
    // Mídia que nenhum aluno recebeu, convite pendente, peça, IA e os consentimentos que só serviam ao personal.
    const semUso = await prisma.midiaExercicioPrescrito.create({ data: { personalId: personal.id, exercicioId: 'remada', hash: 'x', tipo: 'image/png', conteudo: Buffer.from('x') } });
    await prisma.conviteAcompanhamento.create({ data: { personalId: personal.id, email: aluno.email, tokenHash: randomUUID(), criadoEm: new Date(), expiraEm: new Date(), aceitoEm: new Date(), vinculoId: vinculo } });
    await prisma.vinculoEmConsulta.create({ data: { vinculoId: vinculo, personalId: personal.id } });
    await prisma.escolhaVinculoAtivo.create({ data: { vinculoId: vinculo, personalId: personal.id } });
    await prisma.pecaDivulgacao.create({ data: { id: randomUUID(), vinculoId: vinculo, personalId: personal.id, alunoId: aluno.id, snapshot: {} } });
    await prisma.geracaoTreinoIa.create({ data: { id: randomUUID(), personalId: personal.id, vinculoId: vinculo, tipo: 'ficha', impressao: 'x', proposta: {} } });
    await prisma.avaliacaoTreinoIa.create({ data: { id: randomUUID(), personalId: personal.id, vinculoId: vinculo, impressao: 'x', relatorio: {}, propostas: [], fichas: {} } });
    await prisma.compartilhamentoRelatorioCiclo.create({ data: { vinculoId: vinculo } });
    await prisma.compartilhamentoSessoes.create({ data: { vinculoId: vinculo, inicio: new Date(), fim: new Date(), fuso: 'UTC', inicioUtc: new Date(T), fimUtc: new Date() } });
    await prisma.retornoSessoes.create({ data: { vinculoId: vinculo, concedidoEm: new Date() } });
    // A avaliação do outro personal concedida a quem saiu deixa de valer; a dele concedida ao outro continua.
    const concessao = { alunoId: aluno.id, revisao: 1, concedidoEm: new Date() };
    await prisma.compartilhamentoAvaliacao.create({ data: { ...concessao, id: `${prefixo}-saiu`, vinculoId: vinculo, vinculoOrigemId: vinculoOutro, avaliacaoId: doOutro.avaliacaoId } });
    await prisma.compartilhamentoAvaliacao.create({ data: { ...concessao, id: `${prefixo}-fica`, vinculoId: vinculoOutro, vinculoOrigemId: vinculo, avaliacaoId: publicado.avaliacaoId } });

    await excluir(personal).expect(204);
    expect(await restos(personal.id)).toEqual([]);

    // Pela API, como o aluno vê.
    await ler(aluno, 'vinculos-acompanhamento/aluno').expect(200).expect(({ body }) => {
      expect(body).toContainEqual(expect.objectContaining({ id: vinculo, estado: 'encerrado', nome: 'Edu CREF', encerradoPor: 'personal' }));
      expect(body).toContainEqual(expect.objectContaining({ id: vinculoOutro, estado: 'ativo', nome: 'Hugo CREF' }));
    });
    await ler(aluno, `prescricoes/${publicado.fichaId}`).expect(200).expect(({ text }) => expect(text).toContain('Edu CREF'));
    await ler(aluno, `prescricoes/${publicado.fichaId}/versoes/1/exercicios/supino/midia`).expect(200);
    await ler(aluno, `avaliacoes/vinculos/${vinculo}/consulta/aluno`).expect(200).expect(({ text }) => {
      expect(text).toContain('Objetivo publicado');
      expect(text).not.toContain('Anotação de rascunho');
    });
    await ler(aluno, `avaliacoes/vinculos/${vinculo}/consulta/aluno/${publicado.avaliacaoId}/fotos/${publicado.fotoId}`).expect(200);
    await ler(aluno, `chat-acompanhamento/aluno/${vinculo}`).expect(200).expect(({ body }) => {
      expect(body).toMatchObject({ estado: 'encerrado', podeEnviar: false });
      expect(body.mensagens).toHaveLength(2);
    });

    // A linha que segura o vínculo não identifica ninguém e não serve para entrar.
    const { personal: anonimo, ...guardado } = await prisma.vinculoAcompanhamento.findUniqueOrThrow({ where: { id: vinculo }, include: { personal: true } });
    expect(anonimo).toMatchObject({ name: null, papel: 'usuario', emailVerifiedAt: null });
    expect(anonimo.email).toMatch(/^conta-excluida-[0-9a-f-]{36}@conta-excluida\.invalid$/);
    expect(anonimo.email).not.toContain(anonimo.id);
    expect(JSON.stringify([anonimo, guardado])).not.toContain(personal.id);
    await http().post('/api/v1/auth/login').send({ email: anonimo.email, password: personal.senha }).expect(401);
    await http().post('/api/v1/auth/login').send({ email: anonimo.email, password: anonimo.password }).expect(401);
    expect(await prisma.midiaExercicioPrescrito.count({ where: { id: { in: [publicado.midiaId, semUso.id] } } })).toBe(1);
    expect(await prisma.avaliacao.count({ where: { id: publicado.rascunhoId } })).toBe(0);
    for (const tabela of SAI_COM_O_PERSONAL) {
      const [{ total }] = await prisma.$queryRawUnsafe<{ total: number }[]>(`SELECT count(*)::int AS total FROM "${tabela}" WHERE vinculo_id = $1`, vinculo);
      expect({ tabela, total }).toEqual({ tabela, total: 0 });
    }
    const concessoes = await prisma.compartilhamentoAvaliacao.findMany({ where: { alunoId: aluno.id }, select: { id: true } });
    expect(concessoes).toEqual([{ id: `${prefixo}-fica` }]);

    // Quem não recebeu nada publicado fica sem o vínculo, mas com a conversa.
    expect(await prisma.vinculoAcompanhamento.count({ where: { id: vinculoVazio } })).toBe(0);
    await ler(semNada, 'chat-acompanhamento/historicos').expect(200).expect(({ body }) => {
      expect(body).toMatchObject([{ vinculoId: vinculoVazio, nomePersonal: 'Edu CREF' }]);
    });
    await ler(semNada, `chat-acompanhamento/aluno/${vinculoVazio}`).expect(200).expect(({ body }) => expect(body.mensagens).toHaveLength(2));

    // O aluno também sai: nem a linha anônima fica.
    await excluir(aluno).expect(204);
    expect(await prisma.user.findUnique({ where: { id: anonimo.id } })).toBeNull();
    expect(await prisma.prescricao.count({ where: { id: publicado.fichaId } })).toBe(0);
  });

  it('vínculo que o aluno já tinha encerrado continua assim, com os nomes e a data de antes', async () => {
    const [personal, aluno] = [await criar('Iara', true), await criar('João')];
    const vinculo = await vincular(personal, aluno);
    await publicar(personal, vinculo);
    const encerradoEm = new Date('2026-12-20T00:00:00.000Z');
    await prisma.vinculoAcompanhamento.update({ where: { id: vinculo }, data: { encerradoEm, encerradoPorId: aluno.id, nomePersonalAoEncerrar: 'Nome antigo', nomeAlunoAoEncerrar: 'João' } });
    await excluir(personal).expect(204);
    await ler(aluno, 'vinculos-acompanhamento/aluno').expect(200).expect(({ body }) => {
      expect(body).toMatchObject([{ id: vinculo, nome: 'Nome antigo', encerradoPor: 'aluno', encerradoEm: encerradoEm.toISOString() }]);
    });
  });

  it('aluno exclui: o personal perde o acesso a tudo dele, e a vaga vai para quem esperava', async () => {
    const [personal, aluno, outroAluno, espera] = [await criar('Karla', true), await criar('Léo'), await criar('Mia'), await criar('Nina')];
    await prisma.user.updateMany({ where: { id: { in: [aluno.id, espera.id] } }, data: { emailVerifiedAt: new Date() } });
    await prisma.cadastroProfissional.update({ where: { userId: personal.id }, data: { limiteAlunosAtivos: 2 } });
    const [vinculo, vinculoOutro] = [await vincular(personal, aluno), await vincular(personal, outroAluno)];
    const publicado = await publicar(personal, vinculo);
    const doOutro = await publicar(personal, vinculoOutro);
    await conversar(vinculo, aluno, personal);
    const convite = { personalId: personal.id, criadoEm: new Date(), expiraEm: new Date(Date.now() + 86_400_000) };
    await prisma.conviteAcompanhamento.create({ data: { ...convite, email: aluno.email, tokenHash: randomUUID() } });
    await prisma.conviteAcompanhamento.create({ data: { ...convite, email: espera.email, tokenHash: randomUUID(), aceiteAguardandoVagaEm: new Date(), alunoAguardandoVagaId: espera.id } });

    await excluir(aluno).expect(204);

    expect(await restos(aluno.id)).toEqual([]);
    expect(await prisma.prescricao.count({ where: { id: publicado.fichaId } })).toBe(0);
    expect(await prisma.fotoAvaliacao.count({ where: { id: publicado.fotoId } })).toBe(0);
    expect(await prisma.conversaAcompanhamento.count({ where: { vinculoId: vinculo } })).toBe(0);
    expect(await prisma.conviteAcompanhamento.count({ where: { email: aluno.email } })).toBe(0);
    await ler(personal, `chat-acompanhamento/personal/${vinculo}`).expect(404);
    expect(await prisma.prescricao.count({ where: { id: doOutro.fichaId } })).toBe(1);
    expect(await prisma.midiaExercicioPrescrito.count({ where: { personalId: personal.id } })).toBe(2);
    expect(await prisma.vinculoAcompanhamento.count({ where: { personalId: personal.id, alunoId: espera.id, encerradoEm: null } })).toBe(1);
  });

  it('exporta os dados da conta por seção, sem segredos e sem dados de outras contas', async () => {
    const [personal, aluno, estranho] = [await criar('Olga', true), await criar('Pedro'), await criar('Quim')];
    const vinculo = await vincular(personal, aluno);
    const publicado = await publicar(personal, vinculo);
    await conversar(vinculo, aluno, personal);
    await sincronizados(aluno);
    await sincronizados(estranho);
    const push = randomUUID();
    await prisma.pushDispositivo.create({ data: { instalacaoId: randomUUID(), contaId: aluno.id, token: push, expiraEm: new Date(Date.now() + 60_000) } });
    const codigoHash = randomUUID();
    await prisma.redefinicaoSenha.create({ data: { userId: aluno.id, email: aluno.email, codigoHash, criadoEm: new Date(), expiraEm: new Date() } });
    const tokenHash = randomUUID();
    await prisma.conviteAcompanhamento.create({ data: { personalId: personal.id, email: estranho.email, tokenHash, criadoEm: new Date(), expiraEm: new Date() } });

    await http().get('/api/v1/conta/exportacao').expect(401);
    const doAluno = await ler(aluno, 'conta/exportacao').expect(200).expect('Cache-Control', 'no-store');
    const { secoes, ...cabecalho } = doAluno.body;
    expect(cabecalho).toEqual({ formato: 'academia-dados-da-conta', versao: 1, geradoEm: expect.any(String) });
    expect(secoes.perfil).toMatchObject({ nome: 'Pedro', email: aluno.email });
    expect(secoes.treino).toMatchObject({
      treinos: [{ name: 'Treino de Pedro', exercicios: [{ nome: 'Exercício de Pedro' }] }],
      sessoes: [{ treinoNomeSnapshot: 'Treino A', exercicios: [{ nomeSnapshot: 'Supino', series: [{ cargaKg: 61.5, segmentos: [{ cargaKg: 40 }] }] }] }],
      peso: [{ pesoKg: 80.25 }], medidas: [{ valores: { 'circ.cintura': 84 } }], planos: [{ nome: 'Plano de Pedro', blocos: [{ nome: 'Base' }] }],
      ajustes: [{ chave: 'perfil.sexo', valor: 'f' }],
    });
    expect(secoes.vinculos).toMatchObject([{ id: vinculo, papel: 'aluno', outraPessoa: 'Olga CREF' }]);
    expect(secoes.recebidoDoPersonal.fichas).toMatchObject([{ id: publicado.fichaId, versoes: [{ sessoes: [{ registros: [{ cargaKg: 33 }] }] }] }]);
    const [avaliacao] = secoes.recebidoDoPersonal.avaliacoes;
    expect(secoes.recebidoDoPersonal.avaliacoes).toHaveLength(1);
    expect(avaliacao).toMatchObject({ objetivos: 'Objetivo publicado', fotos: [{ id: publicado.fotoId, tipo: 'image/jpeg', tamanho: 17 }] });
    const mensagens = secoes.conversas[0].mensagens as { enviadaPorVoce: boolean; texto: string; anexo: { download: string } | null }[];
    expect(mensagens.map(({ enviadaPorVoce, texto }) => [enviadaPorVoce, texto]).sort()).toEqual([[false, 'Mensagem de Olga'], [true, 'Mensagem de Pedro']]);
    // As rotas de download listadas funcionam com o mesmo token.
    const midia = secoes.recebidoDoPersonal.fichas[0].versoes[0].exercicios[0].midia.download as string;
    for (const rota of [avaliacao.fotos[0].download as string, midia]) {
      await http().get(rota).auth(aluno.accessToken, { type: 'bearer' }).expect(200);
    }
    expect(mensagens.find(({ anexo }) => anexo)?.anexo?.download).toMatch(/^\/api\/v1\/chat-acompanhamento\/aluno\//);

    const hashes = await prisma.user.findMany({ where: { id: { in: [aluno.id, personal.id, estranho.id] } }, select: { password: true } });
    const refresh = await prisma.refreshToken.findMany({ where: { userId: aluno.id }, select: { token: true } });
    const doPersonal = await ler(personal, 'conta/exportacao').expect(200);
    const proibidos = [
      ...hashes.map(({ password }) => password), ...refresh.map(({ token }) => token), aluno.refreshToken, push, codigoHash, tokenHash,
      estranho.email, 'Quim', 'Anotação de rascunho', 'revisor-interno', 'operador-interno', 'foto-da-avaliacao', Buffer.from('foto-da-avaliacao').toString('base64'),
    ];
    for (const texto of [doAluno.text, doPersonal.text]) {
      for (const proibido of proibidos) expect(texto).not.toContain(proibido);
    }
    expect(doAluno.text).not.toContain(personal.email);
    expect(doPersonal.text).not.toContain(aluno.email);

    // O personal leva o que escreveu; os dados de saúde do aluno, só como referência.
    const profissional = doPersonal.body.secoes;
    expect(profissional.cadastroProfissional).toMatchObject({ nome: 'Olga CREF', numeroRegistro: '123G', cip: { tipo: 'image/png', tamanho: 15 } });
    await http().get(profissional.cadastroProfissional.cip.download as string).auth(personal.accessToken, { type: 'bearer' }).expect(200);
    expect(profissional.enviadoAosAlunos.fichas).toMatchObject([{ id: publicado.fichaId, aluno: 'Pedro' }]);
    expect(profissional.enviadoAosAlunos.avaliacoes).toHaveLength(2);
    expect(doPersonal.text).not.toContain('Objetivo publicado');
    expect(doPersonal.text).not.toContain('Exercício de Pedro');
  });

  it('a cascata do banco cobre todas as tabelas da conta e do vínculo', async () => {
    const chaves = await prisma.$queryRaw<{ alvo: string; tabela: string; acao: string }[]>`
      SELECT c.confrelid::regclass::text AS alvo, r.relname AS tabela, c.confdeltype::text AS acao
      FROM pg_constraint c JOIN pg_class r ON r.oid = c.conrelid
      WHERE c.contype = 'f' AND c.confrelid IN ('users'::regclass, 'vinculos_acompanhamento'::regclass)`;
    // Sem cascata, a exclusão da conta falharia (ou deixaria dados para trás). A conversa é o único SET NULL: fica com o aluno.
    expect(chaves.filter(({ alvo, acao }) => alvo === 'users' && acao !== 'c')).toEqual([]);
    const doVinculo = [...new Set(chaves.filter(({ alvo }) => alvo === 'vinculos_acompanhamento').map(({ tabela }) => tabela))].sort();
    expect(doVinculo).toEqual([...FICA_COM_O_ALUNO, ...SAI_COM_O_PERSONAL].sort());

    const semIndice = await prisma.$queryRaw<{ chave: string }[]>`
      SELECT r.relname || '.' || a.attname AS chave FROM pg_constraint c
      JOIN pg_class r ON r.oid = c.conrelid JOIN pg_attribute a ON a.attrelid = r.oid AND a.attnum = c.conkey[1]
      WHERE c.contype = 'f' AND r.relnamespace = current_schema()::regnamespace AND NOT EXISTS (
        SELECT 1 FROM pg_index i WHERE i.indrelid = c.conrelid AND i.indkey[0] = ANY (c.conkey) AND i.indpred IS NULL)`;
    expect(semIndice).toEqual([]);
  });
});
