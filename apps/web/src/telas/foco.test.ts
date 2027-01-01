import { describe, expect, it, vi } from 'vitest';

import { criarDevolucaoDeFoco } from './foco';

describe('devolução do foco ao fechar um diálogo', () => {
  it('foca o botão que abriu só quando o diálogo fecha', () => {
    const botao = { focus: vi.fn() };
    const acompanhar = criarDevolucaoDeFoco();

    acompanhar(false, botao);
    acompanhar(true, null);
    expect(botao.focus).not.toHaveBeenCalled();

    acompanhar(false, botao);
    acompanhar(false, botao);
    expect(botao.focus).toHaveBeenCalledTimes(1);
  });

  it('não faz nada se o botão não voltou à tela', () => {
    const acompanhar = criarDevolucaoDeFoco();
    acompanhar(true, null);
    expect(() => acompanhar(false, null)).not.toThrow();
  });
});
