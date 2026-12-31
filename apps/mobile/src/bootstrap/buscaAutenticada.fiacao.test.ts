import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, it } from 'vitest';

/** Um cliente novo ligado sem a busca autenticada voltaria a mostrar erro genérico quando a senha muda em outro lugar. */
it('todo cliente que usa a sessão é montado com a busca que renova após o 401', () => {
  const fonte = readFileSync(join(__dirname, 'mobileDependencies.ts'), 'utf8');
  const clientes = fonte.split(/(?=new \w+\(API_BASE_URL)/).slice(1)
    .filter((trecho) => !trecho.startsWith('new AuthApiClient('));
  expect(clientes.length).toBeGreaterThan(10);
  const sem = clientes.filter((trecho) => !/\bbuscar\b/.test(trecho)).map((trecho) => trecho.split('(')[0]);
  expect(sem).toEqual([]);
});
