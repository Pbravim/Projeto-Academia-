import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { CadastroProfissionalService } from '../src/cadastro-profissional/cadastro-profissional.service';
import { PrismaService } from '../src/prisma/prisma.service';

const migracao = '20261127120000_revalidacao_cref';
const migracaoConvites = '20261125120000_convites_acompanhamento';
const prismaDir = join(__dirname, '../prisma');
const migracoesDir = join(prismaDir, 'migrations');
const camposVinculo = { id: true, personalId: true, alunoId: true, iniciadoEm: true, encerradoEm: true } as const;
// Só as colunas que a migração dos convites cria: as posteriores (fila de vaga, retorno de sessões) nascem com
// default no upgrade e não fazem parte do convite legado comparado no fim.
const camposConvite = {
  id: true, personalId: true, email: true, tokenHash: true, criadoEm: true, expiraEm: true, aceitoEm: true, vinculoId: true,
} as const;

describe('Migração da revalidação do CREF', () => {
  it('preserva aprovação e auditoria antigas e coloca a carteira sem validade na fila', async () => {
    const schema = `cref_${randomUUID().replaceAll('-', '')}`;
    const url = new URL(process.env.DATABASE_URL ?? 'postgresql://academia:academia@localhost:5433/academia_db');
    url.searchParams.set('schema', schema);
    const pasta = mkdtempSync(join(tmpdir(), 'academia-cref-'));
    const prisma = new PrismaService({ datasourceUrl: url.href });
    const aplicarMigracoes = () => execFileSync(process.execPath, [
      require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', join(pasta, 'schema.prisma'),
    ], { env: { ...process.env, DATABASE_URL: url.href } });
    const aprovadoEm = new Date('2026-11-24T14:58:00Z');
    const titular = randomUUID();
    const aluno = randomUUID();
    const revisor = randomUUID();
    const cadastro = randomUUID();
    const cip = Buffer.from('cip sintética');
    const ambienteAnterior = process.env.CADASTRO_PROFISSIONAL_REVISORES;

    try {
      cpSync(prismaDir, pasta, {
        recursive: true,
        filter: (origem) => {
          const nome = basename(origem);
          if (dirname(origem) !== migracoesDir || nome === 'migration_lock.toml') return true;
          return nome < migracao && nome !== migracaoConvites;
        },
      });
      aplicarMigracoes();
      const email = 'cref-legado@example.test';
      const emailAluno = 'aluno-legado@example.test';
      // SQL direto: o cliente atual envia colunas que ainda não existem neste ponto das migrações.
      await prisma.$executeRaw`
        INSERT INTO "users" ("id", "email", "password", "updated_at", "email_verified_at") VALUES
          (${titular}, ${email}, ${randomUUID()}, NOW(), ${aprovadoEm}),
          (${aluno}, ${emailAluno}, ${randomUUID()}, NOW(), ${aprovadoEm})`;
      await prisma.$executeRaw`
        INSERT INTO "cadastros_profissionais" ("id", "user_id", "nome", "numero_registro", "conselho_regional")
        VALUES (${cadastro}, ${titular}, 'Pessoa do Cadastro Legado', '1-G/PB', 'CREF10/PB')
      `;
      await prisma.$executeRaw`
        UPDATE "cadastros_profissionais"
        SET "estado" = 'APROVADO', "revisado_em" = ${aprovadoEm}, "revisor_id" = ${revisor}
        WHERE "id" = ${cadastro}
      `;
      await prisma.cipCadastroProfissional.create({ data: { cadastroId: cadastro, tipo: 'image/png', conteudo: cip } });
      const liberacao = await prisma.liberacaoPilotoProfissional.create({
        data: { userId: titular, concedidoPor: revisor, concedidoEm: aprovadoEm },
      });
      cpSync(join(prismaDir, 'migrations', migracaoConvites), join(pasta, 'migrations', migracaoConvites), { recursive: true });
      aplicarMigracoes();
      const vinculo = await prisma.vinculoAcompanhamento.create({
        data: { personalId: titular, alunoId: aluno, iniciadoEm: aprovadoEm },
        select: camposVinculo,
      });
      // INSERT em SQL: o client atual mandaria o default de `retorno_sessoes_ids`, coluna que este banco ainda não tem.
      const convite = {
        id: randomUUID(), personalId: titular, email: emailAluno, tokenHash: randomUUID(), criadoEm: aprovadoEm,
        expiraEm: new Date(aprovadoEm.getTime() + 72 * 3_600_000), aceitoEm: aprovadoEm, vinculoId: vinculo.id,
      };
      await prisma.$executeRaw`
        INSERT INTO "convites_acompanhamento"
          ("id", "personal_id", "email", "token_hash", "criado_em", "expira_em", "aceito_em", "vinculo_id")
        VALUES (${convite.id}, ${convite.personalId}, ${convite.email}, ${convite.tokenHash}, ${convite.criadoEm},
          ${convite.expiraEm}, ${convite.aceitoEm}, ${convite.vinculoId})
      `;
      cpSync(join(prismaDir, 'migrations', migracao), join(pasta, 'migrations', migracao), { recursive: true });
      aplicarMigracoes();
      // Termina o upgrade como no deploy: o client e o serviço atuais leem colunas de migrações posteriores.
      cpSync(migracoesDir, join(pasta, 'migrations'), { recursive: true });
      aplicarMigracoes();

      process.env.CADASTRO_PROFISSIONAL_REVISORES = revisor;
      const servico = new CadastroProfissionalService(prisma);
      const legado = await prisma.cadastroProfissional.findUniqueOrThrow({ where: { id: cadastro } });
      expect(legado).toMatchObject({ estado: 'APROVADO', aprovadoEm, validadeCip: null, revisaoAnualEm: null });
      expect(await prisma.user.findUnique({ where: { id: titular } })).toMatchObject({ email, emailVerifiedAt: aprovadoEm });
      expect(await prisma.cipCadastroProfissional.findUnique({ where: { cadastroId: cadastro } })).toMatchObject({ conteudo: cip });
      expect(await prisma.liberacaoPilotoProfissional.findUnique({ where: { id: liberacao.id } })).toEqual(liberacao);
      expect(await prisma.conviteAcompanhamento.findUnique({
        where: { id: convite.id }, select: { ...camposConvite, vinculo: { select: camposVinculo } },
      })).toEqual({ ...convite, vinculo });
      expect(await prisma.revisaoCadastroProfissional.findMany()).toEqual([
        expect.objectContaining({ rodada: 1, resultado: 'APROVADO', revisadoEm: aprovadoEm, revisorId: revisor, validadeCip: null }),
      ]);
      await expect(servico.exigirAprovacao(titular)).resolves.toBeUndefined();
      await expect(servico.exigirAtendimento(titular)).rejects.toMatchObject({ status: 403 });
      const { pedidos } = await servico.listarRevalidacoes(revisor);
      expect(pedidos).toEqual([expect.objectContaining({ id: cadastro, acessoProfissional: 'CONSULTA', motivoRevalidacao: 'SEM_VALIDADE' })]);
    } finally {
      if (ambienteAnterior === undefined) delete process.env.CADASTRO_PROFISSIONAL_REVISORES;
      else process.env.CADASTRO_PROFISSIONAL_REVISORES = ambienteAnterior;
      await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await prisma.$disconnect();
      rmSync(pasta, { recursive: true, force: true });
    }
  });
});
