import { abrirAluno, abrirPainel, expect, test } from './apoio';
import { api, type Cenario, criarCenario, publicarFicha } from './banco';

let cenario: Cenario;
test.beforeAll(async () => {
  cenario = await criarCenario();
  await publicarFicha(cenario, 'Ficha A');
  await publicarFicha(cenario, 'Ficha B', ['e2e-agachamento']);
});

test('plano periodizado: publica com blocos e publica a versão nova com confirmação', async ({ page }) => {
  await abrirPainel(page, cenario.personal);
  await abrirAluno(page, cenario.aluno.nome);
  await page.getByRole('button', { name: 'Novo plano' }).click();
  await page.getByLabel('Nome do plano').fill('Ciclo de base');
  await page.getByLabel('Nome do bloco').fill('Acúmulo');
  await page.getByLabel('Semanas (vazio = sem fim)').fill('4');
  await page.getByLabel('Bloco 1, Seg').selectOption({ label: 'Ficha A' });
  await page.getByRole('button', { name: 'Adicionar bloco' }).click();
  await page.getByLabel('Nome do bloco').nth(1).fill('Intensificação');
  await page.getByLabel('Objetivo').nth(1).selectOption('forca');
  await page.getByLabel('Bloco 2, Qua').selectOption({ label: 'Ficha B' });

  await page.reload();
  await abrirAluno(page, cenario.aluno.nome);
  await page.getByRole('button', { name: 'Continuar rascunho do plano' }).click();
  await expect(page.getByLabel('Nome do plano')).toHaveValue('Ciclo de base');
  await page.getByRole('button', { name: 'Publicar plano' }).click();
  await expect(page.getByRole('status')).toHaveText('Plano publicado para o aluno.');
  expect(await page.evaluate(() => Object.keys(localStorage).filter((c) => c.startsWith('academia.painel.plano.')))).toEqual([]);

  await page.getByRole('button', { name: '← Voltar ao aluno' }).click();
  await page.getByRole('button', { name: 'Editar o plano Ciclo de base' }).click();
  await page.getByLabel('Semanas (vazio = sem fim)').first().fill('6');
  await page.getByRole('button', { name: 'Publicar nova versão' }).click();
  const confirmacao = page.getByRole('alertdialog', { name: 'Confirmar nova versão' });
  await expect(confirmacao).toContainText('O plano já está publicado (versão 1)');
  await expect(confirmacao.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await confirmacao.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('button', { name: 'Publicar nova versão' }).click();
  // Alongar um bloco muda onde a semana do aluno cai: o personal escolhe onde ele continua (#254).
  await expect(confirmacao).toContainText('Posição atual desconhecida');
  await expect(confirmacao.getByRole('button', { name: 'Confirmar nova versão' })).toBeDisabled();
  await confirmacao.getByLabel('Bloco em que o aluno continua').selectOption({ label: 'Bloco 1: Acúmulo' });
  await confirmacao.getByLabel('Semana no bloco').fill('2');
  await confirmacao.getByRole('button', { name: 'Confirmar nova versão' }).click();
  await expect(page.getByRole('status')).toHaveText('Nova versão do plano publicada para o aluno.');

  const [plano] = await api(cenario.personal, 'GET', `/prescricoes/planos/publicados?vinculoId=${cenario.vinculo}`);
  expect(plano).toMatchObject({ nome: 'Ciclo de base', versao: 2 });
  const [recebido] = await api(cenario.aluno, 'GET', '/prescricoes/planos/recebidos');
  expect(recebido.posicaoDoAluno).toEqual({ bloco: 0, semana: 2, desdeVersao: 2 });
  expect(plano.blocos.map((b: { nome: string; semanas: number | null }) => [b.nome, b.semanas]))
    .toEqual([['Acúmulo', 6], ['Intensificação', 4]]);
  await page.getByRole('button', { name: '← Voltar ao aluno' }).click();
  await page.getByRole('button', { name: '← Alunos' }).click();
  await expect(page.getByText('Plano publicado: Ciclo de base (versão 2)')).toBeVisible();
});
