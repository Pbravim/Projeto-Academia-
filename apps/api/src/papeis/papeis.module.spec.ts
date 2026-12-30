import { Test } from '@nestjs/testing';

import { CadastroProfissionalService } from '../cadastro-profissional/cadastro-profissional.service';
import { PilotoProfissionalModule } from '../piloto-profissional/piloto-profissional.module';
import { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';

import { ContaAtualController } from './conta-atual.controller';
import { PapeisModule } from './papeis.module';
import { PapeisService } from './papeis.service';

// A injeção do Nest só falha em tempo de execução: este teste monta os módulos de verdade.
describe('PapeisModule — injeção', () => {
  const segredo = process.env.JWT_SECRET;
  beforeAll(() => { process.env.JWT_SECRET ??= 'segredo-de-teste-com-mais-de-32-caracteres'; });
  afterAll(() => { if (segredo === undefined) delete process.env.JWT_SECRET; });

  it('os serviços de cadastro e do piloto recebem o serviço de papéis', async () => {
    const modulo = await Test.createTestingModule({ imports: [PrismaModule, PapeisModule, PilotoProfissionalModule] })
      .overrideProvider(PrismaService).useValue({ user: { findUnique: jest.fn(async () => ({ papel: 'administrador' })) } })
      .compile();

    expect(modulo.get(ContaAtualController)).toBeInstanceOf(ContaAtualController);
    const papeis = modulo.get(PapeisService);
    expect((modulo.get(CadastroProfissionalService, { strict: false }) as unknown as { papeis: unknown }).papeis).toBe(papeis);
    expect((modulo.get(PilotoProfissionalService) as unknown as { papeis: unknown }).papeis).toBe(papeis);
    await modulo.close();
  });
});
