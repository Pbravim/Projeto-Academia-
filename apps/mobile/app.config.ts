import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * O app.json continua sendo a configuração; este arquivo só impede uma build de produção sem a URL
 * da API. `EXPO_PUBLIC_API_URL` vem do perfil em eas.json e fica gravada no pacote: descobrir o
 * erro depois custaria uma versão nova na loja. Ver docs/producao.md.
 */

const HOST_LOCAL = /^(localhost|\[.*\]|0\.0\.0\.0|127\..+|10\..+|192\.168\..+|172\.(1[6-9]|2\d|3[01])\..+)$/;

/** Por que a URL não serve para produção; `null` quando serve. */
export function problemaNaUrlDaApi(valor: string | undefined): string | null {
  const texto = valor?.trim();
  if (!texto) return 'não está definida';
  if (!URL.canParse(texto)) return `não é uma URL (${texto})`;
  const url = new URL(texto);
  if (url.hostname.endsWith('.invalid')) return 'ainda tem o marcador de eas.json; preencha o domínio da API';
  if (HOST_LOCAL.test(url.hostname)) return `aponta para um endereço local (${texto})`;
  if (url.protocol !== 'https:') return `precisa ser HTTPS (${texto})`;
  if (!url.pathname.endsWith('/api/v1') || url.search || url.hash) return `precisa terminar em /api/v1, sem barra final (${texto})`;
  return null;
}

type Ambiente = Record<string, string | undefined>;

export default function configurar({ config }: ConfigContext, ambiente: Ambiente = process.env): ExpoConfig {
  // O servidor do EAS Build define EAS_BUILD_PROFILE com o nome do perfil.
  const problema = ambiente.EAS_BUILD_PROFILE === 'production' ? problemaNaUrlDaApi(ambiente.EXPO_PUBLIC_API_URL) : null;
  if (problema) throw new Error(`Build de produção interrompida: EXPO_PUBLIC_API_URL ${problema}.`);
  return config as ExpoConfig;
}
