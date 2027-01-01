import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { AvaliacoesService } from '../src/avaliacoes/avaliacoes.service';
import { PrismaService } from '../src/prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../src/vinculos-acompanhamento/vinculo-acompanhamento.policy';

/**
 * #122: as fotos de avaliação passam do BYTEA único para partes de 1 MiB. Cobre a migração das
 * fotos existentes (IDs e bytes preservados, schema sem diferença) e o ciclo gravar/ler/deduplicar
 * do serviço sobre o banco real.
 */
const migracao = '20261211150000_fotos_avaliacao_em_partes';
const prismaDir = join(__dirname, '../prisma');
const migracoesDir = join(prismaDir, 'migrations');
const MIB = 1_048_576;

/** PNG estruturalmente válido para o reconhecimento de assinatura, com `bytes` de IDAT. */
function png(bytes: number): Buffer {
  const pedaco = (tipo: string, dados: Buffer) => {
    const cabecalho = Buffer.alloc(8);
    cabecalho.writeUInt32BE(dados.length, 0);
    cabecalho.write(tipo, 4, 'ascii');
    return Buffer.concat([cabecalho, dados, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pedaco('IHDR', ihdr), pedaco('IDAT', randomBytes(bytes)), pedaco('IEND', Buffer.alloc(0)),
  ]);
}

describe('Fotos de avaliação em partes (#122)', () => {
  const schema = `fotos_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(process.env.DATABASE_URL ?? 'postgresql://academia:academia@localhost:5433/academia_db');
  url.searchParams.set('schema', schema);
  const pasta = mkdtempSync(join(tmpdir(), 'academia-fotos-'));
  const prisma = new PrismaService({ datasourceUrl: url.href });
  const prismaCli = (...args: string[]) => execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), ...args], {
    env: { ...process.env, DATABASE_URL: url.href },
  });
  const aplicarMigracoes = () => prismaCli('migrate', 'deploy', '--schema', join(pasta, 'schema.prisma'));
  const politica = { exigirAcompanhamentoDoPersonal: jest.fn().mockResolvedValue({}) } as unknown as VinculoAcompanhamentoPolicy;
  const servico = new AvaliacoesService(prisma, politica);
  let vinculoId = '';

  // SQL direto, só com as colunas da criação da tabela: o cliente atual envia colunas de migrações posteriores.
  const novaAvaliacao = async (publicada: boolean) => {
    const id = randomUUID();
    await prisma.$executeRaw`
      INSERT INTO "avaliacoes" ("id", "vinculo_id", "data", "publicada_em")
      VALUES (${id}, ${vinculoId}, ${new Date('2026-12-01')}, ${publicada ? new Date() : null})`;
    return id;
  };
  const partes = (fotoId: string) => prisma.parteFotoAvaliacao.findMany({
    where: { fotoId }, select: { ordem: true, conteudo: true }, orderBy: { ordem: 'asc' },
  });

  beforeAll(async () => {
    cpSync(prismaDir, pasta, {
      recursive: true,
      filter: (origem) => dirname(origem) !== migracoesDir || basename(origem) === 'migration_lock.toml' || basename(origem) < migracao,
    });
    aplicarMigracoes();
    const [personal, aluno] = [randomUUID(), randomUUID()];
    // SQL direto: o cliente atual envia colunas que ainda não existem neste ponto das migrações.
    await prisma.$executeRaw`
      INSERT INTO "users" ("id", "email", "password", "updated_at") VALUES
        (${personal}, ${`p-${personal}@example.test`}, ${randomUUID()}, NOW()),
        (${aluno}, ${`a-${aluno}@example.test`}, ${randomUUID()}, NOW())`;
    vinculoId = (await prisma.vinculoAcompanhamento.create({
      data: { personalId: personal, alunoId: aluno, iniciadoEm: new Date() }, select: { id: true },
    })).id;
  });

  afterAll(async () => {
    await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await prisma.$disconnect();
    rmSync(pasta, { recursive: true, force: true });
  });

  it('migra as fotos existentes para partes, preserva IDs e bytes e deixa o schema sem diferença', async () => {
    const avaliacaoId = await novaAvaliacao(true);
    const antigas = [
      { id: randomUUID(), conteudo: randomBytes(Math.floor(2.5 * MIB)) },
      { id: randomUUID(), conteudo: randomBytes(MIB) },
      { id: randomUUID(), conteudo: randomBytes(1) },
    ];
    for (const [i, foto] of antigas.entries()) {
      await prisma.$executeRaw`
        INSERT INTO "fotos_avaliacao" ("id", "avaliacao_id", "tipo", "tamanho", "hash", "conteudo")
        VALUES (${foto.id}, ${avaliacaoId}, 'image/png', ${foto.conteudo.length}, ${String(i).repeat(64)}, ${foto.conteudo})
      `;
    }

    cpSync(join(migracoesDir, migracao), join(pasta, 'migrations', migracao), { recursive: true });
    aplicarMigracoes();

    for (const foto of antigas) {
      const gravadas = await partes(foto.id);
      expect(gravadas.map((p) => p.ordem)).toEqual([...Array(Math.ceil(foto.conteudo.length / MIB)).keys()]);
      expect(Buffer.concat(gravadas.map((p) => p.conteudo)).equals(foto.conteudo)).toBe(true);
    }
    expect(await prisma.fotoAvaliacao.count({ where: { avaliacaoId } })).toBe(3);
    // O schema atual inclui as migrações posteriores à das partes: aplica todas antes de comparar,
    // para a comparação não quebrar a cada migração nova.
    cpSync(migracoesDir, join(pasta, 'migrations'), { recursive: true });
    aplicarMigracoes();
    // --exit-code: 0 sem diferença, 2 com diferença entre o banco migrado e o schema.
    expect(() => prismaCli('migrate', 'diff', '--from-url', url.href, '--to-schema-datamodel', join(prismaDir, 'schema.prisma'), '--exit-code')).not.toThrow();
  });

  it('grava em partes, lê os mesmos bytes e deduplica pelo hash sem regravar', async () => {
    const avaliacaoId = await novaAvaliacao(false);
    const foto = png(Math.floor(2.5 * MIB));

    const { id } = await servico.anexarFoto('personal', vinculoId, avaliacaoId, { buffer: foto, mimetype: 'image/png' });
    expect((await partes(id)).map((p) => p.ordem)).toEqual([0, 1, 2]);

    const lida = await servico.abrirFoto('personal', vinculoId, 'personal', avaliacaoId, id);
    expect(lida.tipo).toBe('image/png');
    expect(lida.tamanho).toBe(foto.length);
    expect(Buffer.from(lida.conteudo).equals(foto)).toBe(true);

    await expect(servico.anexarFoto('personal', vinculoId, avaliacaoId, { buffer: foto, mimetype: 'image/png' })).resolves.toEqual({ id });
    expect(await partes(id)).toHaveLength(3);

    await prisma.avaliacao.delete({ where: { id: avaliacaoId } });
    expect(await partes(id)).toHaveLength(0);
  });

  it('recusa servir uma foto com parte faltando ou bytes divergentes', async () => {
    const avaliacaoId = await novaAvaliacao(false);
    const { id } = await servico.anexarFoto('personal', vinculoId, avaliacaoId, { buffer: png(MIB + 10), mimetype: 'image/png' });

    await prisma.$executeRaw`UPDATE "partes_foto_avaliacao" SET "conteudo" = '\\x00'::bytea || substring("conteudo" FROM 2) WHERE "foto_id" = ${id} AND "ordem" = 0`;
    await expect(servico.abrirFoto('personal', vinculoId, 'personal', avaliacaoId, id)).rejects.toThrow('divergente');

    await prisma.parteFotoAvaliacao.delete({ where: { fotoId_ordem: { fotoId: id, ordem: 1 } } });
    await expect(servico.abrirFoto('personal', vinculoId, 'personal', avaliacaoId, id)).rejects.toThrow('Foto da avaliação não encontrada');
  });
});
