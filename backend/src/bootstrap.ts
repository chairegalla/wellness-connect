import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { APP_OPTIONS, configureApp } from './configure-app.js';

const DEFAULT_PORT = 3000;

export async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { ...APP_OPTIONS, bufferLogs: true });
  app.useLogger(app.get(Logger));
  configureApp(app);
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT ?? DEFAULT_PORT));
}
