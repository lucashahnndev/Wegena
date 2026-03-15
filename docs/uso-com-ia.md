# Uso Com IA

Este guia explica como usar a camada atual de IA para operar o Wegena.

A ideia importante aqui e: a IA nao e o produto principal. Ela e uma interface de entrada para um motor de composicao por particulas.

## O que a IA faz no sistema

A IA nao retorna HTML nem React. Ela gera um `scene script` em JavaScript que controla o motor.

Na pratica, voce pede algo como:

- uma interface futurista
- uma orb com atmosfera
- um painel holografico
- uma composicao espacial com varias camadas

E o sistema traduz isso para chamadas no engine, como:

- `setBackground`
- `setDensity`
- `setParticleSize`
- `setParticleMaterial`
- `composeStarfield`
- `composeOrb`
- alteracoes em `visualState.updaters`
- objetos nomeados para manter estabilidade entre iteracoes

## Quando faz sentido usar IA

A camada de IA e util quando voce quer:

- explorar direcoes visuais rapido
- testar variacoes de atmosfera e composicao
- iterar camera, materiais e densidade por linguagem natural
- descobrir arranjos visuais antes de editar scripts manualmente

Se voce ja sabe exatamente o que quer, pode escrever o `scene script` direto sem passar pela IA.

## Fluxo mais simples

1. Rode o servidor com `./run.sh`.
2. Abra `http://localhost:8000`.
3. Clique em nova conversa.
4. Escreva um prompt no campo principal.
5. Aguarde a validacao.
6. Se a cena passar no validator, ela aparece no canvas.

O caminho canonico de subida e `./run.sh` ou `python3 server/server_fastapi.py`.

## Prompts que funcionam bem

Prompts bons combinam:

- tema visual
- composicao espacial
- camera ou escala
- materiais
- atmosfera

Exemplos:

- `crie um painel neural azul com nucleo central, aneis sutis e particulas no background`
- `gere uma interface de mapa cosmico com pontos conectados e leitura limpa`
- `transforme a cena em um HUD circular vermelho com glow controlado e camera mais proxima`
- `faça uma composicao de foreground, midground e background para parecer uma interface sci-fi`

## Como pensar nos pedidos

Se voce quer uma boa resposta, tente descrever:

- o assunto principal
- a profundidade da cena
- a familia de cores
- o nivel de energia
- o que deve ficar em destaque

Exemplo ruim:

`faz algo bonito`

Exemplo melhor:

`crie uma interface orbital limpa, com glow ciano, pontos densos nas bordas, centro respirando lentamente e fundo radial escuro`

## Como iterar

Depois da primeira geracao, nao precisa recomeçar do zero. O sistema guarda memoria curta por sessao e tenta continuar a direcao visual anterior do motor.

Boas iteracoes:

- `deixe menos carregado`
- `aproxime a camera e aumente contraste`
- `troque o material principal para crystal`
- `adicione uma camada de starfield bem leve`
- `faça parecer mais tecnico e menos organico`

## Objetos nomeados

Os scripts novos gerados pela IA devem nomear os elementos importantes da cena.

Isso ajuda o sistema a:

- preservar estrutura entre versoes
- editar partes especificas sem reescrever tudo
- manter FX e massas principais reconheciveis

Exemplos de nomes bons:

- `house_main`
- `house_roof`
- `river_main`
- `saturn_rings`
- `chimney_smoke`
- `beacon_fire`

Quando fizer iteracoes, voce pode se referir a esses nomes:

- `deixe o river_main mais largo`
- `aumente o brilho de beacon_fire`
- `reduza a densidade de forest_left`
- `troque o material de saturn_rings`

Para FX persistentes, prefira nomes assim:

- `fx_chimney_smoke`
- `fx_campfire_flames`
- `fx_river_flow`
- `fx_explosion_core`
- `fx_engine_exhaust`

Nesses casos, o agente deve tentar usar a FX API com `name`, por exemplo:

- `spawnSmokeColumn({ name: 'fx_chimney_smoke', ... })`
- `spawnFireJet({ name: 'fx_campfire_flames', ... })`
- `spawnEngineExhaust({ name: 'fx_engine_exhaust', ... })`
- `spawnWaterFlow({ name: 'fx_river_flow', ... })`

Diferenca importante:

- `spawnFireJet` e para fogo comum, como fogueira e tocha
- `spawnEngineExhaust` e para exaustao de foguete ou propulsao, com chama projetada para baixo ou numa direcao explicita

## Presets e sessao

O projeto ja tem presets reais:

- `blank`
- `solar-system`
- `earth`

Cada sessao guarda:

- prompt atual
- historico de prompts
- plano resumido
- notas tecnicas
- versoes do script

Os artefatos ficam em `temp_sessions/`.

## O que acontece quando a IA responde

O backend espera um JSON assim:

```json
{
  "script": "function scene(engine) { ... }\nscene.meta = { scriptVersion: '1.0.0', engineVersion: '4.2.0', sceneScriptApiVersion: '1.0.0' };\nmodule.exports = scene;",
  "style_intent": "string",
  "scene_plan": ["item"],
  "scene_nodes": [{ "name": "river_main", "kind": "volume", "role": "midground", "notes": "Rio principal" }],
  "design_rationale": "string",
  "change_summary": ["item"],
  "technical_notes": ["item"],
  "next_focus": "string"
}
```

O campo obrigatorio de verdade e `script`.

## Como testar pela API

Criar sessao:

```bash
curl -X POST http://localhost:8000/api/session/init \
  -H "Content-Type: application/json" \
  -d '{"preset":"blank"}'
```

Gerar uma cena:

```bash
curl -X POST http://localhost:8000/api/ai/scene \
  -H "Content-Type: application/json" \
  -d '{
    "sessionId": "SEU_ID",
    "prompt": "crie uma interface holografica verde com aneis finos e fundo radial escuro",
    "provider": "gemini",
    "model": "gemini-2.5-flash"
  }'
```

Consultar estado:

```bash
curl "http://localhost:8000/api/session/state?sessionId=SEU_ID"
```

## Limites atuais

Hoje o sistema e melhor para:

- cenarios visuais abstratos
- interfaces atmosfericas
- composicoes particuladas
- exploracao criativa rapida

Hoje ele ainda nao e um gerador de:

- componentes React
- layout HTML tradicional
- painel de produto com dados reais

Se voce quiser que ele evolua nessa direcao, o caminho natural e manter o motor de particulas como base visual e criar uma segunda camada de UI declarativa por cima.

## Dicas praticas

- use prompts visuais, nao tecnicos demais
- peca profundidade e hierarquia
- ajuste uma variavel por iteracao quando quiser refinar
- se algo quebrar, confira o feedback da validacao
- use `gemini-2.5-flash` como default seguro no estado atual
