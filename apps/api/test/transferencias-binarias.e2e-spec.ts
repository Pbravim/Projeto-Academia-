import { Test, type TestingModule } from '@nestjs/testing';

import { AppModule } from '../src/app.module';
import { AvaliacoesModule } from '../src/avaliacoes/avaliacoes.module';
import { ChatAcompanhamentoModule } from '../src/chat-acompanhamento/chat-acompanhamento.module';
import { type SemaforoAnexos, SemaforoAnexosInterceptor } from '../src/transferencias-binarias/limites-transferencia';
import { VinculoAcompanhamentoModule } from '../src/vinculos-acompanhamento/vinculo-acompanhamento.module';

process.env.JWT_ACCESS_SECRET = 'transferencias-e2e-' + 'x'.repeat(32);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

/**
 * Chat e fotos dividem um orçamento único de transferências em curso (decisão do usuário em 2026-12-11, macro de
 * dezembro): a memória do processo é uma só, então um semáforo por área multiplicaria o teto.
 */
describe('Semáforo único das transferências binárias na aplicação montada', () => {
  let modulo: TestingModule;

  /** O semáforo que o interceptor das rotas de arquivo daquele módulo realmente usa. */
  function semaforoDe(area: object): SemaforoAnexos {
    const interceptor = modulo.select(area as never).get(SemaforoAnexosInterceptor, { strict: true });
    return (interceptor as unknown as { semaforo: SemaforoAnexos }).semaforo;
  }

  beforeAll(async () => {
    modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  });

  afterAll(async () => {
    await modulo.close();
  });

  it('as rotas de arquivo do chat, das avaliações e dos vínculos usam a mesma instância do semáforo', () => {
    const doChat = semaforoDe(ChatAcompanhamentoModule);
    expect(doChat).toBeDefined();
    expect(semaforoDe(AvaliacoesModule)).toBe(doChat);
    expect(semaforoDe(VinculoAcompanhamentoModule)).toBe(doChat);
  });

  it('uma transferência do chat ocupa a vaga da conta também para as fotos', () => {
    const entrada = semaforoDe(ChatAcompanhamentoModule).tentarEntrar('conta:e2e-unica');
    expect(entrada).toHaveProperty('sair');
    expect(semaforoDe(AvaliacoesModule).tentarEntrar('conta:e2e-unica')).toEqual({ recusa: 'conta' });
    if ('sair' in entrada) entrada.sair();
    const depois = semaforoDe(AvaliacoesModule).tentarEntrar('conta:e2e-unica');
    expect(depois).toHaveProperty('sair');
    if ('sair' in depois) depois.sair();
  });
});
