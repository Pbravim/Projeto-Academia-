import type { IncomingMessage, ServerResponse } from 'node:http';
import { isIP } from 'node:net';

import { PayloadTooLargeException } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { buildValidationPipe } from './validation';

/**
 * Configuração do processo HTTP lida do ambiente. Toda variável ausente mantém o comportamento
 * mais fechado (sem CORS, sem confiar em proxy), e valor ilegível derruba a subida: ignorá-lo em
 * silêncio deixaria o painel bloqueado ou o limite por IP errado sem ninguém perceber.
 */

function itens(valor: string): string[] {
  return valor.split(',').map((item) => item.trim()).filter(Boolean);
}

function ehOrigem(valor: string): boolean {
  if (!URL.canParse(valor)) return false;
  const { protocol, origin } = new URL(valor);
  return (protocol === 'https:' || protocol === 'http:') && origin === valor;
}

/** Origens do navegador que podem chamar a API; `null` = nenhum CORS. `*` é recusado de propósito. */
export function origensCorsDoAmbiente(valor: string | undefined): string[] | null {
  if (!valor?.trim()) return null;
  const origens = itens(valor);
  const invalida = origens.find((origem) => !ehOrigem(origem));
  if (invalida !== undefined || !origens.length) {
    throw new Error(`CORS_ORIGINS deve listar origens exatas separadas por vírgula, sem barra final, como https://painel.exemplo.com (recebido: "${invalida ?? valor}").`);
  }
  return origens;
}

const REDES_NOMEADAS = new Set(['loopback', 'linklocal', 'uniquelocal']);

function ehRede(valor: string): boolean {
  if (REDES_NOMEADAS.has(valor)) return true;
  const [ip, prefixo, ...resto] = valor.split('/');
  const versao = isIP(ip);
  if (!versao || resto.length) return false;
  return prefixo === undefined || (/^\d+$/.test(prefixo) && Number(prefixo) <= (versao === 4 ? 32 : 128));
}

/**
 * Em quem confiar para ler o `X-Forwarded-For`: número de saltos ou lista de IPs/redes; `null` =
 * ninguém. `true` é recusado: confiaria no que o próprio cliente escreve, e o limite por IP sumiria.
 */
export function trustProxyDoAmbiente(valor: string | undefined): number | string[] | null {
  const texto = valor?.trim();
  if (!texto) return null;
  if (/^\d+$/.test(texto)) return Number(texto);
  const redes = itens(texto);
  if (!redes.length || !redes.every(ehRede)) {
    throw new Error(`TRUST_PROXY deve ser o número de proxies à frente da API ou uma lista de IPs/redes separados por vírgula (recebido: "${texto}").`);
  }
  return redes;
}

const PARECE_EXEMPLO = /secret|segredo|troque|change|example|exemplo|password|senha/i;

function problemaNoSegredo(segredo: string | undefined): string | null {
  if (!segredo) return 'não está definida';
  if (segredo.length < 32) return 'precisa de pelo menos 32 caracteres';
  // Um valor sorteado de 32+ caracteres, mesmo em hexadecimal, usa bem mais que 8 símbolos distintos.
  if (PARECE_EXEMPLO.test(segredo) || new Set(segredo).size < 8) return 'tem valor de exemplo; gere um valor aleatório';
  return null;
}

/**
 * Confere o obrigatório antes de subir em produção (`NODE_ENV=production`, já definido na imagem) e
 * lista todos os problemas de uma vez, sem mostrar valores. Fora de produção não exige nada.
 */
export function validarAmbienteDeProducao(ambiente: NodeJS.ProcessEnv): void {
  if (ambiente.NODE_ENV !== 'production') return;
  const problemas: string[] = [];
  if (!/^postgres(ql)?:\/\//.test(ambiente.DATABASE_URL ?? '')) problemas.push('DATABASE_URL deve ser a URL de um Postgres (postgresql://...)');
  const segredo = problemaNoSegredo(ambiente.JWT_ACCESS_SECRET);
  if (segredo) problemas.push(`JWT_ACCESS_SECRET ${segredo}`);
  if (ambiente.EMAIL_CAPTURA_LOCAL_URL?.trim()) problemas.push('EMAIL_CAPTURA_LOCAL_URL é só para testes locais: remova');
  if (problemas.length) {
    throw new Error(`Configuração de produção inválida (ver docs/producao.md):\n- ${problemas.join('\n- ')}`);
  }
}

const PREFIXO = 'api/v1';
/** O app divide o backup em lotes de até 200 KB (`lotesDoPush`); a folga é para o que não se divide e para versões antigas. */
const LIMITE_CORPO_SYNC = '5mb';
const LIMITE_CORPO_PADRAO = '100kb';
const ROTA_SYNC = new RegExp(`^/${PREFIXO}/sync/?(\\?|$)`, 'i');

function ehJsonDoSync(req: IncomingMessage): boolean {
  return ROTA_SYNC.test(req.url ?? '') && /^application\/json\s*(;|$)/i.test(req.headers['content-type'] ?? '');
}

/**
 * Só o sync aceita corpo grande; nas demais rotas, muitas sem autenticação, vale o padrão. O primeiro
 * leitor pula o que não é do sync e o segundo pula o corpo já lido. Os dois são explícitos porque o
 * Nest deixa de registrar o leitor padrão quando já existe um de JSON.
 */
function limitarCorpo(app: NestExpressApplication): void {
  app.useBodyParser('json', { limit: LIMITE_CORPO_SYNC, type: ehJsonDoSync });
  app.useBodyParser('json', { limit: LIMITE_CORPO_PADRAO });
  // O erro do leitor não é uma exceção do Nest: sem isto a resposta sairia sem o campo `error`.
  app.use((erro: { type?: string }, _req: IncomingMessage, _res: ServerResponse, next: (erro: unknown) => void) => {
    next(erro.type === 'entity.too.large' ? new PayloadTooLargeException('O pedido é grande demais.') : erro);
  });
}

/** Tudo que o processo HTTP aplica antes de escutar; separado do main.ts para ser testado. */
export function configurarAplicacao(app: NestExpressApplication, ambiente: NodeJS.ProcessEnv): void {
  const origens = origensCorsDoAmbiente(ambiente.CORS_ORIGINS);
  // O painel lê o Retry-After das recusas por limite; sem expor, o navegador o esconde.
  if (origens) app.enableCors({ origin: origens, exposedHeaders: ['Retry-After'], maxAge: 600 });

  // O ThrottlerGuard e o semáforo de anexos usam `req.ip`, que o Express calcula com esta opção.
  const proxies = trustProxyDoAmbiente(ambiente.TRUST_PROXY);
  if (proxies !== null) app.set('trust proxy', proxies);

  // Depois do CORS, para que a recusa por tamanho chegue legível ao navegador.
  limitarCorpo(app);

  app.useGlobalPipes(buildValidationPipe());
  app.setGlobalPrefix(PREFIXO);
}
