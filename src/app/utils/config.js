const fs = require('node:fs');

const env = String(process.env.NODE_ENV || process.env.ENV || 'development').toLowerCase();
const isProduction = env === 'production';

function required(value, name) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Configuração obrigatória ausente ou vazia: ${name}`);
  }
  return value.trim();
}

function readSecretFile(filePath, name, mandatory) {
  if (!filePath) {
    if (mandatory) throw new Error(`Caminho de arquivo obrigatório ausente: ${name}`);
    return undefined;
  }
  try {
    const value = fs.readFileSync(required(filePath, name), 'utf8').replace(/\r?\n$/, '');
    return required(value, name);
  } catch (err) {
    if (err.message.startsWith('Configuração obrigatória') || err.message.startsWith('Caminho de arquivo')) throw err;
    throw new Error(`Não foi possível ler arquivo obrigatório de configuração ${name}: ${err.code || 'erro de leitura'}`);
  }
}

const host_name_mqtt = required(process.env.MQTT_HOST, 'MQTT_HOST');
const host_port_mqtt = Number(process.env.MQTT_PORT || 1883);
if (!Number.isInteger(host_port_mqtt) || host_port_mqtt < 1 || host_port_mqtt > 65535) {
  throw new Error('Configuração MQTT_PORT inválida');
}
const mqtt_protocol = process.env.MQTT_PROTOCOL || 'mqtt';
const mqtt_client_id = process.env.MQTT_CLIENT_ID || 'alexa_sync_local-client';
const mqtt_auth_mode = process.env.MQTT_AUTH_MODE || (isProduction ? '' : 'username_password');
if (!['username_password', 'anonymous'].includes(mqtt_auth_mode)) {
  throw new Error('Configuração MQTT_AUTH_MODE inválida; use username_password ou anonymous');
}

let mqtt_user_name;
let mqtt_password;
if (mqtt_auth_mode === 'username_password') {
  mqtt_user_name = required(process.env.MQTT_USERNAME, 'MQTT_USERNAME');
  mqtt_password = readSecretFile(process.env.MQTT_PASSWORD_FILE, 'MQTT_PASSWORD_FILE', true);
}

const api_url = process.env.API_URL;
const api_key = process.env.API_KEY || '';
const api_authorization = process.env.API_AUTHORIZATION || '';
const api_alexa_url = process.env.API_ALEXA_URL || '';
const api_alexa_key = readSecretFile(process.env.API_ALEXA_KEY_FILE, 'API_ALEXA_KEY_FILE', isProduction);
if (isProduction) required(api_alexa_key, 'API_ALEXA_KEY_FILE');

module.exports = {
  host_name_mqtt, host_port_mqtt, mqtt_protocol, mqtt_auth_mode,
  api_url,
  mqtt_topic: process.env.MQTT_TOPIC || 'device/updated',
  mqtt_topic_capability_updated: process.env.MQTT_TOPIC_CAPABILITY_UPDATED || 'capability/updated',
  mqtt_topic_capability_removed: process.env.MQTT_TOPIC_CAPABILITY_REMOVED || 'capability/removed',
  mqtt_user_name, mqtt_password, mqtt_client_id,
  api_key, api_authorization, api_alexa_url, api_alexa_key
};
