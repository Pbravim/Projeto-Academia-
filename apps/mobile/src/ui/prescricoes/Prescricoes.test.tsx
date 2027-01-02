import type { PrescricaoRecebida, SessaoPrescritaRecebida } from '@academia/contracts';
import { createElement, type ReactElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PropostasPlano } from '../../application/plano/PropostasPlano';
import { GetPlanoSemanalUseCase } from '../../application/plano/use-cases/GetPlanoSemanalUseCase';
import { SetDiaPlanoUseCase } from '../../application/plano/use-cases/SetDiaPlanoUseCase';
import { DIAS_SEMANA, diaSemanaHoje } from '../../domain/plano/entities/DiaSemana';
import { SQLitePlanoSemanalRepository } from '../../infrastructure/plano/SQLitePlanoSemanalRepository';
import { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';
import { PrescricoesOffline } from '../../infrastructure/prescricoes/PrescricoesOffline';
import { SQLitePrescricoesLocais } from '../../infrastructure/prescricoes/SQLitePrescricoesLocais';
import { createTestDatabase } from '../../test/db-setup';
import { PlanoSemanalCard } from '../treinos/components/PlanoSemanalCard';
import { type PlanoControllerDependencies, usePlanoController } from '../treinos/hooks/usePlanoController';

import { PrescricoesRecebidas } from './PrescricoesRecebidas';
import { PublicarPrescricao } from './PublicarPrescricao';
import { SubstituirFichaPlanejada } from './SubstituirFichaPlanejada';

const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) =>
  createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'),
  Modal: host('Modal'),
  Pressable: host('Pressable'),
  ScrollView: host('ScrollView'),
  StyleSheet: { create: (style: unknown) => style },
  Text: host('Text'),
  TextInput: host('TextInput'),
  View: host('View'),
}));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR', useT: () => (key: string) => key }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('expo-file-system', () => ({ File: class {}, Paths: { cache: '/cache' } }));
vi.mock('../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: host('ExerciseMediaViewer') }));

const inicio = '2026-11-28T15:00:00.000Z';
const aluno = { id: 'aluno', nome: 'Rafa' };
const ficha: PrescricaoRecebida = {
  id: 'ficha-1', vinculoId: 'vinculo-1', autor: { id: 'personal', nome: 'Marina' }, aluno,
  nome: 'Treino A', versao: 1, publicadaEm: inicio,
  exercicios: [{ id: 'supino', nome: 'Supino', tipo: 'reps_load' }],
};
const fichaDoInicio: PrescricaoRecebida = {
  ...ficha, versao: 2, nome: 'Treino A atualizado',
  exercicios: [
    { id: 'agachar', nome: 'Agachamento', tipo: 'reps_load' },
    { id: 'prancha', nome: 'Prancha', tipo: 'hold' },
    { id: 'flexao', nome: 'Flexão', tipo: 'reps_only' },
  ],
};
const sessao: SessaoPrescritaRecebida = {
  id: 'sessao-1', ficha: fichaDoInicio, iniciadaEm: inicio, concluidaEm: null, registros: [],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
type Req = (path: string, body: unknown) => Response;
function rede(responder: Req) {
  const fetchFn = vi.fn<typeof fetch>(async (url, options) => {
    const path = new URL(String(url));
    expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer conta-teste');
    const body = options?.body ? JSON.parse(String(options.body)) : undefined;
    return responder(`${path.pathname.replace('/api/v1/prescricoes', '')}${path.search}`, body);
  });
  return { api: new PrescricoesApi('https://example.test/api/v1', async () => 'conta-teste', fetchFn), fetchFn };
}

let ui: ReactTestRenderer;
async function montar(element: ReactElement) {
  await act(async () => { ui = TestRenderer.create(element); });
}
async function tocar(label: string | RegExp, ultimo = false) {
  const botoes = ui.root.findAll((node) => String(node.type) === 'Pressable');
  const relevantes = botoes.filter((node) => node.findAll((child) => String(child.type) === 'Text').some(({ props }) =>
    typeof label === 'string' ? props.children === label : label.test(String(props.children))));
  const botao = ultimo ? relevantes.at(-1) : relevantes[0];
  expect(botao?.props.disabled).not.toBe(true);
  await act(async () => { botao?.props.onPress(); });
  expect(botao).toBeDefined();
}
async function digitar(label: string, valor: string) {
  const input = ui.root.find((node) => String(node.type) === 'TextInput' && node.props.accessibilityLabel === label);
  await act(async () => { input.props.onChangeText(valor); });
}
function textoVisivel(texto: string) {
  return ui.root.findAll((node) => String(node.type) === 'Text').some(({ props }) =>
    (Array.isArray(props.children) ? props.children.join('') : props.children) === texto);
}
function montarConta() {
  let email: string | null = 'aluno@example.test';
  let listener: (() => void) | undefined;
  const conta = {
    get email() { return email; },
    subscribe: (notify: () => void) => { listener = notify; return () => { listener = undefined; }; },
  };
  return { conta, trocar: (novo: string | null) => { email = novo; listener?.(); } };
}

function PlanoNaTela({ deps, abrirFicha }: { deps: PlanoControllerDependencies; abrirFicha: (id: string) => void }) {
  const { plano, diasConectados, isLoading, onSelectDia } = usePlanoController(deps);
  return <PlanoSemanalCard plano={plano} diasConectados={diasConectados} treinos={[]} isLoading={isLoading}
    onSelectDia={onSelectDia} onAbrirFichaPlanejada={abrirFicha} />;
}

afterEach(async () => { await act(async () => { ui?.unmount(); }); });

describe('Fichas conectadas no app', () => {
  it('permite ao personal sugerir uma substituta somente para o dia escolhido', async () => {
    const disponivel = { ...ficha, id: 'substituta', nome: 'Treino B' };
    const { api, fetchFn } = rede((path, body) => {
      if (path === '/vinculos-publicaveis') return json([{ id: ficha.vinculoId, aluno, emailAluno: 'rafa@example.test' }]);
      if (path === '/vinculos/vinculo-1') return json([{ ...ficha, retiradaEm: inicio }, disponivel]);
      if (path === '/propostas-plano/substituicoes') {
        expect(body).toEqual({ id: expect.any(String), vinculoId: ficha.vinculoId, substituiPrescricaoId: ficha.id,
          dias: [{ dia: 'seg', prescricaoId: disponivel.id }] });
        return json({ id: 'sugestao' });
      }
      throw new Error(path);
    });
    await montar(<PublicarPrescricao api={api} />);
    await tocar('Publicar ficha');
    await tocar('Rafa · rafa@example.test');
    await tocar('Sugerir ficha substituta');
    await tocar('treinos.plano.dia.seg');
    expect(textoVisivel('Descanso')).toBe(false);
    await tocar('Treino B');
    await tocar('Enviar sugestão de troca');
    expect(textoVisivel('Proposta enviada ao aluno.')).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it('confirma a sugestão do dia pendente no plano local', async () => {
    const hoje = diaSemanaHoje();
    const outroDia = hoje === 'seg' ? 'ter' : 'seg';
    const retirado = { ...ficha, retiradaEm: inicio, estadoRev: 1 };
    const disponivel = { ...ficha, id: 'substituta', nome: 'Treino B' };
    const proposto = { dia: hoje, prescricaoId: disponivel.id, nome: disponivel.nome };
    const sugestao = { id: 'sugestao', vinculoId: ficha.vinculoId, nomePersonal: ficha.autor.nome,
      enviadaEm: inicio, substituiPrescricaoId: ficha.id, dias: [proposto] };
    const { api } = rede((path, body) => {
      if (!path) return json([retirado, disponivel]);
      if (path === '/propostas-plano/substituicoes') return json([sugestao, { ...sugestao, id: 'de-outro-dia', dias: [{ ...proposto, dia: outroDia, nome: 'Outro dia' }] }]);
      if (path === '/propostas-plano/sugestao/aplicar') {
        expect(body).toEqual({ dia: hoje });
        return json({ ...proposto, substituiPrescricaoId: ficha.id });
      }
      throw new Error(path);
    });
    const db = createTestDatabase();
    const conta = () => aluno.id;
    const plano = new SQLitePlanoSemanalRepository(db, conta);
    const propostas = new PropostasPlano(conta, () => api, plano);
    const prescricoes = new PrescricoesOffline(new SQLitePrescricoesLocais(db), conta, () => api);
    await plano.aplicarDia(aluno.id, { dia: hoje, prescricaoId: ficha.id, nome: ficha.nome });
    const fechar = vi.fn();
    await montar(<SubstituirFichaPlanejada dia={hoje} fichaOriginal={ficha} treinosLocais={[]}
      acoes={{ propostas, fichas: () => prescricoes.recebidas(), porTreinoLocal: plano.substituirPorTreinoLocal.bind(plano) }} onClose={fechar} />);
    expect(textoVisivel('Confirmar sugestão · Outro dia · Marina')).toBe(false);
    expect(textoVisivel('Treino A · Marina')).toBe(false);
    await tocar('Confirmar sugestão · Treino B · Marina');
    expect(await plano.getDiasConectados()).toEqual({ [hoje]: proposto });
    expect(fechar).toHaveBeenCalledOnce();
  });

  it('envia ao aluno sete dias a partir das fichas do vínculo', async () => {
    const { api } = rede((path, body) => {
      if (path === '/vinculos-publicaveis') return json([{ id: ficha.vinculoId, aluno, emailAluno: 'rafa@example.test' }]);
      if (path === '/vinculos/vinculo-1') return json([ficha]);
      if (path === '/propostas-plano') {
        expect(body).toEqual({ id: expect.any(String), vinculoId: ficha.vinculoId, dias: DIAS_SEMANA.map((dia) => ({
          dia, prescricaoId: dia === 'seg' ? ficha.id : null,
        })) });
        return json({ id: 'proposta' });
      }
      throw new Error(path);
    });
    await montar(<PublicarPrescricao api={api} />);
    await tocar('Publicar ficha');
    await tocar('Rafa · rafa@example.test');
    await tocar('Propor plano semanal');
    await tocar('treinos.plano.dia.seg · Descanso');
    await tocar('Treino A');
    await tocar('Enviar proposta semanal');
    expect(textoVisivel('Proposta enviada ao aluno.')).toBe(true);
  });

  it('aplica a escolha entre personais no SQLite e preserva os demais dias', async () => {
    const { conta } = montarConta();
    const hoje = diaSemanaHoje();
    const outroDia = hoje === 'ter' ? 'qua' : 'ter';
    const recebidas = [ficha, { ...ficha, id: 'ficha-2', nome: 'Treino B', autor: { id: 'outro', nome: 'João' } }]
      .map((item, i) => ({ id: `proposta-${i}`, vinculoId: item.vinculoId, nomePersonal: item.autor.nome, enviadaEm: inicio,
        dias: [hoje, ...DIAS_SEMANA.filter((dia) => dia !== hoje)]
          .map((dia) => ({ dia, nome: dia === hoje ? item.nome : null, prescricaoId: dia === hoje ? item.id : null })),
      }));
    let desatualizada = false;
    const { api, fetchFn } = rede((path, body) => {
      if (path === '/propostas-plano/recebidas') return json(recebidas);
      if (path === '/propostas-plano/proposta-0/aplicar') {
        expect(body).toEqual({ dia: hoje });
        return desatualizada ? json({ statusCode: 409 }, 409) : json(recebidas[0].dias[0]);
      }
      if (path === '/propostas-plano/proposta-1/aplicar') {
        expect(body).toEqual({ dia: hoje });
        return json(recebidas[1].dias[0]);
      }
      throw new Error(path);
    });
    const db = createTestDatabase();
    const contaAtual = () => conta.email;
    const plano = new SQLitePlanoSemanalRepository(db, contaAtual);
    const propostas = new PropostasPlano(contaAtual, () => api, plano);
    const planoDeps = {
      getPlanoSemanal: new GetPlanoSemanalUseCase(plano),
      setDiaPlano: new SetDiaPlanoUseCase(plano),
      getDiasConectados: () => plano.getDiasConectados(),
      acompanharDiasConectados: (ouvinte: () => void) => plano.acompanharAplicacoes(ouvinte),
    };
    const abrirFicha = vi.fn();
    const descanso = { dia: outroDia, prescricaoId: null, nome: null } as const;
    await plano.aplicarDia(conta.email!, descanso);
    await montar(<>
      <PrescricoesRecebidas api={api} conta={conta} propostas={propostas} />
      <PlanoNaTela deps={planoDeps} abrirFicha={abrirFicha} />
    </>);
    await tocar('Semana sugerida');
    expect(textoVisivel('Marina')).toBe(true);
    expect(textoVisivel('João')).toBe(true);
    await tocar(`Aplicar · treinos.plano.dia.${hoje} · Treino A`);
    expect(await plano.getDiasConectados()).toEqual({ [hoje]: recebidas[0].dias[0], [outroDia]: descanso });
    expect(textoVisivel('Treino A')).toBe(true);
    await tocar(`Aplicar · treinos.plano.dia.${hoje} · Treino B`);
    expect(textoVisivel('Dia aplicado ao plano semanal.')).toBe(true);
    expect(await plano.getDiasConectados()).toEqual({ [hoje]: recebidas[1].dias[0], [outroDia]: descanso });
    expect(textoVisivel('Treino A')).toBe(false);
    expect(textoVisivel('Treino B')).toBe(true);

    desatualizada = true;
    await tocar(`Aplicar · treinos.plano.dia.${hoje} · Treino A`);
    expect(textoVisivel('A ficha está indisponível ou o personal enviou outra proposta. Atualize a lista.')).toBe(true);
    expect(await plano.getDiasConectados()).toEqual({ [hoje]: recebidas[1].dias[0], [outroDia]: descanso });
    await tocar('Voltar');
    await tocar('treinos.plano.abrirFichaHoje');
    expect(abrirFicha).toHaveBeenCalledExactlyOnceWith('ficha-2');
    expect(fetchFn).toHaveBeenCalledTimes(4);
  });

  it('exibe instruções e solicita a mídia da versão somente quando o aluno abre o exercício', async () => {
    const atual = { ...ficha, exercicios: [{ ...ficha.exercicios[0], proprio: true, instrucoes: 'Apoie as costas.', temMidia: true }] };
    const caminhoMidia = '/ficha-1/versoes/1/exercicios/supino/midia';
    const { api, fetchFn } = rede((path) => {
      if (path === '') return json([atual]);
      if (path === '/ficha-1') return json(atual);
      if (path === '/ficha-1/sessoes') return json([]);
      if (path === caminhoMidia) return json({ url: 'https://example.test/supino.mp4' });
      throw new Error(path);
    });
    const { conta } = montarConta();
    await montar(<PrescricoesRecebidas api={api} conta={conta} />);
    await tocar('Fichas recebidas');
    await tocar('Treino A');
    expect(textoVisivel('Apoie as costas.')).toBe(true);
    expect(fetchFn.mock.calls.some(([url]) => String(url).endsWith(caminhoMidia))).toBe(false);
    await tocar('Abrir mídia · Supino');
    const viewer = ui.root.find((node) => String(node.type) === 'ExerciseMediaViewer');
    expect(viewer.props.mediaOnline).toBe('https://example.test/supino.mp4');
  });

  it('copia uma ficha própria e publica recomendações ajustadas sem escrever no modelo', async () => {
    const origem = [{ ...ficha.exercicios[0], recomendacao: { series: 3, repeticoes: 8, cargaKg: 10 } }];
    const { api } = rede((path, body) => {
      if (path === '/vinculos-publicaveis') return json([{ id: ficha.vinculoId, aluno, emailAluno: 'rafa@example.test' }]);
      if (path === '/vinculos/vinculo-1') return json([]);
      if (path === '' && body) {
        expect(body).toMatchObject({ nome: 'Modelo de força', exercicioIds: ['supino'], recomendacoes: [
          { exercicioId: 'supino', series: 3, repeticoes: 8, cargaKg: 12.5 },
        ] });
        return json(ficha);
      }
      throw new Error(path);
    });
    await montar(<PublicarPrescricao api={api} modelos={{
      listar: async () => [{ id: 'modelo', nome: 'Modelo de força' }], carregar: async () => origem,
    }} />);
    await tocar('Publicar ficha');
    await tocar('Rafa · rafa@example.test');
    await tocar('Usar ficha própria como modelo');
    await tocar('Modelo de força');
    await tocar('Ajustar recomendações · Supino');
    await digitar('Supino · Carga (kg, opcional)', '12,5');
    await tocar('Publicar ficha', true);
    expect(textoVisivel('Ficha publicada para o aluno.')).toBe(true);
    expect(origem[0].recomendacao.cargaKg).toBe(10);
  });

  it('publica uma versão a partir da ficha existente e pede confirmação antes de retirar', async () => {
    let publicada = ficha;
    const { api, fetchFn } = rede((path, body) => {
      if (path === '/vinculos-publicaveis') return json([{ id: ficha.vinculoId, aluno, emailAluno: 'rafa@example.test' }]);
      if (path === '/vinculos/vinculo-1') return json([publicada]);
      if (path === '/ficha-1/versoes') {
        expect(body).toEqual({ versaoBase: 1, nome: 'Treino revisado', exercicioIds: ['supino'] });
        publicada = { ...ficha, nome: 'Treino revisado', versao: 2 };
        return json(publicada);
      }
      if (path === '/ficha-1/retirar') {
        publicada = { ...publicada, retiradaEm: inicio };
        return json(publicada);
      }
      throw new Error(path);
    });
    await montar(<PublicarPrescricao api={api} />);
    await tocar('Publicar ficha');
    await tocar('Rafa · rafa@example.test');
    await tocar('Editar ficha publicada');
    await digitar('Nome da ficha', 'Treino revisado');
    await tocar('Publicar nova versão');
    await tocar('Publicar assim mesmo');
    expect(textoVisivel('Nova versão publicada para o aluno.')).toBe(true);
    await tocar('Retirar ficha');
    expect(fetchFn.mock.calls.some(([url]) => String(url).endsWith('/retirar'))).toBe(false);
    await tocar('Retirar ficha');
    expect(textoVisivel('Ficha retirada')).toBe(true);
  });

  it('registra no aparelho sem internet e atualiza a confirmação após sincronizar', async () => {
    let conectada = true;
    const { api } = rede((path, body) => {
      if (!conectada) return json({}, 503);
      if (path === '') return json([ficha]);
      if (path === '/ficha-1/sessoes/sincronizar') return json({ ...(body as object), ficha });
      throw new Error(path);
    });
    const locais = new SQLitePrescricoesLocais(createTestDatabase());
    const offline = new PrescricoesOffline(locais, () => aluno.id, () => api, () => Date.parse(inicio));
    const { conta } = montarConta();
    await montar(<PrescricoesRecebidas api={offline} conta={conta} />);
    await tocar('Fichas recebidas');
    conectada = false;
    await tocar('Treino A');
    await tocar('Iniciar sessão');
    await digitar('Supino · 1 · Repetições', '8');
    await tocar('Registrar sessão');
    expect(textoVisivel('Sessão salva no aparelho. A sincronização será retomada quando houver conexão.')).toBe(true);
    await act(async () => { await offline.sincronizar(); });

    conectada = true;
    await act(async () => { await offline.sincronizar(); });
    expect(textoVisivel('Sessão registrada.')).toBe(true);
  });

  it('seleciona um aluno e exercícios e repete a publicação com a mesma identidade após falha', async () => {
    const publicacoes: unknown[] = [];
    const { api } = rede((path, body) => {
      if (path === '/vinculos-publicaveis') return json([{ id: ficha.vinculoId, aluno, emailAluno: 'rafa@example.test' }]);
      if (path === '/vinculos/vinculo-1') return json(publicacoes.length >= 2 ? [ficha] : []);
      if (path.startsWith('/catalogo?')) return json([
        ...ficha.exercicios, { id: 'remada', nome: 'Remada', tipo: 'reps_load' },
      ]);
      if (path === '' && body) {
        publicacoes.push(body);
        return publicacoes.length === 1 ? json({}, 503) : json(ficha);
      }
      throw new Error(path);
    });
    await montar(<PublicarPrescricao api={api} />);
    await tocar('Publicar ficha');
    await tocar('Rafa · rafa@example.test');
    await digitar('Nome da ficha', 'Treino A');
    await digitar('Nome do exercício', 'su pino');
    await tocar('Buscar no catálogo');
    await tocar('Adicionar · Remada');
    await tocar('Adicionar · Supino');
    await tocar('Remover · Remada');
    await tocar('Publicar ficha', true);
    await tocar('Publicar assim mesmo');
    expect(textoVisivel('Não foi possível publicar a ficha. Confira a conexão e se o vínculo continua ativo.')).toBe(true);
    await tocar('Publicar ficha', true);
    await tocar('Publicar assim mesmo');
    expect(publicacoes).toEqual([
      { id: expect.stringMatching(/^[\da-f-]{36}$/), nome: 'Treino A', vinculoId: ficha.vinculoId, exercicioIds: ['supino'] },
      publicacoes[0],
    ]);
    expect(textoVisivel('Ficha publicada para o aluno.')).toBe(true);
    expect(textoVisivel('Personal · Marina')).toBe(true);
  });

  it('abre a ficha, registra a partir da versão devolvida ao iniciar e consulta o histórico', async () => {
    const gravacoes: unknown[] = [];
    let salva: SessaoPrescritaRecebida | undefined;
    const { api } = rede((path, body) => {
      if (path === '') return json([ficha]);
      if (path === '/ficha-1') return json(ficha);
      if (path === '/ficha-1/sessoes' && body) return json(sessao);
      if (path === '/ficha-1/sessoes') return json(salva ? [salva] : []);
      if (path === '/sessoes/sessao-1/concluir') {
        gravacoes.push(body);
        if (gravacoes.length === 1) return json({}, 503);
        salva = { ...sessao, concluidaEm: inicio, ...(body as Pick<SessaoPrescritaRecebida, 'registros'>) };
        return json(salva);
      }
      throw new Error(path);
    });
    const { conta } = montarConta();
    await montar(<PrescricoesRecebidas api={api} conta={conta} />);
    await tocar('Fichas recebidas');
    await tocar('Treino A');
    expect(textoVisivel('Versão 1')).toBe(true);
    await tocar('Iniciar sessão');
    expect(textoVisivel('Versão 2')).toBe(true);
    expect(textoVisivel('Supino')).toBe(false);
    await tocar('Registrar sessão');
    expect(textoVisivel('Confira os valores preenchidos e registre pelo menos uma série.')).toBe(true);
    await digitar('Agachamento · 1 · Repetições', '8');
    await digitar('Agachamento · 1 · Carga (kg, opcional)', '10,5');
    await digitar('Prancha · 1 · Duração (s)', '90000');
    await tocar('Registrar sessão');
    expect(gravacoes).toHaveLength(0);
    await digitar('Prancha · 1 · Duração (s)', '35');
    await tocar('Adicionar série');
    await digitar('Agachamento · 2 · Repetições', '5');
    await digitar('Flexão · 1 · Repetições', '11');
    await tocar('Registrar sessão');
    expect(textoVisivel('Não foi possível registrar a sessão. Confira a conexão e tente novamente.')).toBe(true);
    await tocar('Registrar sessão');
    expect(gravacoes[0]).toEqual({ registros: [
      { exercicioId: 'agachar', repeticoes: 8, cargaKg: 10.5 },
      { exercicioId: 'agachar', repeticoes: 5 },
      { exercicioId: 'prancha', duracaoSegundos: 35 },
      { exercicioId: 'flexao', repeticoes: 11 },
    ] });
    expect(gravacoes[1]).toEqual(gravacoes[0]);
    expect(textoVisivel('Sessão registrada.')).toBe(true);
    await tocar('Voltar para ficha');
    expect(textoVisivel('Histórico desta ficha')).toBe(true);
    await tocar(/ · Versão 2$/);
    expect(textoVisivel('35 s')).toBe(true);
  });

  it('retoma uma sessão que já estava em andamento e esvazia a interface ao trocar de conta', async () => {
    const { api } = rede((path) => {
      if (path === '') return json([ficha]);
      if (path === '/ficha-1') return json(ficha);
      if (path === '/ficha-1/sessoes') return json([sessao]);
      throw new Error(path);
    });
    const { conta, trocar } = montarConta();
    await montar(<PrescricoesRecebidas api={api} conta={conta} />);
    await tocar('Fichas recebidas');
    await tocar('Treino A');
    await tocar('Retomar sessão');
    expect(textoVisivel('Sessão em andamento')).toBe(true);
    await act(async () => trocar(null));
    expect(textoVisivel('Sessão em andamento')).toBe(false);
    expect(textoVisivel('Fichas recebidas')).toBe(false);
    await act(async () => trocar('outra@example.test'));
    expect(textoVisivel('Fichas recebidas')).toBe(true);
    expect(textoVisivel('Treino A atualizado')).toBe(false);
  });

  it('permite repetir uma consulta indisponível sem expor os dados da tentativa anterior', async () => {
    let falhar = true;
    const { api } = rede(() => {
      if (falhar) {
        falhar = false;
        return json({}, 401);
      }
      return json([]);
    });
    await montar(<PrescricoesRecebidas api={api} conta={montarConta().conta} />);
    await tocar('Fichas recebidas');
    expect(textoVisivel('Não foi possível consultar agora. Confira a conexão e tente novamente.')).toBe(true);
    await tocar('Tentar novamente');
    expect(textoVisivel('Você ainda não recebeu fichas.')).toBe(true);
  });

  it('repete o início com a mesma identidade e consulta a sessão iniciada por outro dispositivo', async () => {
    const inicios: unknown[] = [];
    const { api } = rede((path, body) => {
      if (path === '') return json([ficha]);
      if (path === '/ficha-1') return json(ficha);
      if (path === '/ficha-1/sessoes' && body) {
        inicios.push(body);
        return json({}, inicios.length === 1 ? 503 : 409);
      }
      if (path === '/ficha-1/sessoes') return json(inicios.length === 2 ? [sessao] : []);
      throw new Error(path);
    });
    await montar(<PrescricoesRecebidas api={api} conta={montarConta().conta} />);
    await tocar('Fichas recebidas');
    await tocar('Treino A');
    await tocar('Iniciar sessão');
    expect(textoVisivel('Não foi possível consultar agora. Confira a conexão e tente novamente.')).toBe(true);
    await tocar('Iniciar sessão');
    expect(inicios).toEqual([{ id: expect.stringMatching(/^[\da-f-]{36}$/) }, inicios[0]]);
    await tocar('Retomar sessão');
    expect(textoVisivel('Versão 2')).toBe(true);
  });
});
