import { describe, expect, it } from 'vitest';

import configurar, { problemaNaUrlDaApi } from '../../app.config';
import eas from '../../eas.json';

const URL_VALIDA = 'https://api.academia.test/api/v1';

describe('problemaNaUrlDaApi', () => {
  it('aceita HTTPS terminado em /api/v1', () => {
    expect(problemaNaUrlDaApi(URL_VALIDA)).toBeNull();
  });

  it.each([
    undefined, '', ' ', 'api.academia.test/api/v1',
    'http://api.academia.test/api/v1',
    'https://localhost:3000/api/v1', 'https://127.0.0.1/api/v1', 'https://10.0.2.2/api/v1',
    'https://192.168.0.10/api/v1', 'https://172.16.0.1/api/v1', 'https://[::1]/api/v1',
    'https://PREENCHER-DOMINIO-DA-API.invalid/api/v1',
    'https://api.academia.test', 'https://api.academia.test/api/v1/',
    'https://api.academia.test/api/v1?x=1',
  ])('recusa %s', (url) => {
    expect(problemaNaUrlDaApi(url)).toEqual(expect.any(String));
  });
});

describe('app.config', () => {
  const contexto = { config: { name: 'App', slug: 'app' } } as Parameters<typeof configurar>[0];

  it('build de produção falha sem URL válida', () => {
    expect(() => configurar(contexto, { EAS_BUILD_PROFILE: 'production' })).toThrow('EXPO_PUBLIC_API_URL');
    expect(() => configurar(contexto, { EAS_BUILD_PROFILE: 'production', EXPO_PUBLIC_API_URL: 'http://localhost:3000/api/v1' }))
      .toThrow('EXPO_PUBLIC_API_URL');
  });

  it('build de produção com URL válida devolve a configuração do app.json', () => {
    expect(configurar(contexto, { EAS_BUILD_PROFILE: 'production', EXPO_PUBLIC_API_URL: URL_VALIDA })).toBe(contexto.config);
  });

  it('desenvolvimento local e os outros perfis seguem sem exigência', () => {
    expect(configurar(contexto, {})).toBe(contexto.config);
    expect(configurar(contexto, { EAS_BUILD_PROFILE: 'preview' })).toBe(contexto.config);
  });

  it('desenvolvimento e produção declaram a URL, e o marcador de produção não passa', () => {
    // `preview` não declara: vale a variável cadastrada no EAS para o perfil, ou o padrão local.
    expect(eas.build.development.env.EXPO_PUBLIC_API_URL).toBeTruthy();
    const producao = eas.build.production.env.EXPO_PUBLIC_API_URL;
    // Depois que o dono preencher o domínio, este teste continua valendo.
    if (producao.includes('.invalid')) {
      expect(() => configurar(contexto, { EAS_BUILD_PROFILE: 'production', EXPO_PUBLIC_API_URL: producao })).toThrow('EXPO_PUBLIC_API_URL');
    } else expect(problemaNaUrlDaApi(producao)).toBeNull();
  });
});
