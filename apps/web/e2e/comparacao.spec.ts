import { abrirAluno, abrirPainel, expect, test } from './apoio';
import { type Cenario, criarCenario, publicarAvaliacao } from './banco';
import { png } from './imagem';

let cenario: Cenario;
test.beforeAll(async () => {
  cenario = await criarCenario();
  const { personal, vinculo } = cenario;
  await publicarAvaliacao(personal, vinculo,
    { data: '2026-03-10', pesoKg: 82, circunferencias: [{ nome: 'Cintura', valorCm: 90 }] },
    [{ pose: 'frente', png: png(64, 96, [200, 0, 0]) }]);
  await publicarAvaliacao(personal, vinculo,
    { data: '2026-06-10', pesoKg: 79.5, circunferencias: [{ nome: 'Cintura', valorCm: 85.5 }] },
    [{ pose: 'frente', png: png(64, 96, [0, 0, 200]) }]);
});

test('duas avaliações: valores, variação e fotos só quando pedidas', async ({ page }) => {
  const baixadas: string[] = [];
  page.on('request', (pedido) => { if (pedido.url().includes('/fotos/')) baixadas.push(pedido.url()); });
  await abrirPainel(page, cenario.personal);
  await abrirAluno(page, cenario.aluno.nome);
  // A ordem dos cliques não muda a das colunas.
  await page.getByRole('checkbox', { name: /Comparar Avaliação de 10\/06\/2026/ }).check();
  await page.getByRole('checkbox', { name: /Comparar Avaliação de 10\/03\/2026/ }).check();
  const comparacao = page.getByRole('region', { name: 'Comparação', exact: true });
  await expect(comparacao).toBeFocused();
  await expect(comparacao.getByRole('columnheader', { name: /^Antes: 10\/03\/2026/ })).toBeVisible();
  await expect(comparacao.getByRole('row', { name: /^Peso/ }).getByRole('cell')).toHaveText(['82 kg', '79,5 kg', '-2,5 kg']);
  await expect(comparacao.getByRole('row', { name: /^Cintura/ }).getByRole('cell')).toHaveText(['90 cm', '85,5 cm', '-4,5 cm']);
  expect(baixadas).toEqual([]);

  await comparacao.getByRole('button', { name: 'Ver fotos' }).click();
  await expect(comparacao.getByRole('img')).toHaveCount(2);
  expect(baixadas).toHaveLength(2);
  await comparacao.getByRole('button', { name: 'Fechar comparação' }).click();
  await expect(comparacao).toHaveCount(0);
});
