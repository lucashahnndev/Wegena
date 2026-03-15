# Contexto Do Projeto Wegena

## O que e o Wegena

Wegena e um motor visual de composicao por particulas.

A ideia central nao e "um studio com IA" e tambem nao e "um gerador de interface tradicional". O ponto diferencial do projeto e tratar particulas como unidade estrutural da tela. Em vez de usar particulas como efeito secundario, o sistema usa densidade, profundidade, materiais, movimento e comportamento emergente para compor cena, atmosfera, interface e linguagem visual.

Em resumo:

- o centro do projeto e o motor
- a IA e uma camada opcional de operacao
- a interface atual e uma demo oficial do motor
- scripts JS sao a interface principal de composicao

## Objetivo do sistema

O objetivo do Wegena e permitir a criacao de cenas, interfaces e composicoes visuais baseadas em particulas, com foco em:

- composicao espacial
- atmosferas e fundos ricos
- HUDs e interfaces nao tradicionais
- formas e volumes feitos de pontos
- comportamento temporal e animacao
- exploracao visual por script e por IA

O sistema nao deve ser pensado como "gerador de HTML/React". Ele e um runtime visual particulado e programavel.

## Papel da IA

A IA nao e o produto principal. Ela e uma interface de entrada para o motor.

Ela serve para:

- receber prompts em linguagem natural
- transformar esses prompts em scene scripts
- acelerar iteracoes
- ajudar a explorar direcoes visuais

Mas o motor precisa continuar totalmente util sem IA.

Ou seja:

- com IA: o usuario descreve e o sistema gera script
- sem IA: o usuario escreve script diretamente para o motor

No estado atual do repositorio, essa camada de IA ja nao e apenas um "gerador de texto".

Ela trabalha com:

- `scene_spec` para formalizar intencao
- `scene_plan` para planejar a cena
- `scene_nodes` para dar identidade estavel aos elementos
- `composer` para escrever o script
- `fixer` para corrigir quando a cena nao cumpre o contrato

## Formato principal de uso

O Wegena e script-first.

O formato principal de cena nao deve ser JSON declarativo limitado. O caminho principal precisa continuar sendo um arquivo JavaScript que exporta uma funcao e manipula o engine diretamente.

Exemplo conceitual:

```js
module.exports = function(engine) {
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
};
```

A visao do projeto e que sistemas de renderizacao ricos precisam suportar script de verdade, nao apenas matriz ou JSON fechado.

## Exigencia importante sobre scripts

O script nao deve ser tratado como uma funcao simplificada demais ou como um wrapper minimo para formas basicas.

O formato de script precisa ser robusto o suficiente para permitir:

- cenas complexas
- composicoes detalhadas
- multiplas camadas
- comportamento procedural
- animacoes diversas
- alteracoes finas de camera
- atmosferas ricas
- controle de materiais
- orquestracao de foreground, midground e background
- estruturas que vao alem de orb, esfera, box e formas geometricas simples

Em outras palavras:

- o script pode ate ser expresso hoje como `module.exports = function(engine) { ... }`
- mas a capacidade real do sistema nao pode ficar presa a "uma funcao simples que instancia formas basicas"

O objetivo e que o script continue sendo uma interface suficientemente aberta para:

- montar cenas com varias partes
- definir logica temporal
- combinar composicoes
- operar arrays e estados do engine quando necessario
- produzir resultados visuais ricos, autorais e nao triviais

Esse ponto e critico para o projeto:

- Wegena nao deve evoluir para um sistema limitado a matriz, presets fechados ou JSON declarativo estreito
- Wegena deve preservar script como linguagem expressiva de composicao visual

## O que existe hoje no repositorio

Na arvore canonica do projeto, os arquivos principais sao:

- `engine/engine.js`: motor principal
- `engine/controls.js`: camada reutilizavel de navegacao do viewport
- `demo/index.html`: shell da interface atual
- `demo/ui.js`: logica da demo/interface
- `demo/style.css`: estilos da interface
- `server/server_fastapi.py`: camada de servidor
- `server/scene_supervisor.py`: persistencia e versionamento
- `scene-script.md`: guia do formato de script
- `engine-api.md`: API real do motor
- `presets/`: presets reais do sistema

Capacidades importantes ja presentes:

- scripts com metadados
- objetos nomeados
- FX-lite semantico
- validacao tecnica por runtime
- heuristica anti-cena-rasa
- checagem de aderencia a `scene_spec`
- analise espacial leve antes de aceitar a entrega

## Como o projeto deve ser entendido arquiteturalmente

A arquitetura desejada e esta:

### 1. Motor

O motor e o centro do sistema.

Responsabilidades:

- cena
- camera
- renderer
- buffers
- materiais
- scripts
- lifecycle
- resize
- estado visual
- pontos de extensao

### 2. Controles

Os controles do canvas devem ser tratados como camada de biblioteca, nao como detalhe da demo.

Responsabilidades:

- orbit
- fly
- pan
- zoom
- atalhos
- enable/disable
- overlay opcional
- HUD tecnico opcional

### 3. Demo

A interface atual e uma demo oficial do motor.

Responsabilidades:

- chat
- inspector
- sessao
- presets
- layout
- camada visual de ferramenta

A demo nao deve ser dona da navegacao base do canvas.

### 4. Servidor

O servidor e uma camada de operacao.

Responsabilidades:

- servir a interface
- API de sessao
- API de IA
- integrar supervisor e validacao

### 5. IA

A IA e uma camada opcional para operar o motor mais rapidamente.

No estado atual, o fluxo do agente pode ser entendido assim:

1. classificar o prompt
2. selecionar referencias reais
3. gerar `scene_spec`
4. gerar `scene_plan`
5. compor o script
6. validar runtime
7. checar qualidade
8. checar aderencia a spec
9. rodar analise espacial leve
10. corrigir em `fixer` quando necessario

Esse fluxo existe para evitar que cenas validas tecnicamente sejam aceitas mesmo estando fracas visualmente ou incoerentes com o pedido.

## Objetos nomeados e scene nodes

O sistema agora depende de identidade estavel para elementos importantes.

Isso significa que scripts novos da IA devem nomear:

- sujeito principal
- massas secundarias
- FX persistentes
- estruturas que podem ser editadas depois

Exemplos:

- `house_main`
- `house_roof`
- `river_main`
- `fx_chimney_smoke`
- `fx_engine_exhaust`

Essa camada de identidade existe para:

- manter continuidade entre versoes
- permitir diffs mais estaveis
- tornar o `fixer` menos destrutivo
- permitir checagem contra a spec

## FX-lite e semantica de fogo

O motor ja nao trata fogo como um unico efeito generico.

Hoje e importante distinguir:

- `spawnFireJet(...)` para fogo ascendente, como fogueira, tocha e chama organica
- `spawnEngineExhaust(...)` para propulsao direcional, como foguete, turbina e lancamento

Essa diferenca e importante porque um foguete nao pede "fogo subindo". Ele pede exaustao projetada para baixo ou na direcao de propulsao.

## O que ainda faz sentido evoluir

Mesmo com esse estado mais robusto, ainda existem proximos passos claros:

- primitives geometricas mais gerais para formas reconheciveis
- quality modes `fast | balanced | high`
- critica visual com screenshot no supervisor
- edicao mais orientada por blocos/nodes, em vez de reescrita total

## Separacao desejada entre motor e demo

Hoje parte da logica ainda esta acoplada demais entre `engine/engine.js` e `demo/ui.js`.

A separacao desejada e:

### O que pertence ao motor

- render
- camera
- resize
- lifecycle
- API de composicao
- script execution
- hooks para controles
- snapshot de render
- estado de navegacao
- suporte a presets

### O que pertence aos controles da biblioteca

- bind de mouse
- bind de wheel
- bind de teclado
- orbit/fly/pan/zoom
- foco/reset/alinhamento
- overlay tecnico opcional

### O que pertence a demo

- cards
- botoes visuais
- inspector lateral
- chat
- historico de sessao
- layout de viewport
- experience design

## Objetivo de transformar em biblioteca

O Wegena deve poder ser usado de duas formas:

### Modo 1. Produto/demo atual

O usuario roda o servidor e usa a interface atual com chat, inspector e sessao.

### Modo 2. Biblioteca

Outro projeto deve poder usar o motor diretamente, sem depender da demo e sem depender do servidor.

Para isso, a biblioteca precisa oferecer:

- instancia do engine em qualquer container
- lifecycle claro
- resize claro
- scene scripts como API principal
- controles opcionais
- snapshot/render info opcional
- presets e extensoes opcionais

## O que falta para virar biblioteca de verdade

Ainda faltam alguns ajustes conceituais e tecnicos:

### Core

- fortalecer `engine.js` como centro formal
- definir melhor a superficie publica
- consolidar lifecycle

Observacao de estado atual:

- a engine ja reduziu parte do acoplamento direto com `window` e `document`
- a proxima etapa aqui e consolidar melhor a API publica em documentacao e exemplos
- a estrutura fisica agora separa engine, demo e server em pastas proprias

### Controles

- extrair a navegacao do canvas de `demo/ui.js`
- criar camada de controles reutilizavel
- permitir `enable/disable`
- permitir flags de overlay e render details

Observacao de estado atual:

- a extracao inicial ja existe em `engine/controls.js`
- a demo atual ja consome essa camada
- o proximo passo e amadurecer opcoes publicas e documentacao de uso

### Demo

- tratar a interface como consumidor do motor
- reorganizar viewport status, viewport tools e inspectors
- melhorar fullscreen/focus mode
- dar cara mais profissional de ferramenta

Observacao de estado atual:

- a UI ja avancou para a hierarquia viewport status / tools / inspectors
- fullscreen e studio mode ja foram alinhados com essa estrutura
- ainda falta validacao visual no navegador e refinamento fino de responsividade

### Servidor

- deixar claro qual servidor e canonico
- servir sempre a interface da raiz
- manter IA como camada opcional

### Documentacao

- comunicar o projeto como motor primeiro
- explicar script-first
- explicar demo como consumidor oficial
- explicar modo biblioteca

## Meta final do projeto

A meta final e que o Wegena seja entendido e usado como:

"um motor visual de composicao por particulas, programavel por script, com uma demo oficial e uma camada opcional de IA para operacao"

Ou ainda, de forma mais curta:

"Wegena e uma engine particulada script-first, onde a demo e a IA sao consumidores do motor, nao o contrario."

## Direcao recomendada de implementacao

A ordem certa para continuar o trabalho e:

1. consolidar a raiz como unica fonte canonica
2. fortalecer `engine/engine.js`
3. extrair controles da `demo/ui.js`
4. fazer a demo consumir a camada de controles
5. reorganizar a UI como tooling surface
6. consolidar docs e fluxo de biblioteca

## Arquivos de retomada

Os arquivos principais para retomar esse trabalho em outra sessao sao:

- `MAPA-DE-AJUSTE.md`
- `CONTEXTO-DO-PROJETO.md`
