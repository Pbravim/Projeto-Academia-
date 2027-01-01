import { configuracaoIaDoAmbiente } from './configuracao-provedor-ia';

const completo = {
  NODE_ENV: 'production', IA_TREINO_API_URL: 'https://ia.example.test/v1/', IA_TREINO_API_KEY: 'chave-de-teste', IA_TREINO_MODELO: 'modelo-x',
};

describe('configuracaoIaDoAmbiente', () => {
  it('sem nenhuma das três obrigatórias, não há provedor', () => {
    expect(configuracaoIaDoAmbiente({ NODE_ENV: 'production' })).toEqual({ estado: 'ausente' });
    expect(configuracaoIaDoAmbiente({ IA_TREINO_API_URL: '  ', IA_TREINO_TEMPO_LIMITE_MS: '5000' })).toEqual({ estado: 'ausente' });
  });

  it('completa: monta a rota, aceita só as obrigatórias e deixa o resto no padrão', () => {
    expect(configuracaoIaDoAmbiente(completo)).toEqual({ estado: 'completa', configuracao: {
      url: 'https://ia.example.test/v1/chat/completions', modelo: 'modelo-x', chave: 'chave-de-teste', tempoLimiteMs: 110_000,
    } });
    expect(configuracaoIaDoAmbiente({ ...completo, IA_TREINO_API_URL: 'https://ia.example.test' }))
      .toMatchObject({ configuracao: { url: 'https://ia.example.test/chat/completions' } });
  });

  it('lê as opcionais', () => {
    expect(configuracaoIaDoAmbiente({
      ...completo, IA_TREINO_TEMPO_LIMITE_MS: '60000', IA_TREINO_MAXIMO_TOKENS: '9000', IA_TREINO_ESFORCO_RACIOCINIO: 'none',
    })).toMatchObject({ estado: 'completa', configuracao: { tempoLimiteMs: 60_000, maximoTokens: 9_000, esforcoRaciocinio: 'none' } });
  });

  it('nos testes nunca há provedor, mesmo com o ambiente completo', () => {
    expect(configuracaoIaDoAmbiente({ ...completo, NODE_ENV: 'test' })).toEqual({ estado: 'ausente' });
  });

  it.each([
    ['endereço ausente', { IA_TREINO_API_URL: '' }, 'IA_TREINO_API_URL'],
    ['chave ausente', { IA_TREINO_API_KEY: '' }, 'IA_TREINO_API_KEY'],
    ['modelo ausente', { IA_TREINO_MODELO: '' }, 'IA_TREINO_MODELO'],
    ['endereço que não é URL', { IA_TREINO_API_URL: 'provedor' }, 'IA_TREINO_API_URL'],
    ['endereço sem HTTPS', { IA_TREINO_API_URL: 'http://ia.example.test' }, 'IA_TREINO_API_URL'],
    ['servidor local em produção', { IA_TREINO_API_URL: 'http://localhost:11434/v1' }, 'IA_TREINO_API_URL'],
    ['endereço com credenciais', { IA_TREINO_API_URL: 'https://u:segredo-na-url@ia.example.test' }, 'IA_TREINO_API_URL'],
    ['endereço com consulta', { IA_TREINO_API_URL: 'https://ia.example.test/?key=segredo-na-url' }, 'IA_TREINO_API_URL'],
    ['chave com quebra de linha', { IA_TREINO_API_KEY: 'segredo\nna-chave' }, 'IA_TREINO_API_KEY'],
    ['prazo além do da aplicação', { IA_TREINO_TEMPO_LIMITE_MS: '120000' }, 'IA_TREINO_TEMPO_LIMITE_MS'],
    ['prazo ilegível', { IA_TREINO_TEMPO_LIMITE_MS: '60s' }, 'IA_TREINO_TEMPO_LIMITE_MS'],
    ['tokens zerados', { IA_TREINO_MAXIMO_TOKENS: '0' }, 'IA_TREINO_MAXIMO_TOKENS'],
    ['esforço ilegível', { IA_TREINO_ESFORCO_RACIOCINIO: 'muito alto' }, 'IA_TREINO_ESFORCO_RACIOCINIO'],
  ])('%s: inválida, e o problema cita só a variável', (_caso, extra, variavel) => {
    const leitura = configuracaoIaDoAmbiente({ ...completo, ...extra });
    expect(leitura).toEqual({ estado: 'invalida', problemas: [expect.stringContaining(variavel)] });
    expect(JSON.stringify(leitura)).not.toMatch(/segredo|chave-de-teste/);
  });

  it('fora de produção aceita um servidor nesta máquina por HTTP', () => {
    expect(configuracaoIaDoAmbiente({ ...completo, NODE_ENV: 'development', IA_TREINO_API_URL: 'http://localhost:11434/v1' }))
      .toMatchObject({ estado: 'completa', configuracao: { url: 'http://localhost:11434/v1/chat/completions' } });
  });
});
