import { Logger } from '@nestjs/common';

import { provedorIaDoAmbiente } from './provedor-ia-treino-chat';
import { ProvedorIaTreinoEmMemoria } from './provedor-ia-treino-em-memoria';

const CHAVE = 'x'.repeat(24);
const ENDERECO = 'https://ia.exemplo.test';
const preenchido = { IA_TREINO_API_URL: ENDERECO, IA_TREINO_API_KEY: CHAVE, IA_TREINO_MODELO: 'modelo-x' };

describe('IA_TREINO_* ignoradas por ambiente de teste (#296)', () => {
  let avisos: jest.SpyInstance;
  beforeEach(() => { avisos = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined); });
  afterEach(() => jest.restoreAllMocks());

  const subir = (ambiente: NodeJS.ProcessEnv) => {
    const memoria = new ProvedorIaTreinoEmMemoria();
    expect(provedorIaDoAmbiente(memoria, ambiente)).toBe(memoria);
  };

  it.each<[string, NodeJS.ProcessEnv]>([
    ['NODE_ENV=test', { ...preenchido, NODE_ENV: 'test' }],
    ['dentro do jest', { ...preenchido, NODE_ENV: 'production', JEST_WORKER_ID: '1' }],
    ['só a chave preenchida', { IA_TREINO_API_KEY: CHAVE, NODE_ENV: 'test' }],
  ])('%s: avisa uma vez, sem a chave nem o endereço', (_caso, ambiente) => {
    subir(ambiente);

    expect(avisos).toHaveBeenCalledTimes(1);
    const registrado = JSON.stringify(avisos.mock.calls);
    expect(registrado).toContain('IA_TREINO_');
    expect(registrado).not.toContain(CHAVE);
    expect(registrado).not.toContain('ia.exemplo.test');
    expect(registrado).not.toContain('modelo-x');
  });

  it.each<[string, NodeJS.ProcessEnv]>([
    ['sem variáveis, em teste', { NODE_ENV: 'test' }],
    ['variáveis em branco, em teste', { NODE_ENV: 'test', IA_TREINO_API_URL: '  ' }],
    ['sem variáveis, em produção', { NODE_ENV: 'production' }],
  ])('%s: nada a avisar', (_caso, ambiente) => {
    subir(ambiente);

    expect(avisos).not.toHaveBeenCalled();
  });
});
