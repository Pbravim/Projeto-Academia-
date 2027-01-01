import { PrismaClient } from '@prisma/client';

import { importarCatalogo, lerCatalogoDoRepo } from './importar-catalogo-global-lib.mjs';

const linhas = await lerCatalogoDoRepo();

if (!process.env.DATABASE_URL) throw new Error('Defina DATABASE_URL para a base que receberá o catálogo.');
const prisma = new PrismaClient();
try {
  const { criados, atualizados, carimbados } = await importarCatalogo(prisma, linhas);
  console.log(`Catálogo com ${linhas.length} exercícios globais: ${criados} novos, ${atualizados} atualizados, ${carimbados} só marcados para envio aos aparelhos.`);
} finally {
  await prisma.$disconnect();
}
