import type { Page } from '@playwright/test';

import { abrirAluno, abrirPainel, expect, seguraASaida, test } from './apoio';
import { api, type Cenario, criarCenario } from './banco';
import { png } from './imagem';

let cenario: Cenario;
test.beforeEach(async () => { cenario = await criarCenario(); });

const abrirNova = async (page: Page) => {
  await abrirPainel(page, cenario.personal);
  await abrirAluno(page, cenario.aluno.nome);
  await page.getByRole('button', { name: 'Nova avaliação' }).click();
  await expect(page.getByRole('heading', { name: /^Nova avaliação ·/ })).toBeVisible();
};
const salvar = async (page: Page) => {
  await page.getByRole('button', { name: 'Salvar rascunho' }).click();
  await expect(page.getByText(/^Rascunho salvo no servidor às/)).toBeVisible();
};
const listar = () => api(cenario.personal, 'GET', `/avaliacoes/vinculos/${cenario.vinculo}/consulta/personal`);

test('rascunho no servidor, foto, publicação, correção e histórico', async ({ page }) => {
  await abrirNova(page);
  await page.getByLabel('Data da avaliação').fill('2026-04-10');
  await page.getByLabel('Objetivos').fill('Ganhar força');
  await page.getByLabel('Peso (kg)').fill('78,4');
  await page.getByRole('button', { name: 'Adicionar circunferência' }).click();
  await page.getByLabel('Região medida 1').fill('Cintura');
  await page.getByLabel('Circunferência 1 (cm)').fill('82');
  await expect(page.getByLabel('Adicionar fotos (JPEG ou PNG, até 20 MiB por arquivo escolhido)')).toBeDisabled();
  expect(await seguraASaida(page)).toBe(true);
  await salvar(page);
  expect(await seguraASaida(page)).toBe(false);

  await page.reload();
  await abrirAluno(page, cenario.aluno.nome);
  await page.getByRole('button', { name: 'Continuar o rascunho de 10/04/2026' }).click();
  await expect(page.getByText('Rascunho carregado do servidor.')).toBeVisible();
  await expect(page.getByLabel('Objetivos')).toHaveValue('Ganhar força');
  await expect(page.getByLabel('Peso (kg)')).toHaveValue('78,4');
  await expect(page.getByLabel('Circunferência 1 (cm)')).toHaveValue('82');

  await page.getByLabel('Pose das próximas fotos').selectOption('frente');
  await page.getByLabel(/^Adicionar fotos/).setInputFiles({ name: 'frente.png', mimeType: 'image/png', buffer: png() });
  await page.getByRole('button', { name: 'Ver foto 1 · Frente' }).click();
  const foto = page.getByRole('img', { name: 'foto 1 · Frente' });
  await expect(foto).toBeVisible();
  expect(await foto.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([64, 96]);
  await page.getByRole('button', { name: 'Fechar foto 1 · Frente' }).click();

  await page.getByRole('button', { name: 'Publicar avaliação' }).click();
  const publicar = page.getByRole('alertdialog', { name: 'Confirmar publicação' });
  await expect(publicar.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await publicar.getByRole('button', { name: 'Confirmar publicação' }).click();
  await expect(page.getByRole('status')).toHaveText('Avaliação publicada.');
  await page.getByRole('button', { name: '← Voltar ao aluno' }).click();

  await page.getByRole('button', { name: 'Corrigir a avaliação de 10/04/2026' }).click();
  await page.getByLabel('Peso (kg)').fill('79');
  expect(await seguraASaida(page)).toBe(true);
  await page.getByRole('button', { name: 'Corrigir avaliação' }).click();
  await page.getByRole('alertdialog', { name: 'Confirmar correção' }).getByRole('button', { name: 'Confirmar correção' }).click();
  await expect(page.getByRole('status')).toHaveText('Avaliação corrigida. O aluno verá o aviso na próxima consulta.');
  await page.getByRole('button', { name: '← Voltar ao aluno' }).click();

  await page.getByRole('button', { name: 'Abrir a avaliação de 10/04/2026' }).click();
  await expect(page.getByText('Versão atual: 2 · esta avaliação foi corrigida.')).toBeVisible();
  await expect(page.getByText('79 kg')).toBeVisible();
  await page.getByRole('button', { name: 'Ver versões anteriores' }).click();
  await expect(page.getByText(/^Versão 1 · corrigida em/)).toBeVisible();
  await expect(page.getByText('78,4 kg')).toBeVisible();
});

test('conflito de versão do rascunho: mostra o do servidor, deixa recuperar e salvar', async ({ page, vigia }) => {
  vigia.esperar(/PUT \/api\/v1\/avaliacoes\/.* 409/);
  await abrirNova(page);
  await page.getByLabel('Objetivos').fill('Primeira');
  await salvar(page);
  const [rascunho] = await listar();
  await api(cenario.personal, 'PUT', `/avaliacoes/vinculos/${cenario.vinculo}/${rascunho.id}`,
    { data: rascunho.data, objetivos: 'Mudado no celular', versaoDoRascunho: rascunho.versaoDoRascunho });

  await page.getByLabel('Objetivos').fill('Digitado aqui');
  await page.getByRole('button', { name: 'Salvar rascunho' }).click();
  await expect(page.getByText('O rascunho mudou em outro aparelho.')).toBeVisible();
  await expect(page.getByLabel('Objetivos')).toHaveValue('Mudado no celular');
  await page.getByRole('button', { name: 'Recuperar o que eu tinha digitado' }).click();
  await expect(page.getByLabel('Objetivos')).toHaveValue('Digitado aqui');
  await salvar(page);
  expect((await listar())[0].objetivos).toBe('Digitado aqui');
});

for (const [rotulo, teclas] of [['Data da avaliação', ['Backspace']], ['Data de nascimento', ['1']]] as const) {
  test(`data pela metade em "${rotulo}" impede salvar e publicar`, async ({ page }) => {
    await abrirNova(page);
    const campo = page.getByLabel(rotulo);
    await campo.focus();
    for (const tecla of teclas) await page.keyboard.press(tecla);
    await page.keyboard.press('Tab');
    expect(await campo.evaluate((input: HTMLInputElement) => input.validity.badInput)).toBe(true);
    await page.getByRole('button', { name: 'Salvar rascunho' }).click();
    await expect(page.getByText('Data incompleta: preencha dia, mês e ano, ou apague o campo.').first()).toBeVisible();
    await page.getByRole('button', { name: 'Publicar avaliação' }).click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    expect(await listar()).toEqual([]);
  });
}

test('sair com mudanças pede confirmação, na tela, no painel e ao fechar a aba', async ({ page }) => {
  await abrirNova(page);
  await page.getByLabel('Objetivos').fill('Não salvo');

  await page.getByRole('button', { name: '← Voltar ao aluno' }).click();
  const aviso = page.getByRole('alertdialog', { name: 'Sair sem salvar' });
  await expect(aviso.getByRole('button', { name: 'Continuar editando' })).toBeFocused();
  await aviso.getByRole('button', { name: 'Continuar editando' }).click();
  await expect(page.getByLabel('Objetivos')).toHaveValue('Não salvo');

  const perguntas: string[] = [];
  page.on('dialog', (dialogo) => {
    perguntas.push(`${dialogo.type()} ${dialogo.message()}`);
    void dialogo.dismiss();
  });
  await page.getByRole('button', { name: '← Início' }).click();
  await page.getByRole('button', { name: 'Sair', exact: true }).click();
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => perguntas.map((pergunta) => pergunta.split(' ')[0])).toEqual(['confirm', 'confirm', 'beforeunload']);
});

test('recarregar muitas vezes em um rascunho não perde a sessão', async ({ page }) => {
  await abrirPainel(page, cenario.personal);
  for (let vez = 0; vez < 5; vez++) {
    await page.reload();
    await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible();
  }
});
