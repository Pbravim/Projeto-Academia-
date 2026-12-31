import type { Page } from '@playwright/test';

import { abrirAluno, abrirPainel, expect, test } from './apoio';
import { api, type Cenario, criarCenario } from './banco';

let cenario: Cenario;
test.beforeAll(async () => { cenario = await criarCenario(); });

const rascunhos = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((chave) => chave.startsWith('academia.painel.ficha.')));
const linhas = (page: Page) => page.getByRole('region', { name: 'Ficha' }).locator('legend');

test('ficha: monta pelo catálogo, reordena, guarda o rascunho, publica e publica a versão nova', async ({ page }) => {
  await abrirPainel(page, cenario.personal);
  await abrirAluno(page, cenario.aluno.nome);
  await page.getByRole('button', { name: 'Nova ficha' }).click();
  await expect(page.getByRole('button', { name: 'Publicar ficha' })).toBeDisabled();

  await page.getByLabel('Nome da ficha').fill('Treino de força');
  await page.getByRole('button', { name: 'Adicionar Supino reto' }).click();
  await page.getByLabel('Grupo muscular').selectOption('Quadriceps');
  await page.getByRole('button', { name: 'Adicionar Agachamento livre' }).click();
  await page.getByLabel('Grupo muscular').selectOption('');
  await page.getByLabel('Nome do exercício').fill('prancha');
  await page.getByRole('button', { name: 'Adicionar Prancha' }).click();
  await page.getByRole('button', { name: 'Mover Agachamento livre para cima' }).click();
  await expect(linhas(page)).toHaveText(['1. Agachamento livre', '2. Supino reto', '3. Prancha']);
  await page.getByLabel('Séries').first().fill('4');
  await page.getByLabel('Carga (kg)').first().fill('62,5');

  await page.reload();
  await abrirAluno(page, cenario.aluno.nome);
  await expect(page.getByText('Há um rascunho de ficha nova guardado neste navegador.')).toBeVisible();
  await page.getByRole('button', { name: 'Continuar rascunho' }).click();
  await expect(page.getByLabel('Nome da ficha')).toHaveValue('Treino de força');
  await expect(linhas(page)).toHaveText(['1. Agachamento livre', '2. Supino reto', '3. Prancha']);

  await page.getByRole('button', { name: 'Publicar ficha' }).click();
  await expect(page.getByRole('status')).toHaveText('Ficha publicada para o aluno.');
  expect(await rascunhos(page)).toEqual([]);
  const [publicada] = await api(cenario.personal, 'GET', `/prescricoes/vinculos/${cenario.vinculo}`);
  expect(publicada.exercicios.map((e: { nome: string }) => e.nome)).toEqual(['Agachamento livre', 'Supino reto', 'Prancha']);
  expect(publicada.exercicios[0].recomendacao).toMatchObject({ series: 4, cargaKg: 62.5 });

  await page.getByRole('button', { name: '← Voltar ao aluno' }).click();
  await page.getByRole('button', { name: 'Editar a ficha Treino de força' }).click();
  await page.getByRole('button', { name: 'Remover Prancha' }).click();
  await page.getByRole('button', { name: 'Publicar nova versão' }).click();
  const confirmacao = page.getByRole('alertdialog', { name: 'Confirmar nova versão' });
  await expect(confirmacao).toContainText('passa por cima da versão 1');
  await expect(confirmacao.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await confirmacao.getByRole('button', { name: 'Confirmar nova versão' }).click();
  await expect(page.getByRole('status')).toHaveText('Nova versão publicada para o aluno.');
  expect(await rascunhos(page)).toEqual([]);
  await page.getByRole('button', { name: '← Voltar ao aluno' }).click();
  await expect(page.getByText(/^Versão 2 · publicada em/)).toBeVisible();
});

test('descartar o rascunho pede confirmação', async ({ page }) => {
  await abrirPainel(page, cenario.personal);
  await abrirAluno(page, cenario.aluno.nome);
  await page.getByRole('button', { name: 'Nova ficha' }).click();
  await page.getByLabel('Nome da ficha').fill('Para descartar');
  await page.getByRole('button', { name: 'Descartar rascunho' }).click();
  await page.getByRole('button', { name: 'Descartar de vez' }).click();
  await expect(page.getByRole('button', { name: 'Nova ficha' })).toBeVisible();
  expect(await rascunhos(page)).toEqual([]);
});
