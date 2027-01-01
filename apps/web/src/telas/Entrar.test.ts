import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { Entrar } from './Entrar';

const html = (props: Parameters<typeof Entrar>[0]) => renderToStaticMarkup(createElement(Entrar, props));
const onEntrar = async () => {};

describe('tela de entrada com a sessão ainda guardada', () => {
  it('oferece tentar de novo e diz que a sessão continua', () => {
    const tela = html({ erro: 'servidor', onEntrar, onRetomar: async () => {} });
    expect(tela).toContain('Tentar de novo</button>');
    expect(tela).toContain('Há uma sessão guardada nesta aba');
    expect(tela).toContain('Usar outra conta</button>');
    expect(tela).not.toContain('Sua sessão');
  });

  it('sem sessão guardada não oferece', () => {
    const tela = html({ erro: 'servidor', onEntrar });
    expect(tela).not.toContain('Tentar de novo</button>');
    expect(tela).not.toContain('guardada nesta aba');
    expect(tela).not.toContain('Usar outra conta');
  });
});
