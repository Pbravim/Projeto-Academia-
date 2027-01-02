import { describe, expect, it } from 'vitest';

import app from '../../app.json';
import { aplicarBarraDeNavegacaoEscura } from '../../plugins/comBarraDeNavegacaoEscura';

type Estilos = Parameters<typeof aplicarBarraDeNavegacaoEscura>[0];

/** Como o `styles.xml` do template do Expo chega ao plugin, sem o `xmlns:tools`. */
const doTemplate = (): Estilos => ({
  resources: {
    style: [
      {
        $: { name: 'AppTheme', parent: 'Theme.AppCompat.DayNight.NoActionBar' },
        item: [{ $: { name: 'android:editTextBackground' }, _: '@drawable/rn_edit_text_material' }],
      },
      { $: { name: 'Theme.App.SplashScreen', parent: 'AppTheme' }, item: [] },
    ],
  },
});

const itensDoTema = (estilos: Estilos) =>
  estilos.resources.style!.find((s) => s.$.name === 'AppTheme')!.item.map((i) => [i.$.name, i._]);

const ESPERADOS = [
  ['android:editTextBackground', '@drawable/rn_edit_text_material'],
  ['android:enforceNavigationBarContrast', 'false'],
  ['android:windowLightNavigationBar', 'false'],
];

describe('plugin da barra de navegação', () => {
  it('acrescenta os dois itens ao AppTheme e preserva o que já havia', () => {
    const estilos = aplicarBarraDeNavegacaoEscura(doTemplate());
    expect(itensDoTema(estilos)).toEqual(ESPERADOS);
    expect(estilos.resources.style).toHaveLength(2);
    expect(estilos.resources.style![0].$.parent).toBe('Theme.AppCompat.DayNight.NoActionBar');
    expect(estilos.resources.style![1]).toEqual(doTemplate().resources.style![1]);
  });

  it('rodar duas vezes não duplica itens', () => {
    const estilos = aplicarBarraDeNavegacaoEscura(aplicarBarraDeNavegacaoEscura(doTemplate()));
    expect(itensDoTema(estilos)).toEqual(ESPERADOS);
  });

  it('corrige um valor contrário que já esteja no tema', () => {
    const entrada = doTemplate();
    entrada.resources.style![0].item.push({ $: { name: 'android:windowLightNavigationBar' }, _: 'true' });
    expect(itensDoTema(aplicarBarraDeNavegacaoEscura(entrada))).toEqual([
      ESPERADOS[0], ESPERADOS[2], ESPERADOS[1],
    ]);
  });

  it('declara o prefixo tools, sem o qual o targetApi deixaria o XML inválido', () => {
    const estilos = aplicarBarraDeNavegacaoEscura(doTemplate());
    expect(estilos.resources.$).toEqual({ 'xmlns:tools': 'http://schemas.android.com/tools' });
    const alvos = estilos.resources.style![0].item.map((i) => i.$['tools:targetApi']);
    expect(alvos).toEqual([undefined, '29', '27']);
  });

  it('está registrado no app.json', () => {
    expect(app.expo.plugins).toContain('./plugins/comBarraDeNavegacaoEscura');
  });
});
