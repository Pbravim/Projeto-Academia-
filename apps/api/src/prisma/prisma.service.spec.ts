import { PrismaService } from './prisma.service';

describe('PrismaService', () => {
  it('fecha a conexão no encerramento da aplicação', async () => {
    const prisma = new PrismaService({ datasourceUrl: 'postgresql://banco.test/x' });
    const desconectar = jest.spyOn(prisma, '$disconnect').mockResolvedValue(undefined);
    await prisma.onApplicationShutdown();
    expect(desconectar).toHaveBeenCalledTimes(1);
  });
});
