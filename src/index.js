import { createApp } from './app.js';

async function main() {
  const { app, config } = await createApp({ logger: true });
  await app.listen({ port: config.port, host: config.host });
}

main().catch((err) => {
  console.error('[SubScript] Fatal startup error:', err.message);
  process.exit(1);
});
