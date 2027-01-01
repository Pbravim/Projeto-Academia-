import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AvaliacaoTreinoIaApi } from '../../infrastructure/ia-treino/AvaliacaoTreinoIaApi';
import { GeracaoTreinoIaApi } from '../../infrastructure/ia-treino/GeracaoTreinoIaApi';

import { avaliacaoIaText } from './avaliacaoIaText';
import { AvaliarTreinoIa } from './AvaliarTreinoIa';
import { geracaoIaText } from './geracaoIaText';
import { GerarTreinoIa } from './GerarTreinoIa';

/** #296: pedido grande demais (422) e limite de pedidos por minuto (429) têm texto próprio. */
const idioma = vi.hoisted(() => ({ atual: 'pt-BR' as 'pt-BR' | 'en-US' }));
const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (styles: unknown) => styles }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../shared/i18n', () => ({ useLocale: () => idioma.atual, useT: () => (chave: string) => chave }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));

const base = 'https://example.test/api/v1';
const token = async () => 'token';
const grandeDemais = () => Response.json({ statusCode: 422, code: 'IA_PEDIDO_GRANDE_DEMAIS', message: 'x' }, { status: 422 });
/** O limite de pedidos não manda código próprio. */
const limite = () => Response.json({ statusCode: 429, message: 'ThrottlerException: Too Many Requests' }, { status: 429 });

let ui: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => ui?.unmount());
  ui = undefined;
  idioma.atual = 'pt-BR';
});

const conteudo = (props: { children?: unknown }) => [props.children].flat().join('');
const botoes = () => ui!.root.findAll((node) => String(node.type) === 'Pressable');
const botao = (rotulo: string) => botoes().find((node) =>
  node.findAll((filho) => String(filho.type) === 'Text').some(({ props }) => conteudo(props) === rotulo));
const alertas = () => ui!.root.findAll((node) => String(node.type) === 'Text' && node.props.accessibilityRole === 'alert').map(({ props }) => conteudo(props));
const tocar = async (rotulo: string) => { await act(async () => { await botao(rotulo)!.props.onPress(); }); };
const digitar = async (rotulo: string, valor: string) => {
  const campo = ui!.root.findAll((node) => String(node.type) === 'TextInput' && node.props.accessibilityLabel === rotulo)[0];
  await act(async () => { campo.props.onChangeText(valor); });
};

function servidor(recusa: () => Response) {
  const pedidos: string[] = [];
  const fetchFn = vi.fn<typeof fetch>(async (_url, opcoes) => {
    if (opcoes?.method !== 'POST') return Response.json([]);
    pedidos.push((JSON.parse(String(opcoes.body)) as { id: string }).id);
    return recusa();
  });
  return { fetchFn, pedidos };
}

const telas = {
  geracao: (fetchFn: typeof fetch) => {
    const texto = geracaoIaText[idioma.atual];
    return {
      texto: { ...texto, pedir: texto.gerar },
      elemento: <GerarTreinoIa ia={new GeracaoTreinoIaApi(base, token, fetchFn)} vinculoId="v1" aberto abrir={() => {}}
        editor={{} as never} enviarPlano={async () => {}} />,
    };
  },
  avaliacao: (fetchFn: typeof fetch) => {
    const texto = avaliacaoIaText[idioma.atual];
    return {
      texto: { ...texto, pedir: texto.avaliar },
      elemento: <AvaliarTreinoIa ia={new AvaliacaoTreinoIaApi(base, token, fetchFn)} vinculoId="v1" aberto abrir={() => {}} aoAlterarFicha={() => {}} />,
    };
  },
};

const esperado = {
  'pt-BR': { grande: /dados demais.*de uma vez/, aguardar: /cerca de um minuto/, repetir: /tente novamente|tentar novamente|conexão/i },
  'en-US': { grande: /too much data.*at once/, aguardar: /about a minute/, repetir: /try again|connection/i },
};

describe.each(['geracao', 'avaliacao'] as const)('%s com IA: recusas de limite', (tela) => {
  describe.each(['pt-BR', 'en-US'] as const)('%s', (locale) => {
    async function pedir(recusa: () => Response) {
      idioma.atual = locale;
      const mundo = servidor(recusa);
      const { texto, elemento } = telas[tela](mundo.fetchFn);
      await act(async () => { ui = TestRenderer.create(elemento); });
      await tocar(texto.pedir);
      return { ...mundo, texto };
    }

    it('422: diz que há dados demais e não oferece repetir', async () => {
      const { texto, pedidos } = await pedir(grandeDemais);

      expect(alertas()).toHaveLength(1);
      expect(alertas()[0]).toMatch(esperado[locale].grande);
      expect(alertas()[0]).not.toMatch(esperado[locale].repetir);
      expect(botao(texto.tentar)).toBeUndefined();
      expect(botao(texto.pedir)!.props.disabled).toBe(false);
      expect(pedidos).toHaveLength(1);
    });

    it('422: o envio continua disponível com o rótulo normal, e o que dá certo limpa a mensagem', async () => {
      // Retirar uma ficha não mexe no formulário: a mesma tela precisa deixar enviar de novo.
      let recusado = false;
      const { texto, pedidos } = await pedir(() => {
        if (recusado) return Response.json({ estado: 'perguntas', perguntas: ['Qual é o objetivo?'] });
        recusado = true;
        return grandeDemais();
      });
      expect(botao(texto.tentar)).toBeUndefined();
      expect(botao(texto.pedir)!.props.disabled).toBe(false);

      await tocar(texto.pedir);

      expect(pedidos).toHaveLength(2);
      expect(alertas()).toEqual([]);
      expect(botao(texto.enviarRespostas)).toBeDefined();
    });

    it('422: mudar o pedido limpa a mensagem', async () => {
      const { texto } = await pedir(grandeDemais);

      await digitar(texto.orientacoes, 'Mais curto');

      expect(alertas()).toEqual([]);
      expect(botao(texto.pedir)!.props.disabled).toBe(false);
    });

    it('429: manda aguardar cerca de um minuto e a nova tentativa é o mesmo pedido', async () => {
      const { texto, pedidos } = await pedir(limite);

      expect(alertas()).toHaveLength(1);
      expect(alertas()[0]).toMatch(esperado[locale].aguardar);
      await tocar(texto.tentar);
      expect(pedidos).toHaveLength(2);
      expect(pedidos[1]).toBe(pedidos[0]);
    });
  });
});
