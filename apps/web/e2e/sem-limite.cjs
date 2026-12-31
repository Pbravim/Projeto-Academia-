// Só para a suíte no navegador (carregado com `node -r`): o limite de pedidos por IP da autenticação
// (10 renovações por minuto) derrubaria testes que recarregam a página. O limite tem teste próprio na API.
const { ThrottlerGuard } = require(require.resolve('@nestjs/throttler', { paths: [process.cwd()] }));
ThrottlerGuard.prototype.canActivate = async () => true;
