import { describe, expect, it } from 'vitest';

import { conviteText } from './translations';

describe('conviteText.retornoOpcao', () => {
  it('concorda em número nos dois idiomas', () => {
    expect(conviteText['en-US'].retornoOpcao(1)).toBe('Share 1 completed session from this trainer’s plans');
    expect(conviteText['en-US'].retornoOpcao(3)).toBe('Share 3 completed sessions from this trainer’s plans');
    expect(conviteText['pt-BR'].retornoOpcao(1)).not.toBe(conviteText['pt-BR'].retornoOpcao(2));
  });
});
