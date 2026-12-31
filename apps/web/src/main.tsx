import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { criarApiDeAlunos } from './api/alunos';
import { criarApiDeAvaliacoes } from './api/avaliacoes';
import { criarBuscaAutorizada } from './api/autorizado';
import { criarApiDeCadastros } from './api/cadastros';
import { criarCliente } from './api/cliente';
import { criarApiDoPiloto } from './api/piloto';
import { criarApiDePrescricoes } from './api/prescricoes';
import { criarApiDeSenha } from './api/senha';
import { App } from './App';
import { Sessao } from './sessao/sessao';

import './estilo.css';

const baseUrl = import.meta.env.VITE_API_URL?.trim() || '/api/v1';
const api = criarCliente(baseUrl);
const sessao = new Sessao(api, window.sessionStorage);
const buscar = criarBuscaAutorizada(sessao);
const cadastros = criarApiDeCadastros(baseUrl, buscar);
const piloto = criarApiDoPiloto(baseUrl, buscar);
const alunos = criarApiDeAlunos(baseUrl, buscar);
const prescricoes = criarApiDePrescricoes(baseUrl, buscar);
const avaliacoes = criarApiDeAvaliacoes(baseUrl, buscar);
const senha = criarApiDeSenha(baseUrl);

createRoot(document.getElementById('root')!).render(<StrictMode><App sessao={sessao} cadastros={cadastros} piloto={piloto} alunos={alunos} prescricoes={prescricoes} rascunhos={window.localStorage} avaliacoes={avaliacoes} senha={senha} /></StrictMode>);
