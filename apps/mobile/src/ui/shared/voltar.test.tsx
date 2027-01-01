import { createElement } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { TabActivityContext } from './tabActivity';
import { criarPilhaDeVoltar, useFecharComVoltar, useVoltarDaSubtela, VoltarContext } from './voltar';

function Painel({ aberto, fechar }: { aberto: boolean; fechar: () => void }) {
  useFecharComVoltar(aberto, fechar);
  return null;
}

describe('pilha do voltar', () => {
  it('sem nada aberto devolve false; com itens, só o último aberto fecha', () => {
    const pilha = criarPilhaDeVoltar();
    expect(pilha.fecharTopo()).toBe(false);
    const a = vi.fn();
    const b = vi.fn();
    pilha.abrir(a);
    const tirarB = pilha.abrir(b);

    expect(pilha.fecharTopo()).toBe(true);
    expect(b).toHaveBeenCalledTimes(1);
    expect(a).not.toHaveBeenCalled();

    tirarB();
    expect(pilha.fecharTopo()).toBe(true);
    expect(a).toHaveBeenCalledTimes(1);
  });

  it('o painel só entra na pilha aberto e com a aba visível, e usa o fechar mais recente', async () => {
    const pilha = criarPilhaDeVoltar();
    const antigo = vi.fn();
    const novo = vi.fn();
    const arvore = (aberto: boolean, abaAtiva: boolean, fechar: () => void) =>
      createElement(VoltarContext.Provider, { value: pilha },
        createElement(TabActivityContext.Provider, { value: abaAtiva }, createElement(Painel, { aberto, fechar })));
    let r!: ReactTestRenderer;
    await act(async () => { r = TestRenderer.create(arvore(false, true, antigo)); });
    expect(pilha.fecharTopo()).toBe(false);

    await act(async () => { r.update(arvore(true, true, antigo)); });
    await act(async () => { r.update(arvore(true, true, novo)); });
    expect(pilha.fecharTopo()).toBe(true);
    expect(novo).toHaveBeenCalledTimes(1);
    expect(antigo).not.toHaveBeenCalled();

    await act(async () => { r.update(arvore(true, false, novo)); });
    expect(pilha.fecharTopo()).toBe(false);

    await act(async () => { r.update(arvore(true, true, novo)); });
    await act(async () => { r.unmount(); });
    expect(pilha.fecharTopo()).toBe(false);
  });

  it('a subtela fecha primeiro o painel interno e só depois sai', async () => {
    const pilha = criarPilhaDeVoltar();
    const sair = vi.fn();
    let voltar!: () => void;
    function Subtela() {
      voltar = useVoltarDaSubtela(sair);
      return null;
    }
    await act(async () => {
      TestRenderer.create(createElement(VoltarContext.Provider, { value: pilha }, createElement(Subtela)));
    });
    const fecharPainel = vi.fn();
    const tirar = pilha.abrir(fecharPainel);

    voltar();
    expect(fecharPainel).toHaveBeenCalledTimes(1);
    expect(sair).not.toHaveBeenCalled();

    tirar();
    voltar();
    expect(sair).toHaveBeenCalledTimes(1);
  });
});
