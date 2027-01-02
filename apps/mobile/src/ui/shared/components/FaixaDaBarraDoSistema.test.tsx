import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { AreaSeguraContext } from '../areaSegura';

import { FaixaDaBarraDoSistema as FaixaDasOutrasPlataformas } from './FaixaDaBarraDoSistema';
import { FaixaDaBarraDoSistema } from './FaixaDaBarraDoSistema.android';

const host = vi.hoisted(() => (name: string) => (props: Record<string, unknown>) =>
  createElement(name, props, props.children as ReactNode));
vi.mock('react-native', () => ({ View: host('View') }));
vi.mock('../theme', () => ({ useTheme: () => ({ tabBar: 'rodape' }) }));

async function montar(elemento: ReactNode): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(<AreaSeguraContext.Provider value={{ top: 24, bottom: 48 }}>{elemento}</AreaSeguraContext.Provider>);
  });
  return r;
}

const faixa = (r: ReactTestRenderer) => r.root.findByType('View' as never).props.style;

describe('faixa atrás da barra de navegação', () => {
  it('no fluxo, tem a altura da área segura e a cor do rodapé', async () => {
    expect(faixa(await montar(<FaixaDaBarraDoSistema />))).toEqual({ height: 48, backgroundColor: 'rodape' });
  });

  it('sobreposta, fica presa à borda de baixo sem ocupar espaço', async () => {
    expect(faixa(await montar(<FaixaDaBarraDoSistema sobreposta />))).toEqual({
      position: 'absolute', right: 0, bottom: 0, left: 0, height: 48, backgroundColor: 'rodape',
    });
  });

  it('fora do Android não desenha nada', async () => {
    expect((await montar(<FaixaDasOutrasPlataformas />)).toJSON()).toBeNull();
  });
});
