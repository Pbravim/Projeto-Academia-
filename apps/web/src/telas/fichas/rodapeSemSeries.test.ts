import { createElement } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { RodapeDaFicha } from './EditorDeFicha';
import type { EstadoDaPublicacao } from './publicacao';
import { adicionar, alterarCampo, type Rascunho, rascunhoVazio } from './rascunho';

const supino = adicionar({ ...rascunhoVazio(), nome: 'Treino' }, { id: 'a', nome: 'Supino', tipo: 'reps_load' });

beforeAll(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); });

let ui: ReactTestRenderer;
afterEach(() => { act(() => ui.unmount()); });

/** O `Rodape` de verdade, com o estado e o efeito de foco; `mudar` faz o papel da publicação. */
function montar(versaoPublicada?: number) {
  const foco = vi.fn();
  const acoes = { onPublicar: vi.fn(), onConfirmar: vi.fn(), onCancelar: vi.fn() };
  const elemento = (rascunho: Rascunho, fase: EstadoDaPublicacao['fase']) => createElement(RodapeDaFicha, {
    estado: { rascunho, fase, falha: null, guardado: 'guardado' }, versaoPublicada, ...acoes,
  });
  act(() => { ui = TestRenderer.create(elemento(supino, 'editando'), { createNodeMock: () => ({ focus: foco }) }); });
  const mudar = (rascunho: Rascunho, fase: EstadoDaPublicacao['fase'] = 'editando') => act(() => ui.update(elemento(rascunho, fase)));
  return { foco, mudar, ...acoes };
}

const texto = (no: ReactTestInstance) => no.findAll((n) => typeof n.type === 'string')
  .flatMap((n) => [n.props.children].flat()).filter((filho) => typeof filho === 'string').join(' ');
const dialogos = () => ui.root.findAll((n) => n.props.role === 'alertdialog');
const clicar = (rotulo: string) => act(() => {
  ui.root.findAll((n) => n.type === 'button' && n.props.children === rotulo)[0].props.onClick();
});

describe('aviso de séries e repetições na ficha nova', () => {
  it('fecha ao preencher o campo sem roubar o foco do que está sendo digitado', () => {
    const { foco, mudar, onPublicar } = montar();
    clicar('Publicar ficha');
    expect(dialogos()).toHaveLength(1);

    const um = alterarCampo(supino, 'a', 'repeticoes', '1');
    mudar(um);
    mudar(alterarCampo(um, 'a', 'repeticoes', '12'));

    expect(dialogos()).toHaveLength(0);
    expect(foco).not.toHaveBeenCalled();
    expect(onPublicar).not.toHaveBeenCalled();
  });

  it('não reabre sozinho quando outro exercício sem séries entra', () => {
    const { foco, mudar } = montar();
    clicar('Publicar ficha');
    const preenchido = alterarCampo(supino, 'a', 'series', '3');
    mudar(preenchido);

    mudar(adicionar(preenchido, { id: 'b', nome: 'Prancha', tipo: 'hold' }));

    expect(dialogos()).toHaveLength(0);
    expect(foco).not.toHaveBeenCalled();
  });

  it('pelos botões do aviso, o foco volta ao botão de publicar', () => {
    const { foco, onPublicar } = montar();
    clicar('Publicar ficha');
    clicar('Voltar e preencher');
    expect(foco).toHaveBeenCalledTimes(1);
    expect(onPublicar).not.toHaveBeenCalled();

    clicar('Publicar ficha');
    clicar('Publicar assim mesmo');
    expect(onPublicar).toHaveBeenCalledOnce();
    expect(foco).toHaveBeenCalledTimes(2);
  });
});

describe('confirmação da versão nova', () => {
  it('só devolve o foco quando fecha sem o rascunho ter mudado', () => {
    const { foco, mudar } = montar(2);
    mudar(supino, 'confirmando');
    mudar(alterarCampo(supino, 'a', 'repeticoes', '1'));
    expect(foco).not.toHaveBeenCalled();

    mudar(supino, 'confirmando');
    mudar(supino);
    expect(foco).toHaveBeenCalledTimes(1);
  });
});

describe('descrição do aviso', () => {
  function descricao() {
    const ids: string[] = dialogos()[0].props['aria-describedby'].split(' ');
    return ids.map((id) => texto(ui.root.findAll((n) => typeof n.type === 'string' && n.props.id === id)[0])).join(' ');
  }

  it('na ficha nova, é o que falta e em quais exercícios', () => {
    montar();
    clicar('Publicar ficha');
    expect(descricao()).toContain('Faltam séries e repetições');
    expect(descricao()).toContain('Supino');
  });

  it('na versão nova, junta o aviso de versão e o que falta', () => {
    const { mudar } = montar(2);
    mudar(supino, 'confirmando');
    expect(descricao()).toContain('passa por cima da versão 2');
    expect(descricao()).toContain('Supino');
  });
});
