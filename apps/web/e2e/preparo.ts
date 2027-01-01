import { prisma, reiniciarBanco } from './banco';

export default async function preparo() {
  await reiniciarBanco();
  await prisma.$disconnect();
}
