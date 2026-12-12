import type { ExercicioDePrescricao, IdentidadePrescricao } from '@academia/contracts';
import { useCallback, useState } from 'react';
import { Text } from 'react-native';

import { ModeloIncompativelError, type ModelosPrescricao } from '../../application/prescricoes/ModelosPrescricao';
import { ContentCard } from '../shared/components/ContentCard';
import { SecondaryButton } from '../shared/components/SecondaryButton';

import { CarregandoPrescricao, FalhaPrescricao, usePrescricaoUi } from './PrescricaoUi';
import { useConsultaPrescricao } from './useConsultaPrescricao';

export type Modelos = Pick<ModelosPrescricao, 'listar' | 'carregar'>;

export function EscolherModeloPrescricao({ modelos, aplicar, cancelar }: {
  modelos: Modelos;
  aplicar: (nome: string, exercicios: ExercicioDePrescricao[]) => void;
  cancelar: () => void;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const consultar = useCallback(() => modelos.listar(), [modelos]);
  const { resultado, recarregar } = useConsultaPrescricao(consultar);
  const [estado, setEstado] = useState<'carregando' | 'incompativel' | 'erro'>();
  const escolher = async ({ id, nome }: IdentidadePrescricao) => {
    setEstado('carregando');
    try {
      aplicar(nome, await modelos.carregar(id));
    } catch (erro) {
      setEstado(erro instanceof ModeloIncompativelError ? 'incompativel' : 'erro');
    }
  };
  return (
    <ContentCard>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.escolherModelo}</Text>
      {resultado.estado === 'carregando' || estado === 'carregando' ? <CarregandoPrescricao /> : null}
      {resultado.estado === 'erro' ? <FalhaPrescricao repetir={recarregar} /> : null}
      {resultado.estado === 'pronto' && !resultado.dados.length ? <Text style={estilos.texto}>{texto.nenhumModelo}</Text> : null}
      {resultado.estado === 'pronto' ? resultado.dados.map((item) => <SecondaryButton key={item.id} label={item.nome}
        disabled={estado === 'carregando'} onPress={() => { void escolher(item); }} />) : null}
      {estado === 'incompativel' || estado === 'erro' ? <Text accessibilityRole="alert" style={estilos.erro}>
        {estado === 'incompativel' ? texto.modeloIncompativel : texto.erro}
      </Text> : null}
      <SecondaryButton label={texto.cancelarEdicao} disabled={estado === 'carregando'} onPress={cancelar} />
    </ContentCard>
  );
}
