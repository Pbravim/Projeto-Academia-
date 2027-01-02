import { createElement, isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { semSeriesNemRepeticoes } from './conteudo';
import { RodapeDaFicha } from './EditorDeFicha';
import type { EstadoDaPublicacao } from './publicacao';
import { adicionar, alterarCampo, type Rascunho, rascunhoVazio } from './rascunho';
import { RodapeEmPassos } from './Rodape';

const supino = adicionar({ ...rascunhoVazio(), nome: 'Treino' }, { id: 'a', nome: 'Supino', tipo: 'reps_load' });
const rascunho = adicionar(supino, { id: 'b', nome: 'Prancha', tipo: 'hold' });
const completo = alterarCampo(alterarCampo(rascunho, 'a', 'series', '3'), 'b', 'duracaoSegundos', '30');
const estado = (atual: Rascunho, fase: EstadoDaPublicacao['fase']): EstadoDaPublicacao =>
  ({ rascunho: atual, fase, falha: null, guardado: 'guardado' });
const nada = () => {};

describe('exercícios sem séries e repetições', () => {
  it('lista só quem não tem séries, repetições nem duração; carga e descanso não contam', () => {
    expect(semSeriesNemRepeticoes(rascunho.exercicios)).toEqual(['Supino', 'Prancha']);
    expect(semSeriesNemRepeticoes(alterarCampo(alterarCampo(supino, 'a', 'cargaKg', '20'), 'a', 'descansoSegundos', '60').exercicios))
      .toEqual(['Supino']);
    expect(semSeriesNemRepeticoes(alterarCampo(supino, 'a', 'repeticoes', '10').exercicios)).toEqual([]);
    expect(semSeriesNemRepeticoes(completo.exercicios)).toEqual([]);
  });

  it('na versão nova, a confirmação lista o que falta e oferece voltar ou publicar assim mesmo', () => {
    const ver = (atual: Rascunho) => renderToStaticMarkup(createElement(RodapeDaFicha, {
      estado: estado(atual, 'confirmando'), versaoPublicada: 2, onPublicar: nada, onConfirmar: nada, onCancelar: nada,
    }));
    const saida = ver(rascunho);
    expect(saida).toContain('<li>Supino</li><li>Prancha</li>');
    expect(saida).toContain('Voltar e preencher');
    expect(saida).toContain('Publicar assim mesmo');
    expect(ver(completo)).not.toContain('Faltam séries');
    expect(ver(completo)).toContain('Confirmar nova versão');
  });

  function botao(no: ReactNode, rotulo: string): (() => void) | undefined {
    if (Array.isArray(no)) return no.map((filho: ReactNode) => botao(filho, rotulo)).find(Boolean);
    if (!isValidElement<{ children?: ReactNode; onClick?: () => void }>(no)) return undefined;
    if (no.type === 'button' && no.props.children === rotulo) return no.props.onClick;
    return botao(no.props.children, rotulo);
  }

  function passos(atual: Rascunho, revisando: boolean) {
    const acoes = { onPublicar: vi.fn(), onConfirmar: vi.fn(), onCancelar: vi.fn(), onRevisando: vi.fn() };
    const tela = RodapeEmPassos({
      estado: estado(atual, 'editando'), erros: [], textos: { publicar: 'Publicar ficha', publicando: '…', porCima: String },
      semSeries: semSeriesNemRepeticoes(atual.exercicios), revisando, ...acoes,
    });
    return { tela, acoes };
  }

  it('na ficha nova, publicar abre a revisão em vez de enviar', () => {
    const { tela, acoes } = passos(rascunho, false);
    botao(tela, 'Publicar ficha')!();
    expect(acoes.onRevisando).toHaveBeenCalledWith(true);
    expect(acoes.onPublicar).not.toHaveBeenCalled();
  });

  it('voltar fecha sem enviar; publicar assim mesmo envia', () => {
    const { tela, acoes } = passos(rascunho, true);
    botao(tela, 'Voltar e preencher')!();
    expect(acoes.onRevisando).toHaveBeenCalledWith(false);
    expect(acoes.onPublicar).not.toHaveBeenCalled();
    botao(tela, 'Publicar assim mesmo')!();
    expect(acoes.onPublicar).toHaveBeenCalledOnce();
  });

  it('com tudo preenchido, publica direto', () => {
    const { tela, acoes } = passos(completo, false);
    botao(tela, 'Publicar ficha')!();
    expect(acoes.onPublicar).toHaveBeenCalledOnce();
    expect(acoes.onRevisando).not.toHaveBeenCalled();
  });
});
