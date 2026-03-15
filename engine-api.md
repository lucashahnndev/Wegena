# Engine API

Este documento descreve a API real que o agente pode usar ao escrever `scene-script.js`.

## Formato

```js
module.exports = function(engine) {
  // muta o engine diretamente
};
```

## Metodos reais e seguros

- `engine.setBackground(descriptor)`
- `engine.setFOV(number)`
- `engine.setDensity(number, false)`
- `engine.setParticleSize(number)`
- `engine.setParticleMaterial(number)`
- `engine.setParticleRangeMaterial(start, end, typeIndex)`
- `engine.setMetaballs(enabled, blur, threshold)`
- `engine.setLineConnections(enabled, maxDist)`
- `engine.composeStarfield(rangeStart?, rangeEnd?)`
- `engine.composeOrb(data, rangeStart?, rangeEnd?)`
- `engine.matrixToPoints(data, rangeStart?, rangeEnd?)`
- `engine.pathToPoints(data, rangeStart?, rangeEnd?)`
- `engine.textToPoints(text, rangeStart?, rangeEnd?)`
- `engine.clearSceneNodes()`
- `engine.registerSceneNode(name, descriptor)`
- `engine.nameRange(name, start, end, descriptor?)`
- `engine.getSceneNode(name)`
- `engine.listSceneNodes()`
- `engine.clearFxFragments()`
- `engine.spawnBurst(options)`
- `engine.spawnDebris(options)`
- `engine.spawnFireJet(options)`
- `engine.spawnEngineExhaust(options)`
- `engine.spawnSmokeColumn(options)`
- `engine.spawnWaterFlow(options)`
- `engine.resetNavigation()`

## Estruturas que podem ser alteradas

- `engine.visualState.updaters = []`
- `engine.visualState.onUpdate = fn | null`
- `engine.visualState.env.rotationSpeed = number`
- `engine.visualState.env.rotation = number`
- `engine.visualState.navigation.targetZoom = number`
- `engine.visualState.navigation.targetRotation.x = number`
- `engine.visualState.navigation.targetRotation.y = number`
- `engine.visualState.navigation.pan.targetX = number`
- `engine.visualState.navigation.pan.targetY = number`

## Objetos nomeados

Para estabilidade da IA entre versoes, cada elemento importante da cena deve ter nome.

Isso nao substitui as funcoes atuais. Em vez disso:

- as funcoes continuam existindo
- cada bloco relevante deve registrar um nome
- o nome aponta para um range de particulas e metadados

API principal:

- `registerSceneNode(name, descriptor)`
- `nameRange(name, start, end, descriptor)`
- `getSceneNode(name)`
- `listSceneNodes()`

Convencao recomendada para scripts novos da IA:

- casa principal: `house_main`
- telhado: `house_roof`
- rio: `river_main`
- fumaça: `chimney_smoke`
- aneis de saturno: `saturn_rings`

Em scripts gerados pela IA, considere nomes obrigatorios para:

- elemento principal
- massas secundarias
- FX persistentes
- grupos que podem ser editados depois

Quando um node for FX persistente, prefira esta leitura:

- `kind: "fx"` no plano do agente
- nome descritivo e estavel, como `fx_chimney_smoke`
- helper correspondente no script com `name`, por exemplo `engine.spawnSmokeColumn({ name: 'fx_chimney_smoke', ... })`

## Arrays internos reais

Para cenas complexas, como `presets/saturn/script.js`, `presets/house/script.js` e `presets/earth/script.js`, o script pode manipular:

- `engine.basePositions`
- `engine.targetPositions`
- `engine.targetColors`
- `engine.roles`
- `engine.config.activeCount`

Tambem pode usar:

- `THREE.Color`
- `Math`
- `Image`
- `document.createElement('canvas')`

## Padrao de cena complexa

O jeito mais poderoso hoje e:

1. limpar/updaters
2. configurar fundo
3. configurar camera/FOV/density/material/size
4. preencher os arrays de particulas manualmente ou chamar preset real
5. registrar `updaters` para animacao

## FX physics-lite

O engine agora suporta uma camada leve de fragmentos visuais com "sabor de colisao".

Essa camada nao faz fisica real por particula. Em vez disso:

- cria pequenos fragmentos simplificados
- move esses fragmentos com velocidade, gravidade, drag e bounce leve
- faz as particulas seguirem esses fragmentos

Uso recomendado:

- `spawnBurst(...)` para explosao energetica
- `spawnDebris(...)` para destrocos e colapso visual
- `spawnFireJet(...)` para chama simplificada, fogueira, tocha e fogo ascendente
- `spawnEngineExhaust(...)` para exaustao direcional de foguete, turbina e propulsao
- `spawnSmokeColumn(...)` para fumaça e dissipacao
- `spawnWaterFlow(...)` para agua corrente, rio e jato simplificado

Convencao recomendada com objetos nomeados:

- `fx_explosion_core` -> `spawnBurst(...)`
- `fx_wall_debris` -> `spawnDebris(...)`
- `fx_campfire_flames` -> `spawnFireJet(...)`
- `fx_engine_exhaust` -> `spawnEngineExhaust(...)`
- `fx_chimney_smoke` -> `spawnSmokeColumn(...)`
- `fx_river_flow` -> `spawnWaterFlow(...)`

Regra semantica importante:

- use `spawnFireJet(...)` quando a chama deve subir a partir de uma base quente
- use `spawnEngineExhaust(...)` quando a chama precisa ser projetada para baixo ou numa direcao explicita por causa de propulsao

Isso e apropriado para:

- explosoes
- fogo estilizado
- fluxo de agua estilizado
- poeira e choque
- destruicao visual

Isso nao substitui:

- colisao real entre particulas
- rigid bodies completos
- destruicao estrutural fisica

## O que nao deve assumir

- `engine.visualState.particles` nao existe
- `composeOrb` nao aceita `height`, `detail`, `slices`
- o engine nao usa JSON como estrategia principal para cenas ricas

## Referencias reais

- [presets/solar-system/script.js](/home/lucas/Documentos/GitHub/Wegena/presets/solar-system/script.js)
- [presets/saturn/script.js](/home/lucas/Documentos/GitHub/Wegena/presets/saturn/script.js)
- [presets/house/script.js](/home/lucas/Documentos/GitHub/Wegena/presets/house/script.js)
- [presets/earth/script.js](/home/lucas/Documentos/GitHub/Wegena/presets/earth/script.js)
- [engine/engine.js](/home/lucas/Documentos/GitHub/Wegena/engine/engine.js)
