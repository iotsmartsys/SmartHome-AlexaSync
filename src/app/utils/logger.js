const pino = require('pino');
const correlation = require('./correlation');

const service_name = process.env.MQTT_CLIENT_ID || 'smart-home-database-sync';
const env = process.env.NODE_ENV || process.env.ENV || 'development';
const usePretty = env !== 'production';
// por padrão, em ambientes de desenvolvimento queremos ver logs em nível debug
const defaultLogLevel = usePretty ? 'debug' : 'info';
const log_level = process.env.LOG_LEVEL || defaultLogLevel;

function serializeError(err) {
  if (!err || typeof err !== 'object') return { message: String(err) };
  return {
    type: err.name,
    message: err.message,
    stack: err.stack,
    code: err.code,
    status: err.response && err.response.status
  };
}

const serializers = { err: serializeError };

let baseLogger;
if (usePretty) {
  // transporte que utiliza pino-pretty (certifique-se de instalar pino-pretty em src/app/package.json)
  const transport = pino.transport({
    target: 'pino-pretty',
    options: {
      colorize: true,
      translateTime: 'yyyy-mm-dd HH:MM:ss.l',
      levelFirst: true,
      ignore: 'pid,hostname'
    }
  });

  baseLogger = pino({
    level: log_level,
    serializers,
    base: { service: service_name, env },
    messageKey: 'message',
    formatters: {
      level(label) {
        // mostra o nível em maiúsculas para maior destaque nos logs
        return { level: String(label).toUpperCase() };
      }
    }
  }, transport);
} else {
  baseLogger = pino({
    level: log_level,
    serializers,
    base: { service: service_name, env },
    messageKey: 'message',
    formatters: {
      level(label) {
        return { level: label };
      }
    }
  });
}

const methods = ['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'];
const logger = {};

function injectCorrelation(args) {
  const id = correlation.getId();
  if (!id) return args;

  const first = args[0];
  const isPlainObject = first && typeof first === 'object' && !Array.isArray(first) && !(first instanceof Error);
  if (isPlainObject) {
    const meta = Object.assign({ correlationId: id }, first);
    const rest = args.slice(1);
    return [meta, ...rest];
  }

  return [{ correlationId: id }, ...args];
}

methods.forEach((m) => {
  logger[m] = (...args) => baseLogger[m](...injectCorrelation(args));
});

logger.log = (...args) => baseLogger.info(...injectCorrelation(args));

logger.child = (...args) => baseLogger.child(...args);
logger.level = baseLogger.level;
logger.flush = baseLogger.flush ? baseLogger.flush.bind(baseLogger) : undefined;

module.exports = logger;
