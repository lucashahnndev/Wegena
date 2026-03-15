# Arquitetura Do Motor

Este documento descreve o motor do sistema como ele funciona hoje: engine, supervisor, validacao e camadas de controle.

## Visao geral

O Wegena e dividido em quatro blocos:

1. `engine/`
2. `demo/`
3. `server/`
4. recursos compartilhados em `presets/`, `examples/` e `templates/`

Cada bloco tem uma responsabilidade clara, mas o centro do projeto e o engine de particulas.

## 1. Engine visual

Arquivo principal: `engine/engine.js`

O `WegenaEngine` e um engine de particulas em Three.js. Ele cria:

- cena
- camera
- renderer
- buffers de posicao e cor
- materiais shader
- background procedural
- modos extras como metaballs e line connections

Mais importante do que a lista de recursos e a proposta: o Wegena usa particulas como unidade estrutural da tela. Interface, atmosfera, massa visual e movimento nascem do mesmo substrato.

### Estado interno importante

O engine guarda estado em `config` e `visualState`.

`config` concentra parametros globais:

- `particleCount`
- `activeCount`
- `baseColor`
- `glowColor`
- `lerpSpeed`
- `friction`

`visualState` concentra comportamento runtime:

- modo atual da cena
- transicao
- mouse
- clock
- camera e navegacao
- `env`
- `updaters`
- `onUpdate`
- ultimo payload aplicado

### API usada pelo scene script

A superficie real mais importante e:

- `setBackground(descriptor)`
- `setFOV(number)`
- `setDensity(number, rerender)`
- `setParticleSize(number)`
- `setParticleMaterial(number)`
- `setParticleRangeMaterial(start, end, typeIndex)`
- `setMetaballs(enabled, blur, threshold)`
- `setLineConnections(enabled, maxDist)`
- `composeStarfield()`
- `composeOrb(data, rangeStart, rangeEnd)`
- `matrixToPoints(data, rangeStart, rangeEnd)`
- `pathToPoints(data, rangeStart, rangeEnd)`
- `textToPoints(text, rangeStart, rangeEnd)`
- `resetNavigation()`

Tambem e possivel manipular arrays internos para cenas mais ricas:

- `basePositions`
- `targetPositions`
- `targetColors`
- `roles`
- `config.activeCount`

### Aplicacao de script

O metodo `applySceneScriptSource(scriptSource)`:

1. cria um `Function(...)`
2. executa o fonte em runtime
3. le `module.exports`
4. aceita uma funcao ou um objeto com `run(engine)`
5. le metadados opcionais de versao (`scriptVersion`, `engineVersion`, `sceneScriptApiVersion`)
6. valida compatibilidade com a versao atual do runtime
7. limpa parte do estado anterior
8. chama `handler(this)`

Isso significa que o formato oficial da cena hoje e um modulo CommonJS simples, com metadados opcionais de versao acoplados a funcao exportada.

### Pontos de biblioteca ja expostos

Hoje o engine ja oferece alguns pontos formais que ajudam no modo biblioteca:

- `destroy()`
- `handleResize()`
- `runScript()`
- `loadSceneScript()`
- `getRenderSnapshot()`
- `getRuntimeInfo()`
- `setControlsManager()`
- `getControlsManager()`
- `getPresetRegistry()`
- `setPresetRegistry()`

## 2. Camada de controles

Arquivo principal: `engine/controls.js`

Essa camada concentra a navegacao base do viewport fora da demo.

Hoje ela ja cobre:

- drag de navegacao
- zoom por wheel e botoes
- reset de camera
- seletor de modo orbit / fly
- gizmo de orientacao
- resize
- destroy e cleanup de listeners

A direcao arquitetural e que essa camada vire um ponto opcional de biblioteca consumido tanto pela demo quanto por usos externos do engine.

## 3. Interface web

Arquivos principais:

- `demo/index.html`
- `demo/ui.js`
- `demo/style.css`

A interface entrega tres areas:

- chat para operar o motor por linguagem natural
- viewport do engine
- inspectors e ferramentas manuais

### Responsabilidades do `ui.js`

- carregar sessoes existentes
- trocar entre conversas
- criar nova sessao
- chamar `/api/ai/scene`
- aplicar scripts retornados
- restaurar versoes anteriores
- sincronizar controles do inspector com o engine
- alimentar o estado visual do viewport
- atuar como consumidor da camada `controls.js`

### Fluxo de sessao na UI

1. a UI pede `/api/session/list`
2. ao abrir uma sessao, chama `/api/session/state`
3. ao gerar uma nova cena, chama `/api/session/init` se necessario
4. depois chama `/api/ai/scene`
5. ao receber `result.script`, aplica no engine

## 4. API FastAPI

Arquivo principal: `server/server_fastapi.py`

Entrada canonica de execucao:

- `./run.sh`
- `python3 server/server_fastapi.py`

A API e a camada de orquestracao entre UI, providers e supervisor. Ela nao define o diferencial do produto; ela so expõe e coordena o motor.

### O que ela faz

- carrega `.env`
- escolhe provider e modelo
- monta o prompt de sistema
- chama OpenAI ou Gemini
- exige resposta em JSON estruturado
- salva novas versoes do script
- valida a saida
- expõe estado das sessoes

### Endpoints

`GET /api/ai/config`

- informa provider default
- informa modelos permitidos
- informa presets disponiveis

`GET /api/session/list`

- lista sessoes persistidas em `temp_sessions`

`GET /api/session/state`

- devolve script atual, memoria, feedback de validacao e versoes

`POST /api/session/init`

- cria uma sessao logica nova

`POST /api/session/preset`

- aplica um preset real ao script da sessao

`POST /api/session/validate`

- executa a validacao do script salvo

`POST /api/session/metadata`

- atualiza memoria auxiliar da sessao

`POST /api/ai/scene`

- endpoint principal da camada de geracao por linguagem natural

## 5. Supervisor de sessao

Arquivo principal: `server/scene_supervisor.py`

O supervisor cuida da persistencia local. Ele cria e mantem:

- diretório da sessao
- `memory.json`
- historico de cenas versionadas como pacote
- validacao por arquivo
- diff entre versoes

### Estrutura de pastas por sessao

```text
temp_sessions/<sessionId>/
├── memory.json
└── scenes/
    ├── v1/
    │   ├── scene-script.js
    │   ├── scene-metadata.json
    │   └── screenshot.png
    ├── v2/
    │   ├── scene-script.js
    │   ├── scene-metadata.json
    │   └── screenshot.png
    └── ...
```

### Memoria da sessao

O `memory.json` guarda contexto de trabalho:

- `goal`
- `scene_spec`
- `style_intent`
- `scene_plan`
- `scene_nodes`
- `design_rationale`
- `change_summary`
- `technical_notes`
- `next_focus`
- `prompt_history`
- `last_validation_feedback`
- `attempts`
- `status`
- `version`

Isso ajuda a iteracao sem depender apenas do ultimo prompt.

## 5. Validacao e sandbox

Arquivos:

- `server/validator.js`
- `server/script_compiler.js`

### `validator.js`

O validator atual valida dois formatos historicos:

- `scene json`
- `scene script` em JavaScript

Para `scene script`, ele:

1. monta um sandbox com `vm`
2. cria um mock de engine
3. executa o source
4. verifica se `module.exports` e funcao
5. chama a funcao exportada dentro do sandbox

Se o script quebrar em runtime, a iteracao e rejeitada.

### `script_compiler.js`

Esse arquivo existe como ponte com um formato declarativo antigo. Ele ainda e util como referencia, mas o fluxo principal do projeto hoje nao depende dele.

## 6. Pipeline da camada de IA

O fluxo da geracao e:

1. usuario envia prompt
2. API consulta estado da sessao
3. API monta mensagens com:
   - prompt do sistema
   - guia do engine
   - guia do scene script
   - script atual
   - feedback de validacao anterior
4. provider responde com JSON
5. API extrai `script`
6. supervisor salva nova versao
7. validator roda `node server/validator.js`
8. se falhar, a API tenta novamente ate 3 vezes
9. se passar, a UI recebe e aplica a nova versao

## 7. Provedor de IA

O servidor suporta:

- OpenAI
- Gemini

Os modelos aceitos sao controlados por ambiente.

Pontos importantes:

- o backend faz whitelist de modelos
- Gemini deve usar modelos suportados e atuais
- a resposta esperada e JSON com schema simples

## 8. Onde evoluir daqui

Se o objetivo for transformar isso em produto mais forte, os proximos passos naturais sao:

- separar `engine.js` em modulos menores
- criar testes de API e de supervisor
- documentar melhor os contratos de `memory.json`
- adicionar exportacao/importacao de sessoes
- criar modo headless para validar cenas em lote
- adicionar exemplos visuais e snapshots

## 9. Resumo arquitetural

Em uma frase:

o Wegena e um motor de composicao visual baseado em particulas, controlado por `scene scripts`, com supervisao de versao e validacao; a IA entra como uma camada opcional de operacao, nao como a ideia central do sistema.
### Pipeline atual do agente

O backend nao trabalha mais como um gerador monolitico de script em uma unica chamada.

Hoje o fluxo principal e:

1. classificar o prompt
2. selecionar referencias reais
3. gerar uma `scene_spec`
4. gerar um `scene_plan`
5. compor o script
6. validar runtime
7. rodar heuristica de qualidade
8. rodar checagem de aderencia a spec
9. rodar analise espacial leve
10. entrar em `fixer` se necessario

### O que a `scene_spec` faz

A `scene_spec` formaliza intencao antes do script.

Ela pode incluir:

- `subject_type`
- `readability_priority`
- `detail_level`
- `camera_goal`
- `required_parts`
- `required_fx`
- `must_preserve`
- `anti_goals`
- `acceptance_checks`
- `scene_nodes`

Na pratica, isso evita aceitar cenas que passam tecnicamente mas nao cumprem o pedido visual.

### O que a analise espacial leve faz

Antes da critica visual por screenshot, o supervisor agora ja consegue verificar alguns sinais espaciais e semanticos.

Exemplos:

- foguete sem `spawnEngineExhaust`
- exaustao sem direcao explicita
- exaustao apontando para cima em vez de para baixo
- lancamento sem base nomeada
- camera sem `setFOV(...)`
- camera sem `targetZoom`

Isso ainda nao substitui uma critica visual real, mas ja reduz bastante os falsos positivos.
