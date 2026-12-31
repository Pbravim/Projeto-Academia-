import type { DetalhesExercicioPrescrito } from '@academia/contracts';
import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { filtroCatalogoPrescricao, selecaoCatalogo, tipoPrescrito, urlMidiaPrescrita } from './prescricao-catalogo';
import type { Ficha } from './prescricao-leitura';
import { type ConteudoFicha, recomendacaoCompativel, recomendacoesPorExercicio, validarGrupos } from './prescricao-recomendacoes';

export function detalhesPorExercicio({ exercicioIds, detalhesExercicios }: ConteudoFicha) {
  const detalhes = new Map<string, DetalhesExercicioPrescrito>();
  const ids = new Set(exercicioIds);
  for (const item of detalhesExercicios ?? []) {
    if (!ids.has(item.exercicioId) || detalhes.has(item.exercicioId)) {
      throw new BadRequestException('Associe os detalhes aos exercícios selecionados, uma vez por exercício.');
    }
    detalhes.set(item.exercicioId, item);
  }
  return detalhes;
}

export async function exerciciosDaVersao(tx: Prisma.TransactionClient, personalId: string, dados: ConteudoFicha, anterior?: Ficha) {
  const recomendacoes = recomendacoesPorExercicio(dados);
  validarGrupos(dados.exercicioIds.map((id) => recomendacoes.get(id)?.grupo as number | undefined));
  const detalhes = detalhesPorExercicio(dados);
  const idsMidia = [...detalhes.values()].flatMap(({ midiaId }) => midiaId ? [midiaId] : []);
  const [catalogo, midias] = await Promise.all([
    tx.exercise.findMany({ where: { ...filtroCatalogoPrescricao(personalId), id: { in: dados.exercicioIds } }, select: selecaoCatalogo }),
    idsMidia.length ? tx.midiaExercicioPrescrito.findMany({
      where: { id: { in: idsMidia }, personalId }, select: { id: true, exercicioId: true },
    }) : [],
  ]);
  const porId = new Map(catalogo.map((item) => [item.id, item]));
  const midiaPorId = new Map(midias.map((item) => [item.id, item.exercicioId]));
  const anteriores = new Map(anterior?.exercicios.map((item) => [item.exercicioId, item]));
  return dados.exercicioIds.map((id, ordem) => {
    const fonte = porId.get(id);
    const salvo = anteriores.get(id);
    if (!fonte && !salvo) throw new BadRequestException('Selecione exercícios do catálogo global ou do seu catálogo próprio.');
    const midiaEnviada = detalhes.get(id)?.midiaId;
    if (midiaEnviada && midiaPorId.get(midiaEnviada) !== id) throw new BadRequestException('Mídia indisponível para este exercício.');
    const base = fonte ? { nome: fonte.name, tipo: fonte.trackingType, proprio: fonte.isCustom } : salvo!;
    const tipo = tipoPrescrito(base.tipo);
    const recomendacao = recomendacaoCompativel(tipo, recomendacoes.get(id));
    const midiaId = midiaEnviada ?? salvo?.midiaId ?? undefined;
    const midiaUrl = base.proprio ? urlMidiaPrescrita(fonte ? fonte.mediaOnline : salvo?.midiaUrl) : undefined;
    const instrucoes = detalhes.get(id)?.instrucoes;
    return {
      exercicioId: id, ordem, nome: base.nome, tipo,
      ...(base.proprio ? { proprio: true } : {}), ...(recomendacao ? { recomendacao } : {}),
      ...(midiaId ? { midiaId } : {}), ...(midiaUrl ? { midiaUrl } : {}), ...(instrucoes ? { instrucoes } : {}),
    };
  });
}
