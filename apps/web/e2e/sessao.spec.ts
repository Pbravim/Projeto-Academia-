import { abrirAlunos, expect, test } from './apoio';
import { URL_API } from './ambiente';
import { type Cenario, criarCenario, criarConta, SENHA, tokenDeRenovacao } from './banco';

let cenario: Cenario;
test.beforeAll(async () => { cenario = await criarCenario(); });

test('senha errada avisa, a certa entra, a sessão sobrevive a recarregar e sair encerra', async ({ page, vigia }) => {
  vigia.esperar(/POST \/api\/v1\/auth\/login 401/);
  await page.goto('/');
  await page.getByLabel('E-mail').fill(cenario.personal.email);
  await page.getByLabel('Senha').fill('senha-errada');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('alert')).toHaveText('E-mail ou senha incorretos.');

  await page.getByLabel('Senha').fill(SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByText('Paulo Personal')).toBeVisible();
  await abrirAlunos(page);

  for (let vez = 0; vez < 3; vez++) {
    await page.reload();
    await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible();
  }

  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('academia.painel.renovacao'))).toBeNull();
});

test('conta sem permissão no painel não entra', async ({ page }) => {
  const aluno = await criarConta('Sem Acesso');
  await page.goto('/');
  await page.getByLabel('E-mail').fill(aluno.email);
  await page.getByLabel('Senha').fill(SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('alert')).toHaveText('Esta conta não tem acesso ao painel.');
});

test('uma falha passageira da API ao recarregar não apaga a sessão', async ({ page, vigia }) => {
  vigia.esperar(/POST \/api\/v1\/auth\/refresh 503/);
  await page.goto('/');
  await page.getByLabel('E-mail').fill(cenario.personal.email);
  await page.getByLabel('Senha').fill(SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible();

  await page.route('**/api/v1/auth/refresh', (rota) => rota.fulfill({ status: 503, body: '' }));
  await page.reload();
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible();
  await page.unroute('**/api/v1/auth/refresh');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible();
});

// O token de renovação é de uso único: quem perde a corrida recebe 401, não 500.
test('duas renovações simultâneas com o mesmo token: uma vale, a outra é recusada com 401', async () => {
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const refreshToken = await tokenDeRenovacao(cenario.personal);
    const renovar = () => fetch(`${URL_API}/api/v1/auth/refresh`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }),
    }).then((resposta) => resposta.status);
    expect((await Promise.all([renovar(), renovar()])).sort()).toEqual([200, 401]);
  }
});
