import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';

import { buildCorsOriginMatcher, loadConfig } from './config.js';
import { buildFastifyLoggerOption } from './logger.js';
import { createEncryptionLayer } from './crypto/encryption.js';
import { createDatabase } from './db/database.js';
import { createAuthHelpers } from './auth/auth.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerNodeRoutes } from './routes/nodes.js';
import { registerGroupRoutes } from './routes/groups.js';
import { registerOverrideRoutes } from './routes/overrides.js';
import { registerSecretRoutes } from './routes/secrets.js';
import { registerScriptRoutes } from './routes/scripts.js';
import { registerPipelineRoutes } from './routes/pipelines.js';
import { registerUserRoutes } from './routes/users.js';
import { registerUserGroupRoutes } from './routes/userGroups.js';
import { registerSubscriptionRoutes } from './routes/subscriptions.js';
import { registerSourceRoutes } from './routes/sources.js';
import { createSubscriptionScheduler } from './services/subscriptionScheduler.js';
import { createGeoIpService } from './services/geoip.js';

export async function createApp(configOverrides = {}) {
  const config = loadConfig(configOverrides);
  const encryption = createEncryptionLayer(config.encryptionKey);
  const db = createDatabase(config.dbPath, encryption, {
    ownerUsername: config.ownerUsername,
    ownerPassword: config.ownerPassword,
  });
  const auth = createAuthHelpers(db, config);

  const loggerOption =
    configOverrides.logger === false
      ? false
      : buildFastifyLoggerOption({
          enabled: configOverrides.logger ?? false,
          format: config.loggerFormat,
          level: config.loggerLevel,
          stream: configOverrides.loggerStream,
        });

  const app = Fastify({
    logger: loggerOption,
    bodyLimit: 5 * 1024 * 1024,
    trustProxy: config.trustProxy,
  });

  await app.register(cors, {
    origin: buildCorsOriginMatcher(config.corsOrigin),
    credentials: true,
  });
  await app.register(cookie);

  const geoip = configOverrides.geoipService || createGeoIpService(config, app.log);
  geoip.start();

  const deps = { db, auth, config, geoip, sourceFetchImpl: configOverrides.sourceFetchImpl };
  registerAuthRoutes(app, deps);
  registerNodeRoutes(app, deps);
  registerGroupRoutes(app, deps);
  registerOverrideRoutes(app, deps);
  registerSecretRoutes(app, deps);
  registerScriptRoutes(app, deps);
  registerPipelineRoutes(app, deps);
  registerUserRoutes(app, deps);
  registerUserGroupRoutes(app, deps);
  registerSubscriptionRoutes(app, deps);
  registerSourceRoutes(app, deps);

  const scheduler = createSubscriptionScheduler(db, config, app.log);
  scheduler.start();

  const distDir = path.resolve(process.cwd(), 'frontend', 'dist');
  if (config.serveStaticFrontend && fs.existsSync(distDir)) {
    await app.register(fastifyStatic, {
      root: distDir,
      prefix: '/',
    });
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/') || request.url.startsWith('/sub/')) {
        return reply.code(404).send({ error: 'Not found' });
      }
      return reply.sendFile('index.html');
    });
  }

  app.addHook('onClose', async () => {
    await scheduler.stop();
    await geoip.stop();
    db.close();
  });

  return { app, db, config, scheduler, geoip };
}
