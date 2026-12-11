import { PrismaService } from '../src/prisma/prisma.service';

process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

/**
 * Índices mantidos só por SQL, que o schema.prisma não consegue declarar. Um `prisma migrate dev` propõe apagá-los;
 * este teste falha se uma migração gerada assim for aplicada sem revisão.
 */
describe('Índices mantidos fora do schema.prisma', () => {
  let prisma: PrismaService;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('mantém o índice parcial da fila de espera de convites (#107)', async () => {
    const indices = await prisma.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes
      WHERE schemaname = current_schema() AND tablename = 'convites_acompanhamento' AND indexname = 'convites_fila_pendente_idx'`;

    expect(indices).toHaveLength(1);
    expect(indices[0].indexdef).toContain('(personal_id, aceite_aguardando_vaga_em, id)');
    expect(indices[0].indexdef).toContain('WHERE (aceite_aguardando_vaga_em IS NOT NULL)');
  });
});
