import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';

/**
 * TRUST_PROXY: reverse proxy (nginx г.м.)-ийн ард ажиллахад req.ip-ийг X-Forwarded-For-оос авах.
 * Тоо (proxy hop-ийн тоо, жишээ нь 1) эсвэл express-ийн утга ('loopback', '10.0.0.0/8').
 * Тохируулаагүй бол proxy header-т итгэхгүй — нэвтрэлтийн rate limit, audit IP үүнээс хамаарна.
 */
function trustProxySetting(): number | string | undefined {
  const raw = process.env.TRUST_PROXY?.trim();
  if (!raw) return undefined;
  return /^\d+$/.test(raw) ? Number(raw) : raw;
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const trustProxy = trustProxySetting();
  if (trustProxy !== undefined) app.set('trust proxy', trustProxy);
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.enableCors({ origin: process.env.WEB_ORIGIN ?? 'http://localhost:5173', credentials: true });
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT ?? 3000));
}
void bootstrap();
