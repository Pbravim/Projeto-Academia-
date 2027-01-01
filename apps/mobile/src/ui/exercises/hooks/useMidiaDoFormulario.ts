import { useCallback, useEffect, useRef } from 'react';

import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import type { ExerciseRepository } from '../../../domain/exercises/repositories/ExerciseRepository';
import {
  apagarMidia, devolverMidia, ehMidiaProvisoria, listarMidiasProvisorias, mesmaMidia, midiaJaPromovida, moverMidia, nomeDaMidiaNova,
  promoverMidia,
} from '../../../infrastructure/exercises/midiaProvisoria';
import type { AppLogger } from '../../../infrastructure/logging/AppLogger';
import { invalidateMediaCache } from '../../shared/exerciseMedia';

interface Edicao {
  id: string;
  /** A mídia do formulário ao salvar e ao abrir. */
  midia: string | undefined;
  midiaAoAbrir: string | null;
  gravar: (midia: string | undefined) => Promise<ExercisePrimitives>;
  /** O salvar falhou e o arquivo escolhido não pôde voltar ao nome provisório. */
  aoRealocar: (midia: string) => void;
}

/**
 * O arquivo de mídia do formulário de exercício (#297): o escolhido é provisório até salvar, e o antigo só é
 * apagado depois que o banco já aponta para o novo.
 */
export function useMidiaDoFormulario({ exerciseRepository, logger }: { exerciseRepository: ExerciseRepository; logger: AppLogger }) {
  /** O provisório escolhido neste formulário e ainda não salvo. */
  const escolhidaRef = useRef<string | null>(null);
  /** Muda a cada formulário aberto ou fechado: uma cópia que termina depois disso já não tem onde entrar. */
  const formularioRef = useRef(0);
  const orfasRef = useRef<string[]>([]);

  /** Só apaga o que nenhum exercício usa; na dúvida, o arquivo fica. */
  const apagarSeLivre = useCallback(async (uri: string) => {
    try {
      const emUso = (await exerciseRepository.list()).some((e) => mesmaMidia(uri, e.toPrimitives().mediaLocal));
      if (emUso) return;
      apagarMidia(uri);
      invalidateMediaCache(uri);
    } catch (error) {
      logger.error('exercise_catalog.discard_media_failed', error, { uri });
    }
  }, [exerciseRepository, logger]);

  const trocarEscolhida = useCallback((nova: string | null) => {
    const anterior = escolhidaRef.current;
    escolhidaRef.current = nova;
    if (anterior && anterior !== nova) void apagarSeLivre(anterior);
  }, [apagarSeLivre]);

  /** O formulário fechou ou passou a outro exercício: a escolha não salva é descartada. */
  const encerrarFormulario = useCallback(() => {
    formularioRef.current += 1;
    trocarEscolhida(null);
  }, [trocarEscolhida]);

  useEffect(() => {
    // Antes de qualquer escolha: o que for copiado daqui em diante não entra na lista.
    orfasRef.current = listarMidiasProvisorias();
  }, []);
  const encerrarRef = useRef(encerrarFormulario);
  encerrarRef.current = encerrarFormulario;
  useEffect(() => () => encerrarRef.current(), []);

  /** Com o catálogo lido, apaga os provisórios que um formulário interrompido deixou. Uma vez por abertura. */
  const limparOrfas = useCallback(async (exercicios: ExercisePrimitives[]) => {
    const orfas = orfasRef.current;
    orfasRef.current = [];
    for (const uri of orfas) await apagarSeLivre(uri);
    for (const { id, mediaOnline, mediaLocal } of exercicios) {
      const definitiva = midiaJaPromovida(id, mediaLocal);
      if (!definitiva) continue;
      try {
        await exerciseRepository.updateMedia(id, mediaOnline, definitiva);
      } catch (error) {
        logger.error('exercise_catalog.recover_media_failed', error, { id });
      }
    }
  }, [apagarSeLivre, exerciseRepository, logger]);

  const formularioDoRender = formularioRef.current;
  /** Devolve `false` se o formulário que pediu o arquivo já fechou. */
  const escolher = (midia: string | null): boolean => {
    const provisoria = ehMidiaProvisoria(midia) ? midia : null;
    if (formularioDoRender !== formularioRef.current) {
      if (provisoria) void apagarSeLivre(provisoria);
      return false;
    }
    trocarEscolhida(provisoria);
    return true;
  };

  /** Depois de uma falha ao gravar: o arquivo volta ao nome provisório, a não ser que o banco já aponte para ele. */
  const desfazerMovimento = async (id: string, movida: string, provisoria: string): Promise<string> => {
    try {
      const gravada = (await exerciseRepository.findById(id))?.toPrimitives().mediaLocal ?? null;
      if (mesmaMidia(movida, gravada)) return movida;
      await devolverMidia(movida, provisoria);
      return provisoria;
    } catch (error) {
      logger.error('exercise_catalog.restore_media_failed', error, { id });
      return movida;
    }
  };

  const retomarEscolha = (provisoria: string, formulario: number) => {
    if (formulario === formularioRef.current) escolhidaRef.current = provisoria;
    else void apagarSeLivre(provisoria);
  };

  const salvarEdicao = async ({ id, midia, midiaAoAbrir, gravar, aoRealocar }: Edicao): Promise<ExercisePrimitives> => {
    const escolhida = escolhidaRef.current;
    if (!escolhida && (midia ?? null) === midiaAoAbrir) return gravar(midia);

    const formulario = formularioRef.current;
    const anterior = (await exerciseRepository.findById(id))?.toPrimitives().mediaLocal ?? null;
    escolhidaRef.current = null; // enquanto salva, ninguém a descarta
    let promovida: string | null = null;
    let salvo: ExercisePrimitives;
    try {
      if (escolhida) promovida = await promoverMidia(id, escolhida);
      salvo = await gravar(promovida ?? midia);
    } catch (error) {
      if (escolhida) {
        const ondeFicou = promovida ? await desfazerMovimento(id, promovida, escolhida) : escolhida;
        if (ondeFicou === escolhida) retomarEscolha(escolhida, formulario);
        else if (formulario === formularioRef.current) aoRealocar(ondeFicou);
      }
      throw error;
    }
    if (anterior?.startsWith('file://') && anterior !== salvo.mediaLocal) await apagarSeLivre(anterior);
    return salvo;
  };

  /** O exercício novo é gravado com o provisório e, já com o id, a mídia ganha o nome definitivo. */
  const salvarNovo = async (gravar: () => Promise<ExercisePrimitives>): Promise<ExercisePrimitives> => {
    const escolhida = escolhidaRef.current;
    const formulario = formularioRef.current;
    escolhidaRef.current = null;
    let criado: ExercisePrimitives;
    try {
      criado = await gravar();
    } catch (error) {
      if (escolhida) retomarEscolha(escolhida, formulario);
      throw error;
    }
    if (!escolhida) return criado;

    let definitiva: string | null = null;
    try {
      definitiva = await moverMidia(escolhida, nomeDaMidiaNova(criado.id, escolhida));
      await exerciseRepository.updateMedia(criado.id, criado.mediaOnline, definitiva);
      return { ...criado, mediaLocal: definitiva };
    } catch (error) {
      // Não bloqueia a criação: o exercício continua apontando para o provisório, que não é apagado enquanto estiver em uso.
      logger.error('exercise_catalog.move_media_failed', error, { id: criado.id });
      return { ...criado, mediaLocal: definitiva ? await desfazerMovimento(criado.id, definitiva, escolhida) : escolhida };
    }
  };

  return { escolher, encerrarFormulario, limparOrfas, salvarEdicao, salvarNovo };
}
