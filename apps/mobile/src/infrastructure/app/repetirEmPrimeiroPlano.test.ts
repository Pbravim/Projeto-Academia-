import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { repetirEmPrimeiroPlano } from './repetirEmPrimeiroPlano';

const app = vi.hoisted(() => ({ currentState: 'active', ouvinte: null as null | ((estado: string) => void), remover: vi.fn() }));
vi.mock('react-native', () => ({
  AppState: {
    get currentState() { return app.currentState; },
    addEventListener: (_evento: string, ouvinte: (estado: string) => void) => {
      app.ouvinte = ouvinte;
      return { remove: app.remover };
    },
  },
}));

const mudar = (estado: string) => { app.currentState = estado; app.ouvinte?.(estado); };

describe('repetirEmPrimeiroPlano', () => {
  beforeEach(() => { vi.useFakeTimers(); app.currentState = 'active'; app.remover.mockClear(); });
  afterEach(() => { vi.useRealTimers(); });

  it('chama ao voltar para o primeiro plano e a cada intervalo, mas não com o app em segundo plano', () => {
    const acao = vi.fn();
    const parar = repetirEmPrimeiroPlano(acao, 1000);
    expect(acao).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(acao).toHaveBeenCalledTimes(1);

    mudar('background');
    vi.advanceTimersByTime(5000);
    expect(acao).toHaveBeenCalledTimes(1);

    mudar('active');
    expect(acao).toHaveBeenCalledTimes(2);

    parar();
    vi.advanceTimersByTime(5000);
    expect(acao).toHaveBeenCalledTimes(2);
    expect(app.remover).toHaveBeenCalledTimes(1);
  });
});
