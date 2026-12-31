import { createHash, createHmac, randomUUID } from 'node:crypto';

import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';

import { BANCO, CHAVE_JWT, URL_API } from './ambiente';

export const prisma = new PrismaClient({ datasources: { db: { url: BANCO } } });

export const SENHA = 'senha-e2e-123456';

export const EXERCICIOS = [
  { id: 'e2e-supino', name: 'Supino reto', groupMuscle: 'Peito,Triceps', trackingType: 'reps_load' },
  { id: 'e2e-agachamento', name: 'Agachamento livre', groupMuscle: 'Quadriceps,Gluteos', trackingType: 'reps_load' },
  { id: 'e2e-flexao', name: 'Flexão de braço', groupMuscle: 'Peito', trackingType: 'reps_only' },
  { id: 'e2e-prancha', name: 'Prancha', groupMuscle: 'Abdomen', trackingType: 'hold' },
];

/** Apaga tudo e recria o catálogo. Recusa qualquer banco que não seja o descartável da suíte. */
export async function reiniciarBanco(): Promise<void> {
  if (new URL(BANCO).pathname !== '/academia_web') throw new Error('A suíte só apaga o banco academia_web.');
  await prisma.$executeRawUnsafe('TRUNCATE TABLE users, exercises CASCADE');
  const agora = new Date().toISOString();
  await prisma.exercise.createMany({
    data: EXERCICIOS.map((exercicio) => ({
      ...exercicio, normalizedName: exercicio.name.toLowerCase(), category: 'musculacao', isCustom: false,
      createdAt: agora, updatedAt: agora,
    })),
  });
}

export interface Conta { id: string; email: string; nome: string }

export async function criarConta(nome: string, profissional = false): Promise<Conta> {
  const email = `${randomUUID()}@example.test`;
  const agora = new Date();
  const { id } = await prisma.user.create({
    data: {
      email, name: nome, password: await bcrypt.hash(SENHA, 4),
      ...(profissional ? {
        cadastroProfissional: { create: {
          nome, estado: 'APROVADO', numeroRegistro: '123G', conselhoRegional: 'CREF', aprovadoEm: agora,
          revisadoEm: agora, revisorId: 'e2e', validadeCip: new Date('2099-12-31'),
        } },
        liberacoesPilotoProfissional: { create: { concedidoEm: agora, concedidoPor: 'e2e' } },
      } : {}),
    },
  });
  return { id, email, nome };
}

export async function criarVinculo(personal: Conta, aluno: Conta): Promise<string> {
  const { id } = await prisma.vinculoAcompanhamento.create({
    data: { personalId: personal.id, alunoId: aluno.id, iniciadoEm: new Date('2026-01-05T12:00:00Z') },
  });
  return id;
}

/** Token de renovação gravado como o login grava: entra sem gastar a tela de entrada em todo teste. */
export async function tokenDeRenovacao(conta: Conta): Promise<string> {
  const token = randomUUID();
  await prisma.refreshToken.create({ data: {
    token: createHash('sha256').update(token).digest('hex'), userId: conta.id, expiresAt: new Date(Date.now() + 86_400_000),
  } });
  return token;
}

const base64url = (valor: object) => Buffer.from(JSON.stringify(valor)).toString('base64url');

function tokenDeAcesso({ id, email }: Conta): string {
  const agora = Math.floor(Date.now() / 1000);
  const corpo = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: id, email, iat: agora, exp: agora + 900 })}`;
  return `${corpo}.${createHmac('sha256', CHAVE_JWT).update(corpo).digest('base64url')}`;
}

/** Chamada à API real em nome de uma conta; falha com o pedido e a resposta. */
export async function api<T = any>(conta: Conta, metodo: string, caminho: string, corpo?: object | FormData): Promise<T> {
  const formulario = corpo instanceof FormData;
  const resposta = await fetch(`${URL_API}/api/v1${caminho}`, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${tokenDeAcesso(conta)}`,
      ...(corpo && !formulario ? { 'Content-Type': 'application/json' } : {}),
    },
    body: corpo ? (formulario ? corpo : JSON.stringify(corpo)) : undefined,
  });
  const texto = await resposta.text();
  if (!resposta.ok) throw new Error(`${metodo} ${caminho} -> ${resposta.status} ${texto}`);
  return (texto ? JSON.parse(texto) : undefined) as T;
}

export interface Cenario { personal: Conta; aluno: Conta; vinculo: string }

export async function criarCenario(nomeDoAluno = 'Ana Aluna'): Promise<Cenario> {
  const personal = await criarConta('Paulo Personal', true);
  const aluno = await criarConta(nomeDoAluno);
  return { personal, aluno, vinculo: await criarVinculo(personal, aluno) };
}

export async function publicarFicha({ personal, vinculo }: Cenario, nome: string, exercicioIds = ['e2e-supino', 'e2e-flexao']) {
  const id = randomUUID();
  await api(personal, 'POST', '/prescricoes', { id, vinculoId: vinculo, nome, exercicioIds });
  return id;
}

export async function publicarAvaliacao(
  personal: Conta, vinculo: string, dados: { data: string } & Record<string, unknown>, fotos: { pose: string; png: Buffer }[] = [],
) {
  const id = randomUUID();
  const rota = `/avaliacoes/vinculos/${vinculo}/${id}`;
  await api(personal, 'PUT', rota, dados);
  for (const { pose, png } of fotos) {
    const formulario = new FormData();
    formulario.append('pose', pose);
    formulario.append('foto', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'foto.png');
    await api(personal, 'POST', `${rota}/fotos`, formulario);
  }
  await api(personal, 'POST', `${rota}/publicar`);
  return id;
}
