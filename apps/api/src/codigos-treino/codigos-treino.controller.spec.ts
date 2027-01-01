import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ThrottlePorContaGuard } from '../transferencias-binarias/limites-transferencia';

import { CodigosTreinoController, LIMITE_LEITURAS_CODIGO_TREINO_POR_MINUTO } from './codigos-treino.controller';
import type { TreinoCompartilhadoDto } from './codigos-treino.dto';
import { CodigosTreinoService } from './codigos-treino.service';

const servico = { gerar: jest.fn(), listar: jest.fn(), abrir: jest.fn(), cancelar: jest.fn() };

describe('CodigosTreinoController', () => {
  let controller: CodigosTreinoController;

  beforeEach(async () => {
    jest.clearAllMocks();
    const modulo = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 30 }])],
      controllers: [CodigosTreinoController],
      providers: [{ provide: CodigosTreinoService, useValue: servico }],
    }).overrideGuard(JwtAuthGuard).useValue({ canActivate: () => true }).compile();
    controller = modulo.get(CodigosTreinoController);
  });

  it('gera, lista e cancela com a conta autenticada; abrir não depende de quem pede', async () => {
    const treino = { nome: 'Treino A' } as TreinoCompartilhadoDto;
    servico.gerar.mockResolvedValue({ codigo: 'K7M2PQ9X' });
    await expect(controller.gerar({ id: 'u-1' }, treino)).resolves.toEqual({ codigo: 'K7M2PQ9X' });
    expect(servico.gerar).toHaveBeenCalledWith('u-1', treino);

    await controller.listar({ id: 'u-1' });
    expect(servico.listar).toHaveBeenCalledWith('u-1');

    await controller.abrir('k7m2-pq9x');
    expect(servico.abrir).toHaveBeenCalledWith('k7m2-pq9x');

    await expect(controller.cancelar({ id: 'u-1' }, 'K7M2PQ9X')).resolves.toBeUndefined();
    expect(servico.cancelar).toHaveBeenCalledWith('u-1', 'K7M2PQ9X');
  });

  it('toda rota exige conta e conta as tentativas por conta; a leitura tem o limite que impede adivinhar', () => {
    const guardas = Reflect.getMetadata('__guards__', CodigosTreinoController) as unknown[];
    expect(guardas).toEqual([JwtAuthGuard, ThrottlePorContaGuard]);
    const metadados = Reflect.getMetadataKeys(CodigosTreinoController.prototype.abrir).map((chave) => [
      String(chave), Reflect.getMetadata(chave, CodigosTreinoController.prototype.abrir) as unknown,
    ]);
    expect(metadados).toEqual(expect.arrayContaining([
      ['THROTTLER:LIMITdefault', LIMITE_LEITURAS_CODIGO_TREINO_POR_MINUTO],
      ['THROTTLER:TTLdefault', 60_000],
    ]));
  });
});
