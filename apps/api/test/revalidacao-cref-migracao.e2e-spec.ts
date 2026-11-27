import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { CadastroProfissionalService } from '../src/cadastro-profissional/cadastro-profissional.service';
import { PrismaService } from '../src/prisma/prisma.service';

const migracao = '20261127120000_revalidacao_cref';
const prismaDir = join(__dirname, '../prisma');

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
    const revisor = randomUUID();
    const cadastro = randomUUID();
    const ambienteAnterior = process.env.CADASTRO_PROFISSIONAL_REVISORES;

    try {
      cpSync(prismaDir, pasta, { recursive: true, filter: (origem) => basename(origem) !== migracao });
      aplicarMigracoes();
      await prisma.user.create({ data: { id: titular, email: 'cref-legado@example.test', password: randomUUID() } });
      await prisma.$executeRaw`
        INSERT INTO "cadastros_profissionais" ("id", "user_id", "nome", "numero_registro", "conselho_regional")
        VALUES (${cadastro}, ${titular}, 'Pessoa do Cadastro Legado', '1-G/PB', 'CREF10/PB')
      `;
      await prisma.$executeRaw`
        UPDATE "cadastros_profissionais"
        SET "estado" = 'APROVADO', "revisado_em" = ${aprovadoEm}, "revisor_id" = ${revisor}
        WHERE "id" = ${cadastro}
      `;
      cpSync(join(prismaDir, 'migrations', migracao), join(pasta, 'migrations', migracao), { recursive: true });
      aplicarMigracoes();

      process.env.CADASTRO_PROFISSIONAL_REVISORES = revisor;
      const servico = new CadastroProfissionalService(prisma);
      const legado = await prisma.cadastroProfissional.findUniqueOrThrow({ where: { id: cadastro } });
      expect(legado).toMatchObject({ estado: 'APROVADO', aprovadoEm, validadeCip: null, revisaoAnualEm: null });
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
