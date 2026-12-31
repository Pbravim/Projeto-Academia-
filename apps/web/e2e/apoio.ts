import { expect, type Page, test as base } from '@playwright/test';

import { type Conta, tokenDeRenovacao } from './banco';

export { expect };

/** Falhas esperadas por um teste: cada uma no formato `METODO /caminho status`. */
export interface Vigia { esperar: (...padroes: RegExp[]) => void }

/**
 * Todo teste falha se a página lançar erro, escrever no console como erro ou tiver um pedido
 * recusado que o teste não anunciou.
 */
export const test = base.extend<{ vigia: Vigia }>({
  vigia: [async ({ page }, use) => {
    const esperadas: RegExp[] = [];
    const erros: string[] = [];
    const recusas: string[] = [];
    page.on('pageerror', (erro) => erros.push(`erro na página: ${erro.message}`));
    page.on('console', (mensagem) => {
      // A recusa de um pedido vira linha no console: ela é conferida abaixo, pelo pedido.
      if (['error', 'warning'].includes(mensagem.type()) && !mensagem.text().startsWith('Failed to load resource')) {
        erros.push(`console: ${mensagem.text()}`);
      }
    });
    page.on('response', (resposta) => {
      if (resposta.status() >= 400) recusas.push(`${resposta.request().method()} ${new URL(resposta.url()).pathname} ${resposta.status()}`);
    });
    page.on('requestfailed', (pedido) => {
      const motivo = pedido.failure()?.errorText ?? '';
      // Sair da tela ou recarregar interrompe o que estava a caminho.
      if (motivo !== 'net::ERR_ABORTED') recusas.push(`${pedido.method()} ${new URL(pedido.url()).pathname} ${motivo}`);
    });
    await use({ esperar: (...padroes) => esperadas.push(...padroes) });
    expect(erros, 'erros na página ou no console').toEqual([]);
    expect(recusas.filter((recusa) => !esperadas.some((padrao) => padrao.test(recusa))), 'pedidos recusados').toEqual([]);
  }, { auto: true }],
});

/** Abre o painel já com a sessão da conta, sem passar pela tela de entrada. */
export async function abrirPainel(page: Page, conta: Conta): Promise<void> {
  const renovacao = await tokenDeRenovacao(conta);
  await page.addInitScript((token) => {
    // Só na primeira carga: o token de renovação vale uma vez e a página guarda o seguinte.
    if (sessionStorage.getItem('e2e-semeado')) return;
    sessionStorage.setItem('e2e-semeado', '1');
    sessionStorage.setItem('academia.painel.renovacao', token);
  }, renovacao);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible();
}

export async function abrirAlunos(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Abrir', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Alunos ativos' })).toBeVisible();
}

export async function abrirAluno(page: Page, nome: string): Promise<void> {
  await abrirAlunos(page);
  await page.getByRole('button', { name: `Abrir o resumo de ${nome}` }).click();
  await expect(page.getByRole('heading', { level: 2, name: nome })).toBeVisible();
}

/** A tela pede confirmação para recarregar ou fechar a aba? */
export const seguraASaida = (page: Page): Promise<boolean> =>
  page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
