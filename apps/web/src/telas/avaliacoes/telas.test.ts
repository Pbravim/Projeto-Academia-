import type { Avaliacao, RegistroVinculoAcompanhamento } from '@academia/contracts';
import { createElement, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { ApiDeAlunos } from '../../api/alunos';
import type { ApiDeAvaliacoes } from '../../api/avaliacoes';
import type { ContaAtual } from '../../api/cliente';
import { type AcoesDeAvaliacao, AvaliacoesRegistradas } from '../alunos/BlocoAvaliacoes';
import { ResumoDoAluno } from '../alunos/ResumoDoAluno';

import { AvaliacaoAberta, VersoesAnteriores } from './AvaliacaoAberta';
import type { EstadoDaEdicao } from './edicao';
import { type AcoesDoFormulario, EditorDeAvaliacao, FormularioDaAvaliacao } from './EditorDeAvaliacao';
import { errosDoFormulario, iniciarFormulario, lerData, montarDados } from './formulario';
import { QuadroDaFoto } from './Fotos';
import { montagemDeAvaliacoes, podeSair } from './montagem';
import { SessaoInterrompida } from './SessaoInterrompida';

const nada = () => {};
function html<P extends object>(componente: FunctionComponent<P>, props: P) {
  return renderToStaticMarkup(createElement(componente, props));
}
const api = {} as ApiDeAvaliacoes;
const avaliacao: Avaliacao = {
  id: 'a', vinculoId: 'v', data: '2026-11-01', publicadaEm: '2026-11-02T10:00:00Z', revisao: 2, objetivos: 'Força', pesoKg: 70.25,
  testes: [{ nome: 'Ponte', resultado: 'ótimo', unidade: 's' }], gordura: { percentual: 15.2, protocolo: 'jp3' },
};
const rascunho = { ...avaliacao, publicadaEm: null };
const acoes = {
  alterar: nada, salvar: nada, pedir: nada, confirmar: nada, cancelar: nada, recuperar: nada, continuarComoCorrecao: nada, anexar: nada, repetir: nada, desistir: nada,
  lerFoto: async () => new Blob(),
} as AcoesDoFormulario;
const estado = (over: Partial<EstadoDaEdicao> = {}): EstadoDaEdicao => ({
  campos: iniciarFormulario(rascunho), registro: rascunho, fase: 'editando', erro: null, aviso: null, alterado: false, salvoEm: null,
  validar: false, descartado: null, envios: [], ...over,
});
const form = (over: Partial<EstadoDaEdicao> = {}, modo: 'rascunho' | 'correcao' = 'rascunho') =>
  html(FormularioDaAvaliacao, { estado: estado(over), modo, acoes });

describe('entradas na lista', () => {
  const ver = (podeEscrever?: boolean) => html(AvaliacoesRegistradas, {
    estado: { dados: [avaliacao, { ...rascunho, id: 'b' }], carregando: false, falha: null }, onTentar: nada,
    acoes: podeEscrever === undefined ? undefined
      : { podeEscrever, onNova: nada, onAbrir: nada, onContinuar: nada, onCorrigir: nada } satisfies AcoesDeAvaliacao,
  });

  it('nova, continuar, corrigir e abrir; em consulta só abre e diz por quê', () => {
    const livre = ver(true);
    for (const texto of ['Nova avaliação', 'Continuar rascunho', '>Corrigir<', '>Abrir<']) expect(livre).toContain(texto);
    const consulta = ver(false);
    expect(consulta).toContain('modo de consulta');
    expect(consulta).toContain('>Abrir<');
    for (const texto of ['>Nova avaliação<', 'Continuar rascunho', '>Corrigir<']) expect(consulta).not.toContain(texto);
    expect(ver()).not.toContain('<button');
  });

  it('só para vínculo ativo e conta que acompanha alunos', () => {
    const vinculo = { id: 'v', estado: 'ativo', iniciadoEm: '2026-10-02T12:00:00.000Z' } as RegistroVinculoAcompanhamento;
    const resumo = (over: Partial<RegistroVinculoAcompanhamento>) =>
      html(ResumoDoAluno, { api: {} as ApiDeAlunos, vinculo: { ...vinculo, ...over }, onVoltar: nada, avaliacoes: { api } });
    expect(resumo({})).not.toContain('Somente leitura');
    expect(resumo({ estado: 'encerrado' })).toContain('Somente leitura');
    const conta = (acompanharAlunos: boolean) => ({ permissoes: { acompanharAlunos } }) as ContaAtual;
    expect(montagemDeAvaliacoes(conta(false), api)).toBeUndefined();
    expect(montagemDeAvaliacoes(conta(true), api)?.api).toBe(api);
  });

  it('sair com algo por salvar pede confirmação', () => {
    const confirmar = vi.fn(() => false);
    expect(podeSair(false, confirmar)).toBe(true);
    expect(confirmar).not.toHaveBeenCalled();
    expect(podeSair(true, confirmar)).toBe(false);
  });
});

describe('formulário', () => {
  it('rascunho carregado: campos rotulados com unidade, fotos e as duas ações', () => {
    const saida = form();
    expect(saida).toContain('value="70,25"');
    expect(saida).toContain('Peso (kg)');
    expect(saida).toContain('Coxa (mm)');
    expect(saida).toContain('Rascunho carregado do servidor.');
    expect(saida).toContain('Salvar rascunho');
    expect(saida).toContain('Publicar avaliação');
    expect(saida).toContain('accept="image/jpeg,image/png"');
  });

  it('nova: fotos só depois de salvar', () => {
    const saida = form({ registro: undefined });
    expect(saida).toContain('Salve o rascunho antes de enviar fotos.');
    expect(saida).toContain('Ainda não salvo.');
  });

  it('erros ligados aos campos', () => {
    const saida = form({ validar: true, campos: { ...iniciarFormulario(rascunho), pesoKg: 'x' } });
    expect(saida).toMatch(/id="av-pesoKg"[^>]*aria-invalid="true"[^>]*aria-describedby="av-pesoKg-erro"/);
    expect(saida).toContain('href="#av-pesoKg"');
    expect(saida).toContain('aria-live="polite"');
  });

  it('salvo, com mudanças, em conflito e ocupado', () => {
    expect(form({ salvoEm: new Date() })).toContain('Rascunho salvo no servidor às');
    expect(form({ alterado: true })).toContain('Há mudanças não salvas');
    const conflito = form({ erro: 'O rascunho mudou.', descartado: iniciarFormulario() });
    expect(conflito).toContain('Recuperar o que eu tinha digitado');
    expect(form({ fase: 'salvando' })).toContain('Salvando…');
  });

  it('confirmação de publicação e envio de fotos', () => {
    expect(form({ fase: 'confirmando' })).toContain('mesmo após o encerramento do vínculo');
    expect(form({ fase: 'publicando' })).toMatch(/disabled=""[^>]*>Enviando…/);
    const enviando = form({ envios: [{ chave: '1', nome: 'a.jpg', estado: 'enviando' }] });
    expect(enviando).toContain('Enviando foto…');
    expect(enviando).toContain('Aguarde o envio das fotos');
    const falhou = [{ chave: '1', nome: 'a.jpg', estado: 'falhou' as const, erro: 'Sem resposta.' }];
    expect(form({ envios: falhou })).toContain('Tentar de novo');
    expect(form({ envios: falhou, fase: 'confirmando' })).toContain('1 foto não foi enviada');
  });

  it('correção: sem data nem envio de fotos, com o aviso das restrições', () => {
    const saida = form({}, 'correcao');
    expect(saida).not.toContain('id="av-data"');
    expect(saida).not.toContain('type="file"');
    expect(saida).not.toContain('Salvar rascunho');
    expect(saida).toContain('A data e as fotos publicadas não mudam');
    expect(form({ fase: 'confirmando' }, 'correcao')).toContain('preserva o histórico');
  });

  it('o editor abre com título e saída', () => {
    const saida = html(EditorDeAvaliacao, { montagem: { api }, vinculoId: 'v', aluno: 'Ana', modo: 'rascunho', onSair: nada });
    expect(saida).toContain('Nova avaliação · Ana');
    expect(saida).toContain('Voltar ao aluno');
  });
});

describe('avaliação aberta, histórico e foto', () => {
  it('mostra textos, medidas, gordura e testes; corrigir só quando pode', () => {
    const saida = html(AvaliacaoAberta, { api, avaliacao, onCorrigir: nada, onSair: nada });
    for (const texto of ['Força', '70,25 kg', '15,2 % · 3 dobras', 'ótimo s', 'Ver versões anteriores', 'Corrigir avaliação']) {
      expect(saida).toContain(texto);
    }
    expect(html(AvaliacaoAberta, { api, avaliacao, onSair: nada })).not.toContain('Corrigir avaliação');
    expect(html(AvaliacaoAberta, { api, avaliacao: rascunho, onSair: nada })).not.toContain('versões anteriores');
  });

  it('versões: vazio, lista e falha', () => {
    const ver = (dados: object[] | null, falha: string | null = null) => html(VersoesAnteriores, {
      estado: { dados: dados as never, carregando: false, falha }, onTentar: nada, lerFoto: async () => new Blob(),
    });
    expect(ver([])).toContain('nunca foi corrigida');
    expect(ver([{ revisao: 1, data: '2026-11-01', corrigidaEm: '2026-11-03T12:00:00Z', objetivos: 'Antes', fotos: [] }])).toContain('Versão 1 · corrigida em');
    expect(ver(null, 'Sem acesso.')).toContain('Sem acesso.');
  });

  it('foto fechada, carregando, aberta e com falha', () => {
    const ver = (estadoDaFoto: Parameters<typeof QuadroDaFoto>[0]['estado']) =>
      html(QuadroDaFoto, { estado: estadoDaFoto, rotulo: 'foto 1 · Frente', onAbrir: nada, onFechar: nada });
    expect(ver({ tipo: 'fechada' })).toContain('Ver foto 1 · Frente');
    expect(ver({ tipo: 'carregando' })).toContain('Carregando foto…');
    expect(ver({ tipo: 'aberta', url: 'blob:x' })).toContain('<img src="blob:x" alt="foto 1 · Frente"/>');
    expect(ver({ tipo: 'erro', mensagem: 'Falhou.' })).toContain('Falhou.');
  });
});

describe('achados da revisão', () => {
  it('6: repetir foto fica desabilitado fora da edição', () => {
    const envios = [{ chave: '1', nome: 'a.jpg', estado: 'falhou' as const, erro: 'x' }];
    expect(form({ envios, fase: 'publicando' })).toMatch(/disabled="" aria-label="Tentar enviar a.jpg de novo"/);
  });

  it('2 e 8: publicada em outro lugar mantém os campos; recuperar diz o que se perde', () => {
    const fora = form({ fase: 'publicadaFora', alterado: true });
    expect(fora).toContain('Continuar como correção');
    expect(fora).toContain('não entram fotos novas');
    expect(fora).toContain('value="70,25"');
    expect(form({ descartado: iniciarFormulario() })).toContain('o que você digitou depois se perde');
  });

  it('10: data pela metade bloqueia em vez de sumir', () => {
    expect(lerData({ value: '', validity: { badInput: true } })).toEqual({ valor: '', incompleta: true });
    const campos = { ...iniciarFormulario(rascunho), incompletas: { nascimento: true } };
    expect(montarDados(campos)).toBeUndefined();
    expect(errosDoFormulario(campos)).toMatchObject([{ campo: 'nascimento', mensagem: expect.stringContaining('Data incompleta') }]);
  });

  it('11: a avaliação aberta mostra a versão e que foi corrigida', () => {
    expect(html(AvaliacaoAberta, { api, avaliacao, onSair: nada })).toContain('Versão atual: 2 · esta avaliação foi corrigida.');
    expect(html(AvaliacaoAberta, { api, avaliacao: rascunho, onSair: nada })).not.toContain('Versão atual');
  });

  it('12: a gordura aparece na composição, antes das fotos', () => {
    const saida = form();
    expect(saida.indexOf('Gordura corporal')).toBeGreaterThan(saida.indexOf('Dobras cutâneas'));
    expect(saida.indexOf('Gordura corporal')).toBeLessThan(saida.indexOf('<h3>Fotos</h3>'));
  });

  it('14: a tela de entrada avisa do que ficou por salvar', () => {
    expect(html(SessaoInterrompida, { alunos: [] })).toBe('');
    const aviso = html(SessaoInterrompida, { alunos: ['Ana'] });
    expect(aviso).toContain('uma avaliação não salva');
    // A tela de entrada pode ser vista por outra pessoa: o nome do aluno não aparece.
    expect(aviso).not.toContain('Ana');
    expect(html(SessaoInterrompida, { alunos: ['Ana', 'Bia'] })).toContain('2 avaliações não salvas');
  });
});
