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

## Arrays internos reais

Para cenas complexas, como `solarSystem.js` e `earth.js`, o script pode manipular:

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

## O que nao deve assumir

- `engine.visualState.particles` nao existe
- `composeOrb` nao aceita `height`, `detail`, `slices`
- o engine nao usa JSON como estrategia principal para cenas ricas

## Referencias reais

- [presets/solarSystem.js](file:///home/lucas/Documentos/GitHub/Wegena/presets/solarSystem.js)
- [presets/earth.js](file:///home/lucas/Documentos/GitHub/Wegena/presets/earth.js)
- [engine/engine.js](file:///home/lucas/Documentos/GitHub/Wegena/engine/engine.js)
