import { randomUUID } from 'node:crypto';

import { abrirAluno, abrirAlunos, abrirPainel, expect, test } from './apoio';
import { api, type Cenario, criarCenario, criarConta, criarVinculo, publicarAvaliacao, publicarFicha } from './banco';

let cenario: Cenario;

test.beforeAll(async () => {
  cenario = await criarCenario();
  const { personal, aluno, vinculo } = cenario;
  const ficha = await publicarFicha(cenario, 'Ficha A');
  const agora = Date.now();
  await api(aluno, 'POST', `/prescricoes/${ficha}/sessoes/sincronizar`, {
    id: randomUUID(), versao: 1, iniciadaEm: new Date(agora - 3_600_000).toISOString(),
    concluidaEm: new Date(agora - 1_800_000).toISOString(),
    registros: [{ exercicioId: 'e2e-supino', repeticoes: 10, cargaKg: 22.5 }],
  });
  const dia = (desvio: number) => new Date(agora + desvio * 86_400_000).toISOString().slice(0, 10);
  await api(aluno, 'PUT', `/vinculos-acompanhamento/aluno/${vinculo}/compartilhamentos/sessoes`,
    { inicio: dia(-30), fim: dia(1), fuso: 'America/Sao_Paulo' });
  await publicarAvaliacao(personal, vinculo, { data: '2026-03-10', pesoKg: 80.5 });

  // Uma avaliação feita por outro personal, que o aluno compartilha com este.
  const outro = await criarConta('Olga Outra', true);
  const origem = await criarVinculo(outro, aluno);
  const compartilhada = await publicarAvaliacao(outro, origem, { data: '2026-02-01', pesoKg: 84 });
  await api(aluno, 'PUT', `/vinculos-acompanhamento/aluno/${vinculo}/compartilhamentos/itens/avaliacao/${compartilhada}`, { revisao: 1 });

  const antigo = await criarConta('Bruno Encerrado');
  const encerrado = await criarVinculo(personal, antigo);
  await api(antigo, 'POST', `/vinculos-acompanhamento/aluno/${encerrado}/encerrar`);
});

test('lista de alunos, encerrados e resumo com os blocos preenchidos', async ({ page }) => {
  await abrirPainel(page, cenario.personal);
  await abrirAlunos(page);
  await expect(page.getByText('Nenhum plano publicado.')).toBeVisible();
  await page.getByText('Vínculos encerrados (1)').click();
  await expect(page.getByText('Bruno Encerrado')).toBeVisible();
  await expect(page.getByText('Encerrado pelo aluno')).toBeVisible();

  await page.getByRole('button', { name: 'Abrir o resumo de Ana Aluna' }).click();
  await expect(page.getByText('Ficha: Ficha A')).toBeVisible();
  await page.locator('summary', { hasText: 'Ver exercícios' }).first().click();
  await expect(page.getByText('Supino reto: 10 reps · 22,5 kg')).toBeVisible();
  await expect(page.getByText('Avaliação de 10/03/2026', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Ver avaliação compartilhada de 01/02/2026' }).click();
  await expect(page.getByText('84 kg')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Editar a ficha Ficha A' })).toBeVisible();

  await page.getByRole('button', { name: '← Alunos' }).click();
  await expect(page.getByRole('heading', { name: 'Alunos ativos' })).toBeVisible();
});

test('aluno sem nada compartilhado mostra os estados vazios', async ({ page }) => {
  const vazio = await criarConta('Carla Vazia');
  await criarVinculo(cenario.personal, vazio);
  await abrirPainel(page, cenario.personal);
  await abrirAluno(page, 'Carla Vazia');
  await expect(page.getByText('O aluno não compartilhou sessões neste vínculo.')).toBeVisible();
  await expect(page.getByText('Nenhum registro: nem seu, nem compartilhado pelo aluno.')).toBeVisible();
  await expect(page.getByText('Publique pelo menos uma ficha para este aluno antes de montar o plano.')).toBeVisible();
  await expect(page.getByText('Nenhuma ficha publicada para este vínculo.')).toBeVisible();
});
