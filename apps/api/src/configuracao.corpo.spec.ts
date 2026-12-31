import type { SerieRegistradaSyncRow } from '@academia/contracts';
import { Body, Controller, INestApplication, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request = require('supertest');

import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { SyncController } from './sync/sync.controller';
import { SyncService } from './sync/sync.service';
import { configurarAplicacao } from './configuracao';

const KB = 1024;
const MB = 1024 * KB;
const T = '2026-12-31T10:00:00.000Z';

@Controller('sonda')
class SondaController {
  @Post()
  receber(@Body() corpo: { texto: string }) { return { tamanho: corpo.texto.length }; }

  @Post('sync')
  receberNoFim(@Body() corpo: { texto: string }) { return { tamanho: corpo.texto.length }; }
}

const serie = (id: string, observacao: string | null = null): SerieRegistradaSyncRow => ({
  id, sessaoExercicioId: 'se-1', tipoSerie: 'valida', ordem: 1, cargaKg: 80, repeticoes: 10, duracaoSegundos: null,
  distanciaMetros: null, intensidade: null, observacao, createdAt: T, updatedAt: T, deletedAt: null,
});

/** Um pedido de sync válido com pelo menos `bytes` de JSON. */
function backup(bytes: number) {
  const porLinha = JSON.stringify(serie('s-0000000', 'x'.repeat(1000))).length;
  const linhas = Array.from({ length: Math.ceil(bytes / porLinha) }, (_, i) => serie(`s-${i}`.padEnd(9, '0'), 'x'.repeat(1000)));
  return {
    since: null,
    changes: {
      exercises: [], treinos: [], treinoExercicios: [], sessaoTreinos: [], sessaoExercicios: [],
      seriesRegistradas: linhas, registrosPeso: [], userSettings: [],
    },
  };
}

describe('configurarAplicacao — tamanho do corpo', () => {
  let app: INestApplication;
  const sincronizar = jest.fn();

  beforeEach(async () => {
    sincronizar.mockReset().mockResolvedValue({ ok: true });
    const modulo = await Test.createTestingModule({
      controllers: [SyncController, SondaController],
      providers: [{ provide: SyncService, useValue: { sync: sincronizar } }],
    }).overrideGuard(JwtAuthGuard).useValue({
      canActivate: (contexto: { switchToHttp(): { getRequest(): { user?: unknown } } }) => {
        contexto.switchToHttp().getRequest().user = { id: 'u1' };
        return true;
      },
    }).compile();
    app = modulo.createNestApplication<NestExpressApplication>();
    configurarAplicacao(app as NestExpressApplication, { CORS_ORIGINS: 'https://painel.test' });
    await app.init();
  });
  afterEach(async () => { await app.close(); });

  const enviar = (rota: string, corpo: object) => request(app.getHttpServer()).post(rota).set('Origin', 'https://painel.test').send(corpo);
  const RECUSA = { statusCode: 413, error: 'Payload Too Large', message: expect.any(String) };

  it.each(['/api/v1/sync', '/api/v1/sync/', '/api/v1/sync?origem=app'])('aceita um backup de 1 MB em %s', async (rota) => {
    const corpo = backup(MB);
    await enviar(rota, corpo).expect(201);
    expect(sincronizar.mock.calls[0][1].changes.seriesRegistradas).toHaveLength(corpo.changes.seriesRegistradas.length);
  });

  it('recusa no sync o que passa de 5 MB, no formato de erro da API', async () => {
    const resposta = await enviar('/api/v1/sync', backup(5 * MB + KB)).expect(413);
    expect(resposta.body).toEqual(RECUSA);
    // Sem o cabeçalho de CORS o navegador esconderia o motivo.
    expect(resposta.headers['access-control-allow-origin']).toBe('https://painel.test');
    expect(sincronizar).not.toHaveBeenCalled();
  });

  it.each(['/api/v1/sonda', '/api/v1/sonda/sync', '/api/v1/sonda?x=/api/v1/sync'])('mantém 100 KB em %s', async (rota) => {
    await enviar(rota, { texto: 'x'.repeat(90 * KB) }).expect(201);
    const resposta = await enviar(rota, { texto: 'x'.repeat(101 * KB) }).expect(413);
    expect(resposta.body).toEqual(RECUSA);
  });

  it('JSON malformado continua sendo 400, no sync e fora dele', async () => {
    for (const rota of ['/api/v1/sync', '/api/v1/sonda']) {
      await request(app.getHttpServer()).post(rota).set('Content-Type', 'application/json').send('{"since":').expect(400);
    }
  });
});
