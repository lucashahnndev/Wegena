# Engine Scene Script

Este projeto agora trata a IA como um gerador de `scene script` em JavaScript imperativo para o `engine`, nao JSON declarativo.

## Objetivo

O agente deve compor a cena inteira:

- elementos principais
- ambiente e fundo
- camera
- optics
- densidade/material/size das particulas
- animacao global quando fizer sentido

## Memoria de sessao

Cada sessao guarda memoria operacional curta para a proxima iteracao:

- `goal`
- `style_intent`
- `scene_plan`
- `scene_nodes`
- `design_rationale`
- `change_summary`
- `technical_notes`
- `next_focus`
- `prompt_history`

Essa memoria existe para manter continuidade visual e tecnica entre as edicoes do mesmo arquivo temporario.
Ela nao substitui o script; ela guia a proxima edicao.

## Linguagem visual extraida dos presets atuais

Com base em `presets/solar-system/script.js`, `presets/earth/script.js`, `presets/saturn/script.js` e `presets/house/script.js`:

- cenas fortes usam camadas
- o fundo importa tanto quanto os objetos
- `starfield` funciona como ambientacao, nao apenas detalhe
- volumes principais costumam ser `sphere`, `orb` e `ring`
- atmosferas ficam melhores com glow leve e shell oco
- cenas complexas distribuem `budget` por elemento
- `camera.zoom` e `optics.fov` fazem parte da linguagem da cena
- variacao de cor por camada melhora muito o resultado

## Materiais

- `0`: glow
- `1`: solid
- `2`: metal
- `3`: matte
- `4`: star
- `5`: crystal

## Background

O agente deve quase sempre definir `background`.

Formatos:

- `solid`
- `linear`
- `radial`

Regras praticas:

- cena terrestre: ceu azul ou azul-esverdeado, base mais verde ou terrosa
- cena espacial: fundo escuro azul profundo, radial escuro ou linear noturno
- cena energetica: radial com centro mais claro
- fundo deve reforcar o tema, nao ser neutro por padrao

## Formato do Scene Script

O formato oficial exporta uma funcao com metadados:

```js
function scene(engine) {
  engine.setBackground({
    type: 'linear',
    angle: 180,
    stops: [
      { color: '#87ceeb', pos: 0 },
      { color: '#d7f3ff', pos: 62 },
      { color: '#5a9c4d', pos: 100 }
    ]
  });

  engine.setFOV(72);
  engine.visualState.navigation.targetZoom = 170;
  engine.setDensity(90000, false);
  engine.setParticleSize(1.1);
  engine.setParticleMaterial(1);

  engine.composeStarfield();
  engine.composeOrb({ radius: 22, color: '#8b5a3c', offset: { x: 0, y: -12, z: 0 } });
}

scene.meta = {
  scriptVersion: '1.0.0',
  engineVersion: '4.2.0',
  sceneScriptApiVersion: '1.0.0',
  label: 'nome opcional da cena'
};

module.exports = scene;
```

Compatibilidade:

- scripts antigos que exportam apenas a funcao ainda funcionam
- `engineVersion` indica a versao minima compativel da engine dentro da mesma major
- `sceneScriptApiVersion` indica a versao minima da superficie de script
- `scriptVersion` identifica a versao do proprio arquivo/cena

## API preferida

- `engine.setBackground(descriptor)`
- `engine.setFOV(value)`
- `engine.setDensity(value, false)`
- `engine.setParticleSize(value)`
- `engine.setParticleMaterial(value)`
- `engine.composeStarfield()`
- `engine.composeOrb(data)`
- `engine.matrixToPoints(data)`
- `engine.pathToPoints(data)`
- `engine.textToPoints(text)`
- `engine.setParticleRangeMaterial(start, end, typeIndex)`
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
- acesso controlado aos arrays do engine quando necessario, como nos presets complexos

## Erros comuns a evitar

- nao assumir que existe `engine.visualState.particles`
- nao inventar parametros como `height`, `detail`, `slices` em `composeOrb` se eles nao forem suportados
- nao depender de JSON declarativo como estrategia principal
- nao usar apenas uma orb central e um gradiente como resposta padrao
- nao gerar cenas novas da IA sem nomear os elementos principais

## Estrategias para cenas mais ricas

- construir silhuetas com varias massas
- separar cena em foreground, midground e background
- usar `box`, `path`, `matrix`, `ring` e composicao manual quando necessario
- usar mais de um material quando fizer sentido
- usar offsets diferentes para formar estruturas legiveis
- usar FX-lite para explosao, debris, fogo, agua, fumaça e impacto visual quando fizer sentido
- nomear elemento principal, elementos secundarios e FX persistentes
- estudar os presets `presets/solar-system/script.js`, `presets/earth/script.js`, `presets/saturn/script.js` e `presets/house/script.js` antes de propor cenas complexas

## Scene nodes e FX

O agente agora deve planejar objetos importantes e FX persistentes em `scene_nodes`.

Convencao recomendada:

- volumes e massas: `house_body`, `house_roof`, `river_main`
- FX persistentes: `fx_chimney_smoke`, `fx_campfire_flames`, `fx_river_flow`

Regra pratica:

- se `scene_nodes` indicar `kind: "fx"`, prefira mapear isso para `spawnFireJet`, `spawnEngineExhaust`, `spawnSmokeColumn`, `spawnWaterFlow`, `spawnBurst` ou `spawnDebris`
- use `name` no helper de FX para manter identidade estavel entre iteracoes

Regra semantica para fogo:

- fogueira, tocha e chama organica: `spawnFireJet`
- foguete, motor e propulsao direcional: `spawnEngineExhaust`

## Convencoes

- prefira JavaScript imperativo para cenas complexas
- use os presets complexos atuais do repositorio como referencia de estilo
- JSON declarativo nao deve ser a abordagem principal
- `matrix` e `path` continuam uteis para formas iconicas
- scripts novos da IA devem tratar cada elemento importante como objeto nomeado

## Checklist de qualidade

- a cena combina com o prompt?
- o fundo ajuda a leitura?
- a camera faz sentido para o assunto?
- a quantidade de elementos esta equilibrada?
- o script evita complexidade desnecessaria?
- a memoria da sessao foi atualizada com um plano e resumo uteis?
- o resultado deve ser valido no compilador e no validator
