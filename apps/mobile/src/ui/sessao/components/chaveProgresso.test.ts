import { describe, expect, it } from 'vitest';

import { chaveProgresso } from './tempoDecorrido';

describe('chaveProgresso', () => {
  it('sessão sem exercício ainda não mostra progresso', () => {
    expect(chaveProgresso(0)).toBeNull();
  });

  it('um exercício usa o texto no singular', () => {
    expect(chaveProgresso(1)).toBe('sessao.ativa.progressoUm');
  });

  it('dois ou mais usam o plural', () => {
    expect(chaveProgresso(2)).toBe('sessao.ativa.progresso');
    expect(chaveProgresso(6)).toBe('sessao.ativa.progresso');
  });
});
