const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const clientSource = fs.readFileSync(path.resolve(__dirname, '../mqtt/client.js'), 'utf8');

const appDir = path.resolve(__dirname, '..');
const configPath = path.join(appDir, 'utils/config.js');
const secretDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alexa-sync-secrets-'));
const mqttSecret = path.join(secretDir, 'mqtt-password');
const alexaSecret = path.join(secretDir, 'alexa-api-key');
fs.writeFileSync(mqttSecret, 'synthetic-mqtt-password\n');
fs.writeFileSync(alexaSecret, 'synthetic-alexa-key\n');
after(() => fs.rmSync(secretDir, { recursive: true, force: true }));

function loadConfig(extra = {}) {
  const script = `try { const c = require(${JSON.stringify(configPath)}); process.stdout.write(JSON.stringify(c)); process.exit(0); } catch (e) { process.stderr.write(e.message); process.exit(2); }`;
  return spawnSync(process.execPath, ['-e', script], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, ...extra }
  });
}

const productionEnv = {
  NODE_ENV: 'production', MQTT_HOST: 'mqtt.example', MQTT_PORT: '1883', MQTT_PROTOCOL: 'mqtt',
  MQTT_USERNAME: 'synthetic-user', MQTT_AUTH_MODE: 'username_password',
  MQTT_PASSWORD_FILE: mqttSecret, API_ALEXA_KEY_FILE: alexaSecret
};

test('Production loads manifest environment names and secret files', () => {
  const result = loadConfig(productionEnv);
  assert.equal(result.status, 0, result.stderr);
  const config = JSON.parse(result.stdout);
  assert.equal(config.host_name_mqtt, 'mqtt.example');
  assert.equal(config.host_port_mqtt, 1883);
  assert.equal(config.mqtt_topic, 'device/updated');
  assert.equal(config.mqtt_topic_capability_updated, 'capability/updated');
  assert.equal(config.mqtt_topic_capability_removed, 'capability/removed');
  assert.equal(config.mqtt_user_name, 'synthetic-user');
  assert.equal(config.mqtt_password, 'synthetic-mqtt-password');
  assert.equal(config.api_alexa_key, 'synthetic-alexa-key');
});

test('required secrets reject missing, empty and unreadable files safely', () => {
  const empty = path.join(secretDir, 'empty');
  fs.writeFileSync(empty, '  \n');
  for (const [variable, name, file] of [
    ['MQTT_PASSWORD_FILE', 'MQTT_PASSWORD_FILE', path.join(secretDir, 'missing')],
    ['MQTT_PASSWORD_FILE', 'MQTT_PASSWORD_FILE', empty],
    ['MQTT_PASSWORD_FILE', 'MQTT_PASSWORD_FILE', secretDir],
    ['API_ALEXA_KEY_FILE', 'API_ALEXA_KEY_FILE', path.join(secretDir, 'missing-alexa')],
    ['API_ALEXA_KEY_FILE', 'API_ALEXA_KEY_FILE', empty],
    ['API_ALEXA_KEY_FILE', 'API_ALEXA_KEY_FILE', secretDir]
  ]) {
    const result = loadConfig({ ...productionEnv, [variable]: file });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, new RegExp(name));
    assert.doesNotMatch(result.stderr, /synthetic-mqtt-password|synthetic-alexa-key/);
  }
});

test('anonymous auth omits credentials and still requires Alexa key file in Production', () => {
  const result = loadConfig({ NODE_ENV: 'production', MQTT_HOST: 'mqtt.example', MQTT_AUTH_MODE: 'anonymous', API_ALEXA_KEY_FILE: alexaSecret });
  assert.equal(result.status, 0, result.stderr);
  const config = JSON.parse(result.stdout);
  assert.equal(config.mqtt_user_name, undefined);
  assert.equal(config.mqtt_password, undefined);
  assert.equal(config.mqtt_auth_mode, 'anonymous');
});

test('Production rejects invalid auth and missing secret file paths', () => {
  const invalid = loadConfig({ ...productionEnv, MQTT_AUTH_MODE: 'auto' });
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /MQTT_AUTH_MODE inválida/);
  const noSecretPath = loadConfig({ ...productionEnv, MQTT_PASSWORD_FILE: '' });
  assert.notEqual(noSecretPath.status, 0);
  assert.match(noSecretPath.stderr, /MQTT_PASSWORD_FILE/);
  const noAlexaPath = loadConfig({ ...productionEnv, API_ALEXA_KEY_FILE: '' });
  assert.notEqual(noAlexaPath.status, 0);
  assert.match(noAlexaPath.stderr, /API_ALEXA_KEY_FILE/);
});

test('Development preserves local environment credential configuration', () => {
  const result = loadConfig({ NODE_ENV: 'development', MQTT_HOST: 'localhost', MQTT_USERNAME: 'local-user', MQTT_PASSWORD_FILE: mqttSecret, API_ALEXA_KEY_FILE: alexaSecret });
  assert.equal(result.status, 0, result.stderr);
  const config = JSON.parse(result.stdout);
  assert.equal(config.mqtt_password, 'synthetic-mqtt-password');
  assert.equal(config.api_alexa_key, 'synthetic-alexa-key');
});

test('MQTT client log output does not serialize credentials', () => {
  assert.doesNotMatch(clientSource, /logger\.info\(\{\s*mqtt_options:\s*options/);
  assert.doesNotMatch(clientSource, /logger\.(?:info|error)\([^\n]*(?:mqtt_password|mqtt_user_name|options)/);
});
