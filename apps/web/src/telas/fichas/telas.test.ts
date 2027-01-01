import type { PrescricaoRecebida, RegistroVinculoAcompanhamento } from '@academia/contracts';
import { createElement, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import type { ApiDeAlunos } from '../../api/alunos';
import type { ApiDePrescricoes } from '../../api/prescricoes';
import { type AcoesDeFicha, FichasPublicadas } from '../alunos/BlocoPlano';
import { ResumoDoAluno } from '../alunos/ResumoDoAluno';

import { ResultadosDoCatalogo } from './Catalogo';
import { EditorDeFicha, RodapeDaFicha } from './EditorDeFicha';
import type { EstadoDaPublicacao } from './publicacao';
import { LinhaDaFicha } from './LinhaDaFicha';
import { adicionar, alterarLinha, rascunhoDaFicha, rascunhoVazio } from './rascunho';
import { Rascunhos } from './rascunhos';
import { Voltar } from './Voltar';

const nada = () => {};
function html<P extends object>(componente: FunctionComponent<P>, props: P) {
  return renderToStaticMarkup(createElement(componente, props));
}
const montagem = {
  api: {} as ApiDePrescricoes,
  rascunhos: new Rascunhos({ getItem: () => null, setItem: nada, removeItem: nada, length: 0, key: () => null }, 'c'),
};
const vinculo: RegistroVinculoAcompanhamento = {
  id: 'v', papel: 'personal', nome: 'Ana', estado: 'ativo', iniciadoEm: '2026-10-02T12:00:00.000Z', encerradoEm: null, encerradoPor: null,
};
const resumo = (over: Partial<RegistroVinculoAcompanhamento> = {}, comMontagem = true) => html(ResumoDoAluno, {
  api: {} as ApiDeAlunos, vinculo: { ...vinculo, ...over }, onVoltar: nada, ...(comMontagem ? { montagem } : {}),
});

describe('entrada para montar fichas', () => {
  it('só com montagem e vínculo ativo fora do modo de consulta', () => {
    expect(resumo()).toContain('Nova ficha');
    expect(resumo({}, false)).not.toContain('Nova ficha');
    expect(resumo({ estado: 'encerrado' })).not.toContain('Nova ficha');
    const consulta = resumo({ emConsulta: true });
    expect(consulta).not.toContain('Nova ficha');
    expect(consulta).toContain('modo de consulta');
  });

  it('oferece editar (menos a retirada) e continuar o rascunho', () => {
    const ficha = { id: 'f', nome: 'Treino A', versao: 1, publicadaEm: '2026-12-10T12:00:00.000Z', exercicios: [] } as unknown as PrescricaoRecebida;
    const ver = (fichas: PrescricaoRecebida[], temRascunho: AcoesDeFicha['temRascunho']) => html(FichasPublicadas, {
      estado: { dados: fichas, carregando: false, falha: null }, onTentar: nada, acoes: { onNova: nada, onEditar: nada, temRascunho },
    });
    expect(ver([ficha], () => false)).toContain('Editar ficha');
    expect(ver([{ ...ficha, retiradaEm: ficha.publicadaEm }], () => false)).not.toContain('Editar ficha');
    const com = ver([ficha], () => true);
    expect(com).toContain('Continuar rascunho');
    expect(com).toContain('Continuar edição');
  });
});

describe('editor', () => {
  const cheio = adicionar({ nome: 'Treino', exercicios: [], versaoBase: 2 }, { id: 'e', nome: 'Supino', tipo: 'reps_load' });
  const rodape = (estado: Partial<EstadoDaPublicacao>, versaoPublicada?: number) => html(RodapeDaFicha, {
    estado: { rascunho: cheio, fase: 'editando', falha: null, guardado: 'guardado', ...estado },
    versaoPublicada, onPublicar: nada, onConfirmar: nada, onCancelar: nada,
  });

  it('avisa antes de publicar por cima', () => {
    expect(rodape({}, 2)).toContain('Publicar nova versão');
    const aviso = rodape({ fase: 'confirmando' }, 2);
    expect(aviso).toContain('passa por cima da versão 2');
    expect(aviso).toContain('Confirmar nova versão');
    expect(rodape({}, 3)).toContain('começou na versão 2');
  });

  it('mostra a recusa, o rascunho guardado e bloqueia durante o envio', () => {
    const recusa = rodape({ falha: 'Use um novo identificador.' });
    expect(recusa).toContain('aria-live="polite"');
    expect(recusa).toContain('Use um novo identificador.');
    expect(recusa).toContain('Rascunho guardado neste navegador');
    expect(rodape({ fase: 'enviando' })).toMatch(/<button[^>]*disabled=""[^>]*>Publicando ficha…/);
    expect(rodape({ rascunho: rascunhoVazio() })).toContain('Dê um nome à ficha.');
  });

  it('diz por que não dá para publicar mesmo sem nada mudado', () => {
    const saida = rodape({ rascunho: rascunhoVazio(), guardado: 'intacto' });
    expect(saida).toContain('Dê um nome à ficha.');
    expect(saida).toContain('Adicione pelo menos um exercício.');
  });

  it('bloqueia a saída durante o envio e explica', () => {
    const saida = html(Voltar, { rotulo: '← Voltar ao aluno', bloqueado: true, onVoltar: nada });
    expect(saida).toContain('disabled=""');
    expect(saida).toContain('aguarde a resposta antes de sair');
    expect(html(Voltar, { rotulo: 'x', bloqueado: false, onVoltar: nada })).not.toContain('aguarde');
  });

  it('o campo de instruções continua depois de apagado', () => {
    const r = alterarLinha(rascunhoDaFicha({
      id: 'f', nome: 'A', versao: 1, exercicios: [{ id: 'e', nome: 'Supino', tipo: 'reps_load', instrucoes: 'Devagar' }],
    } as unknown as PrescricaoRecebida), 'e', { instrucoes: '' });
    const saida = html(LinhaDaFicha, { linha: r.exercicios[0], indice: 0, total: 1, agrupavel: false, bloqueado: false, onAlterar: nada });
    expect(saida).toContain('Instruções de execução');
  });

  it('abre a ficha publicada com os campos do tipo e os controles rotulados', () => {
    const ficha = {
      id: 'f', nome: 'Treino A', versao: 1,
      exercicios: [{ id: 'a', nome: 'Supino', tipo: 'reps_load', recomendacao: { cargaKg: 22.25 } }, { id: 'b', nome: 'Prancha', tipo: 'hold' }],
    } as unknown as PrescricaoRecebida;
    const saida = html(EditorDeFicha, { montagem, vinculoId: 'v', aluno: 'Ana', ficha, onSair: nada });
    expect(saida).toContain('value="22,25"');
    expect(saida).toContain('Duração (s)');
    expect(saida).toContain('aria-label="Remover Supino"');
    expect(saida).toContain('aria-label="Mover Prancha para cima"');
    expect(saida).not.toContain('Fazer em sequência');
  });

  it('o catálogo marca o que já está na ficha', () => {
    const saida = html(ResultadosDoCatalogo, {
      estado: { dados: [{ id: 'a', nome: 'Rosca', tipo: 'reps_load', grupos: ['Biceps'] }], carregando: false, falha: null },
      onTentar: nada, nome: '', grupo: '', onGrupo: nada, escolhidos: ['a'], bloqueado: false, onAdicionar: nada,
    });
    expect(saida).toContain('Bíceps');
    expect(saida).toContain('Na ficha');
  });
});
