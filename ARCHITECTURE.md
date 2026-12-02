# SmartHome Alexa Sync

## Responsabilidade e fluxo

O serviço encaminha mudanças e eventos de capabilities do SmartHome para a API Alexa. Ele não é a fonte de estado dos dispositivos.

1. `app/app.js` compõe o cliente MQTT e registra os handlers.
2. `app/mqtt/client.js` abre a conexão MQTT e mantém a reconexão automática do MQTT.js.
3. `app/mqtt/handlers.js` assina os três tópicos e encaminha cada mensagem ao handler correspondente.
4. Os handlers convertem JSON, consultam capabilities em `managers/capabilities.js` quando necessário e selecionam atualizações elegíveis para Alexa.
5. `managers/alexa.js` converte estados e envia chamadas HTTP para a API Alexa.
6. `utils/config.js` valida a configuração na carga do processo; `utils/logger.js` acrescenta correlação e registra eventos estruturados.

As dependências externas em execução são MQTT.js, Axios e Pino. O broker, a API de dispositivos e a API Alexa ficam fora do processo. Node.js 20 é a versão mínima declarada e a imagem usa Node 20. O código usa CommonJS; `node:test` é nativo e não requer biblioteca adicional.

## Achados do diagnóstico

| Severidade | Achado | Impacto |
| --- | --- | --- |
| Alta | Erros Axios podem carregar `config.headers`, que contém credenciais das APIs. | Serializar o erro original pode expor chaves em logs. O logger agora registra apenas tipo, mensagem, stack, código e status. |
| Alta | A configuração estava dividida entre dois `package.json`; o build Docker usava outro conjunto e não tinha lockfile dentro do contexto `src/`. | Instalações local e de produção podiam divergir. Há agora um manifesto e lockfile dentro do contexto de build, com `npm ci`. |
| Média | O processo não fechava explicitamente a conexão MQTT ao receber SIGINT/SIGTERM. | O container podia terminar sem concluir o encerramento MQTT. Agora os sinais encerram o cliente uma única vez. |
| Média | `reportAlexaValueChange` atribuía payload a uma variável global implícita. | Chamadas concorrentes podiam sobrescrever estado compartilhado. A variável agora é local; o payload enviado não mudou. |
| Média | `managers/devices.js` importa `utils/platform.js`, arquivo que não existe. | Esse módulo falha ao ser carregado e não está integrado ao fluxo atual do Alexa Sync. |
| Média | O mapper de discovery percorre `properties` com `for...in`, mas usa cada índice como se fosse um objeto de propriedade. | Se esse caminho voltar a ser conectado, a criação do dispositivo não produzirá as propriedades pretendidas. |
| Média | `mqtt/publisher.js` lê `mqtt_publish_topic`, que não é exportado pela configuração, e não há chamadas para esse publisher. | O módulo não publica em um tópico válido se for usado. Nenhum tópico foi inferido nem adicionado. |
| Baixa | O cache de capabilities não tem expiração nem invalidação explícita. | Atualizações podem permanecer em memória até o processo reiniciar. |
| Baixa | Há logging de payloads e capacidades completos em nível info/debug em alguns managers. | Pode gerar volume elevado e registrar dados operacionais além do necessário. |

Os dois componentes desconectados (`devices.js` e `publisher.js`) e a política de invalidação do cache foram documentados, sem alterar contratos funcionais ou inferir comportamento pretendido. A separação atual já tem módulos pequenos para cliente, handlers, managers e utilitários; uma migração para DI container, classes ou camadas adicionais não resolveria um problema demonstrado.

## Decisões e convenções reutilizáveis

- Mantenha configuração num único módulo e valide-a antes de abrir conexões. Arquivos `*_FILE` devem ser lidos pelo processo Node.js com `node:fs`, sem exportar o conteúdo para environment.
- Diferencie erros locais de configuração (falha na inicialização) de erros de rede (eventos e reconexão do cliente).
- Não registre objetos de opções de conexão, headers, tokens ou erros HTTP completos. Projete os campos de erro explicitamente.
- Componha dependências na entrada do processo. Use injeção por função apenas onde permita testar sem serviço externo.
- Mantenha o fluxo de mensagem simples: roteamento por tópico, parse na fronteira, chamada de manager e tratamento explícito de erro.
- Adicione classe, interface, camada ou dependência somente quando resolver acoplamento ou comportamento concreto. Serviços maiores podem precisar de limites adicionais; este exemplo não os prescreve.
- Preserve a reconexão fornecida pelo MQTT.js e feche a conexão de forma cooperativa durante o encerramento do processo.

## Contrato de configuração

O manifest consultado é `Infra-IoT/enviroments/prod/apps/stack.alexa.yml`, no branch `spec/environment-secrets-migration` do checkout Infra-IoT. Para `service-sync`, ele declara:

| Nome | Valor/caminho no manifest | Uso |
| --- | --- | --- |
| `MQTT_HOST` | `mqtt_emqx` | Host do broker |
| `MQTT_PORT` | `1883` | Porta do broker |
| `MQTT_PROTOCOL` | `mqtt` | Protocolo |
| `MQTT_USERNAME` | `smarthome-alexa-sync` | Usuário MQTT |
| `MQTT_AUTH_MODE` | `username_password` | Modo de autenticação |
| `MQTT_PASSWORD_FILE` | `/run/secrets/mqtt-password` | Arquivo Docker Secret para senha MQTT |
| `MQTT_CLIENT_ID` | `smarthome-alexa-sync` | Client ID |
| `API_URL` | `http://devices_api:8080/api/v1/` | API de dispositivos |
| `API_ALEXA_URL` | endpoint HTTPS definido no manifest | API Alexa |
| `API_ALEXA_KEY_FILE` | `/run/secrets/alexa-api-key` | Arquivo Docker Secret para chave Alexa |
| `NODE_ENV` | `production` | Modo de execução |
| `LOG_LEVEL` | `error` | Nível de log |

O manifest não declara variáveis de tópicos. A aplicação preserva seus tópicos atuais e defaults locais (`device/updated`, `capability/updated`, `capability/removed`); isso é uma configuração preexistente da aplicação, não uma propriedade inferida do manifest.

Em Production, `MQTT_HOST`, modo de autenticação, `MQTT_USERNAME` quando aplicável, arquivo da senha no modo `username_password` e arquivo da chave Alexa são validados antes de conectar. Os modos aceitos são `username_password` e `anonymous`; não existe downgrade automático. Em Development, arquivos locais são aceitos pelos mesmos `*_FILE`, sem depender de Docker Swarm. A chave Alexa continua opcional fora de Production.

## Desenvolvimento e qualidade

Executar a partir de `src/`:

```sh
npm ci
npm test
npm start
```

Para carregar o `.env` local mantido na raiz do repositório, use `make run` após `npm ci` em `src/`. O `.env` não deve conter credenciais versionadas.

Os testes usam arquivos temporários sintéticos, exercitam validação de configuração, startup, encerramento e segurança de logs, e não abrem conexões externas. `pino-pretty` é dependência de desenvolvimento; a imagem de produção instala somente dependências de runtime.

## Limites e acompanhamento

- A reconexão padrão do MQTT.js cobre falha/queda de rede. O comportamento de retry para CONNACK recusado depende da opção `reconnectOnConnackError`; esta referência preserva o default da biblioteca e não transforma credenciais inválidas em retry infinito.
- O fluxo de descoberta de devices e o publisher não fazem parte do caminho atualmente conectado. Antes de integrá-los, é necessário definir o utilitário de plataforma, o contrato do tópico e testes de payload.
- O cache em memória é simples e apropriado a uma réplica; não oferece consistência distribuída.
- Build Docker não foi executado no ambiente de implementação quando o CLI Docker não estava disponível. O workflow do repositório constrói a imagem em Pull Requests.

## Referências técnicas

- [Node.js test runner](https://nodejs.org/api/test.html): runner nativo `node:test`.
- [Node.js process signals](https://nodejs.org/api/process.html#signal-events): tratamento de sinais no ciclo de vida do processo.
- [MQTT.js](https://github.com/mqttjs/MQTT.js): opções de reconexão e encerramento do cliente.
- [npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci): instalação reproduzível a partir do lockfile.
