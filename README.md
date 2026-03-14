# Wegena

Wegena e uma engine visual de composicao por particulas, orientada a script.

O centro do projeto nao e a IA e nem a demo web. O centro e o runtime visual: um sistema que usa particulas como materia base para construir cena, atmosfera, interface, movimento e volume.

Hoje o repositorio esta organizado em tres camadas principais:

- `engine/`: runtime visual e controles reutilizaveis
- `demo/`: interface oficial que consome o motor
- `server/`: FastAPI, supervisor de sessao e validacao

Recursos compartilhados continuam fora dessas camadas:

- `presets/`
- `examples/`
- `templates/`
- `docs/`
- `engine-api.md`
- `scene-script.md`

## Posicionamento

O Wegena deve ser entendido assim:

- motor primeiro
- script-first como interface principal de cena
- demo como consumidor oficial
- IA como camada opcional de operacao

Isso significa que o projeto nao deve evoluir para um gerador de HTML/React nem para um sistema preso a JSON declarativo estreito. A unidade criativa principal continua sendo um arquivo JavaScript que opera o engine diretamente.

Exemplo conceitual:

```js
function scene(engine) {
  engine.setBackground({
    type: 'linear',
    stops: [
      { color: '#020205', pos: 0 },
      { color: '#0b1f3a', pos: 100 }
    ]
  });

  engine.setDensity(70000, false);
  engine.setParticleSize(1.2);
  engine.composeStarfield();
}

scene.meta = {
  scriptVersion: '1.0.0',
  engineVersion: '4.2.0',
  sceneScriptApiVersion: '1.0.0'
};

module.exports = scene;
```

O formato antigo com `module.exports = function(engine) { ... }` continua aceito, mas o formato oficial agora inclui metadados de versao no proprio script.

## Estrutura

```text
.
├── engine/
│   ├── engine.js
│   ├── controls.js
│   ├── profiler.js
│   └── simulators.js
├── demo/
│   ├── index.html
│   ├── ui.js
│   ├── style.css
│   └── assets/
├── server/
│   ├── server_fastapi.py
│   ├── scene_supervisor.py
│   ├── validator.js
│   └── script_compiler.js
├── presets/
├── examples/
├── templates/
├── docs/
├── engine-api.md
├── scene-script.md
├── run.sh
└── requirements.txt
```

## O Que Cada Parte Faz

### `engine/`

Contem o runtime visual e a camada de controles reutilizaveis.

- `engine/engine.js`: camera, renderer, buffers, materiais, lifecycle, scripts e estado visual
- `engine/controls.js`: orbit, fly, zoom, reset, gizmo, resize e HUD basico do viewport

### `demo/`

Contem a interface oficial do projeto.

- `demo/index.html`: shell da experiencia
- `demo/ui.js`: sessoes, chat, controles visuais, sincronizacao com o motor
- `demo/style.css`: linguagem visual da demo

### `server/`

Contem a camada operacional.

- `server/server_fastapi.py`: entrada canonica do backend
- `server/scene_supervisor.py`: persistencia, versoes e memoria de sessao
- `server/validator.js`: validacao do scene script

## Pacote De Preset

O loader agora trata preset/scene como pacote com manifesto.

Formato canonico:

```text
presets/<id>/
├── manifest.json
├── scene-script.js | scene.json
└── screenshot.png
```

O `manifest.json` define pelo menos:

- `id`
- `title`
- `format`
- `entrypoint`
- `engineVersion`
- `sceneScriptApiVersion`

## Requisitos

- `python3`
- `node`
- ambiente com suporte a `venv`

## Como Rodar

Modo rapido:

```bash
./run.sh
```

Modo manual:

```bash
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
python3 server/server_fastapi.py
```

A aplicacao sobe por padrao em `http://localhost:8000`.

## Configuracao

Exemplo minimo de `.env`:

```env
AI_PROVIDER=gemini

OPENAI_API_KEY=
OPENAI_MODEL=gpt-4o-mini
OPENAI_MODELS=gpt-4o-mini,gpt-4o

GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
GEMINI_MODELS=gemini-2.5-flash,gemini-2.5-pro
```

Observacoes:

- o backend so aceita modelos listados em `OPENAI_MODELS` e `GEMINI_MODELS`
- se o provider default for `gemini`, basta preencher `GEMINI_API_KEY`

## Fluxo Atual

1. A demo abre em `demo/index.html`, servida pelo FastAPI.
2. A UI cria ou recupera uma sessao.
3. Um prompt vai para `/api/ai/scene`.
4. O backend monta contexto com `engine-api.md` e `scene-script.md`.
5. O provider retorna um scene script em JS.
6. O supervisor salva a nova versao em `temp_sessions/`.
7. `server/validator.js` valida o script.
8. Se estiver valido, a demo aplica o script no engine.

Sem IA, o projeto continua util: o motor aceita scene scripts escritos manualmente.

## Endpoints Principais

- `GET /api/ai/config`
- `GET /api/session/list`
- `GET /api/session/state?sessionId=<id>`
- `POST /api/session/init`
- `POST /api/session/preset`
- `POST /api/session/validate`
- `POST /api/session/metadata`
- `POST /api/ai/scene`

## Estado Atual

Hoje o repositorio ja esta mais proximo de um modelo “engine + demo”:

- o runtime visual esta separado em `engine/`
- a demo esta isolada em `demo/`
- o servidor canonico esta em `server/server_fastapi.py`
- a camada de controles ja nao mora mais dentro da UI

O que ainda falta para tratar isso como uma biblioteca formalizada:

- consolidar melhor a API publica do engine e dos controles
- definir um entrypoint de biblioteca mais explicito
- validar melhor alguns pontos de lifecycle e runtime fora da demo

## Documentacao

- `docs/arquitetura-do-motor.md`
- `docs/uso-com-ia.md`
- `engine-api.md`
- `scene-script.md`
- `MAPA-DE-AJUSTE.md`
- `CONTEXTO-DO-PROJETO.md`
