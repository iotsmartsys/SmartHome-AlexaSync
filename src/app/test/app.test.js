const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const secretDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alexa-sync-app-'));
const mqttSecret = path.join(secretDir, 'mqtt-password');
const alexaSecret = path.join(secretDir, 'alexa-api-key');
fs.writeFileSync(mqttSecret, 'synthetic-password');
fs.writeFileSync(alexaSecret, 'synthetic-api-key');
after(() => fs.rmSync(secretDir, { recursive: true, force: true }));
Object.assign(process.env, {
  NODE_ENV: 'production', MQTT_HOST: 'mqtt.invalid', MQTT_AUTH_MODE: 'username_password',
  MQTT_USERNAME: 'synthetic-user', MQTT_PASSWORD_FILE: mqttSecret,
  API_ALEXA_KEY_FILE: alexaSecret
});

const { start, installShutdownHandlers } = require('../app');
const logger = require('../utils/logger');
logger.info = () => {};
logger.error = () => {};

test('startup creates the client, registers handlers, and returns the client', () => {
  const order = [];
  const client = {};
  const result = start({
    createClient: () => { order.push('create'); return client; },
    registerHandlers: (registeredClient) => { order.push(registeredClient === client ? 'register' : 'wrong-client'); }
  });
  assert.deepEqual(order, ['create', 'register']);
  assert.equal(result, client);
});

test('shutdown ends MQTT once when a termination signal arrives', () => {
  const processRef = new EventEmitter();
  const calls = [];
  const client = {
    end: (...args) => {
      calls.push(args.slice(0, 2));
      args[2](null);
    }
  };

  installShutdownHandlers(client, processRef);
  processRef.emit('SIGTERM');
  processRef.emit('SIGINT');

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], [false, {}]);
});

test('structured error logs omit Axios headers that can contain credentials', () => {
  const loggerPath = path.resolve(__dirname, '../utils/logger.js');
  const script = `const logger = require(${JSON.stringify(loggerPath)}); const secret = 'synthetic-secret-value'; const err = Object.assign(new Error('request failed'), { config: { headers: { 'x-internal-key': secret, Authorization: secret } } }); logger.error({ err }, 'request failed');`;
  const result = spawnSync(process.execPath, ['-e', script], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, NODE_ENV: 'production' }
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /request failed/);
  assert.doesNotMatch(result.stdout, /synthetic-secret-value/);
});
