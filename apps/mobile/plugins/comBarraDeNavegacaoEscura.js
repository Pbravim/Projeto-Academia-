// Config plugin local: a barra de navegação do Android fica igual em todas as janelas (#309).
//
// Cada `Modal` é uma janela própria, que o React Native põe de borda a borda. Sem estes itens o
// Android aplica nela o véu de contraste e escolhe os ícones pelo modo claro/escuro. Com eles, a
// barra fica transparente sobre o que o app desenha embaixo (o rodapé escuro), com ícones claros.
// O tema do `Modal` não redefine os dois, então herda o `AppTheme`.
const { AndroidConfig, withAndroidStyles } = require('expo/config-plugins');

// `values/styles.xml` basta: um Android anterior ao atributo o ignora.
const ITENS = [
  { name: 'android:enforceNavigationBarContrast', targetApi: '29' },
  { name: 'android:windowLightNavigationBar', targetApi: '27' },
];

function aplicarBarraDeNavegacaoEscura(estilos) {
  // O `styles.xml` do template não declara o prefixo usado por `tools:targetApi`.
  estilos.resources.$ = { ...estilos.resources.$, 'xmlns:tools': 'http://schemas.android.com/tools' };
  return ITENS.reduce(
    (xml, { name, targetApi }) =>
      AndroidConfig.Styles.assignStylesValue(xml, {
        add: true, parent: AndroidConfig.Styles.getAppThemeGroup(), name, targetApi, value: 'false',
      }),
    estilos,
  );
}

function comBarraDeNavegacaoEscura(config) {
  return withAndroidStyles(config, (mod) => {
    mod.modResults = aplicarBarraDeNavegacaoEscura(mod.modResults);
    return mod;
  });
}

module.exports = comBarraDeNavegacaoEscura;
module.exports.aplicarBarraDeNavegacaoEscura = aplicarBarraDeNavegacaoEscura;
