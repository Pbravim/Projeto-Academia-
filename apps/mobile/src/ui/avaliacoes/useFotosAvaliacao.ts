import type { Avaliacao, PoseFotoAvaliacao } from '@academia/contracts';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';

import { type ControleAvaliacao, ehConflito, entregarSeJaPublicada, recusadaPeloVinculo } from './controleAvaliacao';

type Foto = NonNullable<Avaliacao['fotos']>[number];

async function escolherFoto() {
  const selecao = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images,
    quality: 1,
  });
  return selecao.canceled ? undefined : selecao.assets[0];
}

/** Redimensiona para no máximo 2400 px de largura e grava um JPEG temporário. */
async function normalizarFoto(asset: ImagePicker.ImagePickerAsset) {
  const imagem = await ImageManipulator.manipulate(asset.uri).resize({ width: Math.min(2400, asset.width) }).renderAsync();
  const normalizada = await imagem.saveAsync({ compress: 0.9, format: SaveFormat.JPEG });
  return new File(normalizada.uri);
}

function descartar(arquivo: File) {
  try { if (arquivo.exists) arquivo.delete(); } catch { /* Arquivos temporários são descartáveis. */ }
}

/** Foto nova entra na lista; a mesma foto reenviada com outra pose só troca a marcação. */
function incluirFoto(fotos: Foto[], id: string, tamanho: number | null | undefined, pose?: PoseFotoAvaliacao): Foto[] {
  const marca = pose ? { pose } : {};
  if (!fotos.some((foto) => foto.id === id)) return [...fotos, { id, tipo: 'image/jpeg' as const, tamanho: tamanho ?? 0, ...marca }];
  return pose ? fotos.map((foto) => (foto.id === id ? { ...foto, pose } : foto)) : fotos;
}

/** Fotos do rascunho: lista exibida, último registro salvo e o envio de uma nova foto. */
export function useFotosAvaliacao(controle: ControleAvaliacao, { avaliacao, persistido, onSalvar }: {
  avaliacao?: Avaliacao;
  persistido: boolean;
  onSalvar: (atualizada: Avaliacao) => void;
}) {
  const [registroSalvo, setRegistroSalvo] = useState(avaliacao);
  const [fotos, setFotos] = useState(() => avaliacao?.fotos ?? []);

  function sincronizar(registro: Avaliacao) {
    setRegistroSalvo(registro);
    setFotos(registro.fotos ?? []);
  }

  function registrar(id: string, tamanho: number | null | undefined, pose?: PoseFotoAvaliacao) {
    const atualizadas = incluirFoto(fotos, id, tamanho, pose);
    setFotos(atualizadas);
    if (registroSalvo) {
      const salvo = { ...registroSalvo, fotos: atualizadas };
      setRegistroSalvo(salvo);
      onSalvar(salvo);
    }
  }

  async function enviar(arquivo: File, pose?: PoseFotoAvaliacao) {
    const { api, vinculoId, id } = controle;
    try {
      const foto = { uri: arquivo.uri, name: 'foto-avaliacao.jpg', type: 'image/jpeg' as const };
      const recebida = pose ? await api.anexarFoto(vinculoId, id, foto, pose) : await api.anexarFoto(vinculoId, id, foto);
      registrar(recebida.id, arquivo.size, pose);
      controle.setEstado('salvo');
    } finally {
      descartar(arquivo);
    }
  }

  async function anexarFoto(pose?: PoseFotoAvaliacao) {
    if (controle.emCurso.current || !persistido) return;
    try {
      const asset = await escolherFoto();
      if (!asset) return;
      controle.emCurso.current = true;
      controle.setEstado('anexando');
      await enviar(await normalizarFoto(asset), pose);
    } catch (erro) {
      if (recusadaPeloVinculo(controle, erro)) return;
      if (ehConflito(erro) && await entregarSeJaPublicada(controle)) return;
      controle.setEstado('erroFoto');
    } finally {
      controle.emCurso.current = false;
    }
  }

  return { fotos, sincronizar, anexarFoto };
}
