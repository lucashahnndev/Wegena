# Wegena

Wegena e uma engine visual de composicao por particulas, orientada a script.

O centro do projeto nao e a IA e nem a demo web. O centro e o runtime visual: um sistema que usa particulas como materia base para construir cena, atmosfera, interface, movimento, FX e volume.

## O Que O Projeto E

O Wegena hoje deve ser entendido assim:

- engine first
- scene script em JavaScript como interface principal
- demo como consumidor oficial
- IA como camada opcional de operacao e iteracao

Isso significa que o projeto nao deve evoluir para um gerador de HTML/React nem para um sistema preso a JSON declarativo estreito. A unidade criativa principal continua sendo um arquivo JavaScript que opera o engine diretamente.

## Highlights

- engine particulado em Three.js com camera, shaders, materiais e background procedural
- `scene-script.js` como formato oficial de cena
- sessao com memoria curta, historico versionado e screenshots
- agente com pipeline `scene_spec -> scene_plan -> composer -> fixer`
- objetos nomeados para estabilidade entre iteracoes
- FX-lite com `burst`, `debris`, `smoke`, `fire`, `water` e `engine exhaust`
- supervisor com validacao tecnica, heuristica de qualidade, spec check e analise espacial leve

## Exemplos Visuais

Snapshot da demo, cena tipo `sky-house`:

![Demo snapshot sky house](snapshot-sky-house.png)

Snapshot da demo, cena tipo `saturn`:

![Demo snapshot saturn](snapshot-saturn.png)

Snapshot da demo, cena tipo `cabana`:

![Demo snapshot cabana](snapshot-cabana.png)

Se voce quiser ver os pacotes permanentes, os presets continuam com `manifest.json` e `screenshot.png` em `presets/`.

## Exemplo Minimo

```js
function scene(engine) {
  engine.setBackground({
    type: 'linear',
    stops: [
      { color: '#020205', pos: 0 },
      { color: '#0b1f3a', pos: 100 }
    ]
  });

  engine.setFOV(72);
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

O formato antigo com `module.exports = function(engine) { ... }` continua aceito, mas o formato oficial agora inclui metadados no proprio script.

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

## Principais Camadas

### `engine/`

Contem o runtime visual e a camada de controles reutilizaveis.

- `engine/engine.js`: camera, renderer, buffers, materiais, lifecycle, scripts, scene nodes e FX-lite
- `engine/controls.js`: orbit, fly, zoom, reset, gizmo, resize e HUD basico do viewport

### `demo/`

Contem a interface oficial do projeto.

- `demo/index.html`: shell da experiencia
- `demo/ui.js`: sessoes, chat, controles visuais, sincronizacao com o motor
- `demo/style.css`: linguagem visual da demo

### `server/`

Contem a camada operacional.

- `server/server_fastapi.py`: entrada canonica do backend e orquestrador do agente
- `server/scene_supervisor.py`: persistencia, versoes, screenshots e memoria de sessao
- `server/validator.js`: validacao do scene script

## Pipeline Atual Do Agente

Hoje o fluxo principal de IA e:

1. prompt do usuario
2. `scene_spec`
3. `scene_plan`
4. `composer`
5. `validator`
6. heuristica de qualidade
7. checagem de aderencia a spec
8. analise espacial leve
9. `fixer` se necessario

Esse pipeline existe para evitar respostas tecnicamente validas mas visualmente pobres.

## Objetos Nomeados

Scripts novos da IA devem tratar elementos importantes como objetos nomeados.

Exemplos:

- `house_main`
- `house_roof`
- `river_main`
- `fx_chimney_smoke`
- `fx_engine_exhaust`

Isso ajuda em:

- continuidade entre iteracoes
- diffs mais estaveis
- updates seletivos
- checagem de aderencia a spec

## FX-Lite

O engine hoje suporta uma camada leve de FX com helpers semanticos:

- `spawnBurst(...)`
- `spawnDebris(...)`
- `spawnFireJet(...)`
- `spawnEngineExhaust(...)`
- `spawnSmokeColumn(...)`
- `spawnWaterFlow(...)`

Regra pratica:

- `spawnFireJet`: fogueira, tocha, chama organica
- `spawnEngineExhaust`: foguete, turbina, propulsao direcional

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

## Exemplos E Presets

Presets reais ficam em `presets/` e seguem o formato:

```text
presets/<id>/
├── manifest.json
├── scene-script.js | script.js | scene.json
└── screenshot.png
```

Exemplos utilitarios ficam em `examples/`, incluindo:

- `examples/fx-burst.scene-script.js`
- `examples/fx-fire-water.scene-script.js`
- `examples/fx-engine-exhaust.scene-script.js`
- `examples/named-objects.scene-script.js`

## Endpoints Principais

- `GET /api/ai/config`
- `GET /api/session/list`
- `GET /api/session/state?sessionId=<id>`
- `POST /api/session/init`
- `POST /api/session/preset`
- `POST /api/session/validate`
- `POST /api/session/metadata`
- `POST /api/ai/scene`

## Documentacao

- [engine-api.md](engine-api.md)
- [scene-script.md](scene-script.md)
- [docs/arquitetura-do-motor.md](docs/arquitetura-do-motor.md)
- [docs/uso-com-ia.md](docs/uso-com-ia.md)
- [MAPA-DE-AJUSTE.md](MAPA-DE-AJUSTE.md)
- [CONTEXTO-DO-PROJETO.md](CONTEXTO-DO-PROJETO.md)

## Estado Atual

O repositorio ja esta mais proximo de um modelo consistente de `engine + demo + supervisor + agente`.

O que ainda faz sentido evoluir nas proximas iteracoes:

- primitives geometricas mais gerais para objetos reconheciveis
- quality modes `fast | balanced | high`
- critica visual com screenshot no supervisor
- superficie de biblioteca mais explicita fora da demo oficial
