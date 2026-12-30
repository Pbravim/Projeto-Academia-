import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { criarBuscaAutorizada } from './api/autorizado';
import { criarApiDeCadastros } from './api/cadastros';
import { criarCliente } from './api/cliente';
import { App } from './App';
import { Sessao } from './sessao/sessao';

import './estilo.css';

const baseUrl = import.meta.env.VITE_API_URL ?? '/api/v1';
const api = criarCliente(baseUrl);
const sessao = new Sessao(api, window.sessionStorage);
const cadastros = criarApiDeCadastros(baseUrl, criarBuscaAutorizada(sessao));

createRoot(document.getElementById('root')!).render(<StrictMode><App sessao={sessao} cadastros={cadastros} /></StrictMode>);
