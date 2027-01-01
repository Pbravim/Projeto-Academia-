import { TEMPO_LIMITE_IA_MS } from './geracao-treino-ia.service';

/** Como falar com o provedor de IA. Qualquer um que aceite "chat completions" no formato da OpenAI serve. */
export interface ConfiguracaoProvedorIa {
  /** Endereço completo da rota, já com `/chat/completions`. */
  url: string;
  modelo: string;
  chave: string;
  /** Prazo da operação inteira, com a nova tentativa incluída. */
  tempoLimiteMs: number;
  /** Ausente: vale o padrão do provedor. */
  maximoTokens?: number;
  /** Ausente: vale o padrão do provedor. */
  esforcoRaciocinio?: string;
}

export type LeituraConfiguracaoIa =
  | { estado: 'ausente' }
  | { estado: 'invalida'; problemas: string[] }
  | { estado: 'completa'; configuracao: ConfiguracaoProvedorIa };

/** A aplicação desiste em `TEMPO_LIMITE_IA_MS`; o adaptador cancela antes, para não deixar o pedido correndo. */
const TEMPO_LIMITE_MAXIMO_MS = TEMPO_LIMITE_IA_MS - 5_000;
const TEMPO_LIMITE_PADRAO_MS = TEMPO_LIMITE_IA_MS - 10_000;
const MAXIMO_TOKENS = 1_000_000;
const HOST_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;

const emTeste = (ambiente: NodeJS.ProcessEnv) => ambiente.NODE_ENV === 'test' || ambiente.JEST_WORKER_ID !== undefined;

/** Há variável `IA_TREINO_*` preenchida que o ambiente de teste faz ignorar: quem subiu a API precisa saber. */
export function configuracaoIaIgnoradaEmTeste(ambiente: NodeJS.ProcessEnv): boolean {
  return emTeste(ambiente) && Object.entries(ambiente).some(([nome, valor]) => nome.startsWith('IA_TREINO_') && Boolean(valor?.trim()));
}

/** HTTPS sempre; HTTP só para um servidor nesta máquina, fora de produção. */
function rotaDoProvedor(texto: string, producao: boolean): string | null {
  if (!URL.canParse(texto)) return null;
  const url = new URL(texto);
  const seguro = url.protocol === 'https:' || (url.protocol === 'http:' && !producao && HOST_LOCAL.test(url.hostname));
  if (!seguro || url.username || url.password || url.search || url.hash) return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}/chat/completions`;
}

/** Inteiro entre `minimo` e `maximo`; `null` quando o texto não serve. */
function inteiro(texto: string, minimo: number, maximo: number): number | null {
  const valor = /^\d+$/.test(texto) ? Number(texto) : NaN;
  return valor >= minimo && valor <= maximo ? valor : null;
}

/**
 * Lê `IA_TREINO_*`. Endereço, modelo e chave são obrigatórios; faltando um, ou com valor ilegível, a
 * IA fica indisponível (503) e o resto da API sobe normalmente. Os problemas citam só o NOME da
 * variável: o valor pode ser a chave colada no lugar errado.
 *
 * Nos testes nunca há provedor: um `.env` local preenchido não pode fazer a suíte mandar dados para
 * fora. O `JEST_WORKER_ID` cobre o shell que já traz outro `NODE_ENV`, que o jest não troca.
 */
export function configuracaoIaDoAmbiente(ambiente: NodeJS.ProcessEnv): LeituraConfiguracaoIa {
  const ler = (nome: string) => ambiente[nome]?.trim() ?? '';
  const endereco = ler('IA_TREINO_API_URL');
  const chave = ler('IA_TREINO_API_KEY');
  const modelo = ler('IA_TREINO_MODELO');
  if (emTeste(ambiente) || (!endereco && !chave && !modelo)) return { estado: 'ausente' };

  const problemas: string[] = [];
  const url = rotaDoProvedor(endereco, ambiente.NODE_ENV === 'production');
  if (!url) problemas.push('IA_TREINO_API_URL deve ser o endereço base HTTPS do provedor, sem credenciais nem consulta');
  // Caractere inválido em cabeçalho faria o fetch lançar um erro que MOSTRA a chave.
  if (!/^[\x21-\x7e]+$/.test(chave)) problemas.push('IA_TREINO_API_KEY está ausente ou tem espaço ou caractere inválido');
  if (!modelo) problemas.push('IA_TREINO_MODELO está ausente');

  const tempoLimiteMs = inteiro(ler('IA_TREINO_TEMPO_LIMITE_MS') || String(TEMPO_LIMITE_PADRAO_MS), 1_000, TEMPO_LIMITE_MAXIMO_MS);
  if (tempoLimiteMs === null) problemas.push(`IA_TREINO_TEMPO_LIMITE_MS deve ser um inteiro de 1000 a ${TEMPO_LIMITE_MAXIMO_MS}`);
  const tokens = ler('IA_TREINO_MAXIMO_TOKENS');
  const maximoTokens = tokens ? inteiro(tokens, 1, MAXIMO_TOKENS) : undefined;
  if (maximoTokens === null) problemas.push(`IA_TREINO_MAXIMO_TOKENS deve ser um inteiro de 1 a ${MAXIMO_TOKENS}`);
  const esforcoRaciocinio = ler('IA_TREINO_ESFORCO_RACIOCINIO');
  if (!/^[a-z]{0,20}$/.test(esforcoRaciocinio)) problemas.push('IA_TREINO_ESFORCO_RACIOCINIO deve ser uma palavra em minúsculas, como none ou low');

  if (!url || tempoLimiteMs === null || maximoTokens === null || problemas.length) return { estado: 'invalida', problemas };
  return {
    estado: 'completa',
    configuracao: {
      url, modelo, chave, tempoLimiteMs,
      ...(maximoTokens === undefined ? {} : { maximoTokens }), ...(esforcoRaciocinio ? { esforcoRaciocinio } : {}),
    },
  };
}
