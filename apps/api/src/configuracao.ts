import { isIP } from 'node:net';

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
  if (problemas.length) {
    throw new Error(`Configuração de produção inválida (ver docs/producao.md):\n- ${problemas.join('\n- ')}`);
  }
}

/** Tudo que o processo HTTP aplica antes de escutar; separado do main.ts para ser testado. */
export function configurarAplicacao(app: NestExpressApplication, ambiente: NodeJS.ProcessEnv): void {
  const origens = origensCorsDoAmbiente(ambiente.CORS_ORIGINS);
  // O painel lê o Retry-After das recusas por limite; sem expor, o navegador o esconde.
  if (origens) app.enableCors({ origin: origens, exposedHeaders: ['Retry-After'], maxAge: 600 });

  // O ThrottlerGuard e o semáforo de anexos usam `req.ip`, que o Express calcula com esta opção.
  const proxies = trustProxyDoAmbiente(ambiente.TRUST_PROXY);
  if (proxies !== null) app.set('trust proxy', proxies);

  app.useGlobalPipes(buildValidationPipe());
  app.setGlobalPrefix('api/v1');
}
