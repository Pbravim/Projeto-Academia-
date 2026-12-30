import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { criarCliente } from './api/cliente';
import { App } from './App';
import { Sessao } from './sessao/sessao';

import './estilo.css';

const api = criarCliente(import.meta.env.VITE_API_URL ?? '/api/v1');
const sessao = new Sessao(api, window.sessionStorage);

createRoot(document.getElementById('root')!).render(<StrictMode><App sessao={sessao} /></StrictMode>);
