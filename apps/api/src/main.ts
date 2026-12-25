import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

// rawBody: the Stripe webhook needs the exact bytes Stripe sent to check its signature.
const app = await NestFactory.create(AppModule, { rawBody: true });
app.enableShutdownHooks();
app.enableCors({ origin: process.env.ADMIN_ORIGIN?.split(',').map((o) => o.trim().replace(/\/$/, '')) ?? false });
// PORT is set by the hosting service (Render); API_PORT for local runs.
const port = Number(process.env.PORT ?? process.env.API_PORT ?? 4000);
await app.listen(port);
console.log(`Eze-Tech API listening on :${port}`);
