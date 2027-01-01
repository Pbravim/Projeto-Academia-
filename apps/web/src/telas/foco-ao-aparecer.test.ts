import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { FormularioDaAvaliacao } from './avaliacoes/EditorDeAvaliacao';
import { iniciarFormulario } from './avaliacoes/formulario';
import { DescarteEmDoisPassos } from './fichas/Descartar';
import { focarSeApareceu } from './foco';

const nada = () => {};

describe('foco no que aparece no lugar de um botão', () => {
  it('foca só quando aparece', () => {
    const alvo = { focus: vi.fn() };
    focarSeApareceu(false, alvo);
    expect(alvo.focus).not.toHaveBeenCalled();
    focarSeApareceu(true, alvo);
    expect(alvo.focus).toHaveBeenCalledTimes(1);
  });

  it('o aviso de publicada em outro aparelho pode receber o foco', () => {
    const tela = renderToStaticMarkup(createElement(FormularioDaAvaliacao, {
      modo: 'rascunho',
      estado: {
        campos: iniciarFormulario(), fase: 'publicadaFora', erro: null, aviso: null, alterado: true, salvoEm: null, validar: false,
        descartado: null, envios: [],
      },
      acoes: {
        alterar: nada, salvar: nada, pedir: nada, confirmar: nada, cancelar: nada, recuperar: nada, continuarComoCorrecao: nada,
        anexar: nada, repetir: nada, desistir: nada, lerFoto: async () => new Blob(),
      },
    }));
    expect(tela).toContain('role="alert" tabindex="-1"');
  });

  it('ao pedir para descartar o rascunho, o foco vai para "Manter rascunho"', () => {
    const tela = renderToStaticMarkup(createElement(DescarteEmDoisPassos, {
      confirmando: true, bloqueado: false, onConfirmando: nada, onDescartar: nada,
    }));
    expect(tela).toMatch(/autofocus=""[^>]*>Manter rascunho/);
  });
});
