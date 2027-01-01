import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

import { assertJwtSecret } from './auth/jwt.config';
import { AppModule } from './app.module';
import { configurarAplicacao, validarAmbienteDeProducao } from './configuracao';

async function bootstrap() {
  validarAmbienteDeProducao(process.env);
  assertJwtSecret();
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configurarAplicacao(app, process.env);
  // SIGTERM do provedor: termina os pedidos em curso e fecha o banco. `useProcessExit` porque, como
  // processo 1 do contêiner, o sinal que o Nest reenvia a si mesmo seria ignorado pelo sistema.
  app.enableShutdownHooks(['SIGTERM', 'SIGINT'], { useProcessExit: true });

  const config = new DocumentBuilder()
    .setTitle('Academia API')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));

  await app.listen(process.env.PORT ?? 3000);
}

bootstrap();
