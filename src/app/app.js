const { createClient } = require('./mqtt/client');
const { registerHandlers } = require('./mqtt/handlers');
const logger = require('./utils/logger');

function start(dependencies = {}) {
  const makeClient = dependencies.createClient || createClient;
  const setupHandlers = dependencies.registerHandlers || registerHandlers;
  const client = makeClient();
  setupHandlers(client);
  return client;
}

function installShutdownHandlers(client, processRef = process) {
  let stopping = false;
  const shutdown = (signal) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'Encerrando cliente MQTT');
    client.end(false, {}, (err) => {
      if (err) {
        logger.error({ err }, 'Falha ao encerrar cliente MQTT');
      } else {
        logger.info('Cliente MQTT encerrado');
      }
    });
  };

  processRef.once('SIGINT', shutdown);
  processRef.once('SIGTERM', shutdown);
}

// Inicia imediatamente quando executado diretamente
if (require.main === module) {
  installShutdownHandlers(start());
}

module.exports = { start, installShutdownHandlers };

