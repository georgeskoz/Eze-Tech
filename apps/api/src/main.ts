import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

const app = await NestFactory.create(AppModule);
app.enableShutdownHooks();
app.enableCors({ origin: process.env.ADMIN_ORIGIN?.split(',') ?? false });
const port = Number(process.env.API_PORT ?? 4000);
await app.listen(port);
console.log(`Eze-Tech API listening on :${port}`);
