import { createHash } from 'node:crypto';

// O navegador recebe a credencial no fragmento, fora da requisição HTTP.
const script = `
const en = navigator.language.toLowerCase().startsWith('en');
const text = (id, value) => { document.getElementById(id).textContent = value; };
if (en) {
  document.documentElement.lang = 'en';
  document.title = 'Coaching invitation';
  text('title', document.title);
  text('help', 'Use the Projeto Academia app on your phone. If it does not open, install the app and reopen the email link.');
  text('invalid', 'Invalid link. Ask your trainer for a new invitation.');
  text('open', 'Open in Projeto Academia');
}
const fragment = location.hash;
history.replaceState(null, '', location.pathname);
if (/^#token=[a-f0-9]{64}$/.test(fragment)) {
  const open = document.getElementById('open');
  open.href = 'academia://convite' + fragment;
  open.hidden = false;
  document.getElementById('invalid').hidden = true;
}
`;

export const conviteCsp = `default-src 'none'; script-src 'sha256-${createHash('sha256').update(script).digest('base64')}'; base-uri 'none'; frame-ancestors 'none'`;

export const abrirConviteHtml = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Convite de acompanhamento</title>
</head>
<body><main>
  <h1 id="title">Convite de acompanhamento</h1>
  <p id="help">Use o app Projeto Academia no celular. Se ele não abrir, instale o app e abra novamente o link do e-mail.</p>
  <p id="invalid" role="status">Link inválido. Peça um novo convite ao seu personal.</p>
  <p><a id="open" hidden>Abrir no Projeto Academia</a></p>
  <noscript>Ative o JavaScript para abrir o convite. / Enable JavaScript to open the invitation.</noscript>
</main><script>${script}</script></body>
</html>`;
