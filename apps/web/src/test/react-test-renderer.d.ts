/** O pacote não traz tipos: só o que os testes do painel usam. */
declare module 'react-test-renderer' {
  import type { ReactElement } from 'react';

  export interface ReactTestInstance {
    type: unknown;
    props: Record<string, any>;
    findAll(predicate: (node: ReactTestInstance) => boolean): ReactTestInstance[];
  }

  export interface ReactTestRenderer {
    update(element: ReactElement): void;
    unmount(): void;
    root: ReactTestInstance;
  }

  const TestRenderer: {
    create(element: ReactElement, options?: { createNodeMock: (element: ReactElement) => unknown }): ReactTestRenderer;
  };

  export function act(callback: () => void): void;

  export default TestRenderer;
}
