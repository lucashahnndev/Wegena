# Mapa De Ajuste Do Wegena

Este arquivo existe para servir como ponto unico de retomada em uma nova sessao.

Ele resume:

- a arquitetura desejada
- o que esta errado hoje
- o que precisa ser ajustado
- a ordem recomendada de trabalho

## 1. Fonte canonica do projeto

A arvore real e canonica do projeto e esta:

- `engine/`
- `demo/`
- `server/`
- `README.md`
- `docs/`
- `presets/`
- `examples/`
- `templates/`
- `temp_sessions/`

Qualquer estrutura paralela so deve ser tratada como referencia e nunca como alvo principal de edicao.

## 2. Ideia central do projeto

Wegena e um motor visual de composicao por particulas.

O diferencial principal nao e a IA.

O diferencial principal e:

- usar particulas como materia base da tela
- tratar composicao, ambiente, interface e movimento como parte do mesmo sistema
- manter script como interface principal de cena

Resumo de posicionamento:

- motor primeiro
- demo como consumidor oficial
- IA como camada opcional
- servidor como camada de operacao

## 3. Problema principal hoje

O projeto ainda mistura responsabilidades demais entre:

- motor
- controles
- interface demo
- servidor
- camada de IA

O erro conceitual mais importante que precisa ser corrigido e:

- a navegacao base do viewport ja comecou a sair de `ui.js`, mas a camada de controles ainda pode crescer
- o motor ja expõe parte maior da superficie publica, mas essa API ainda precisa ser consolidada em docs e exemplos
- a UI ja avancou para uma hierarquia de ferramenta, mas ainda precisa refinamento fino de layout e responsividade

## 4. Arquitetura desejada

### 4.1 Motor

Arquivo central:

- `engine/engine.js`

Responsabilidade:

- cena
- camera
- renderer
- buffers
- materiais
- scripts
- lifecycle
- resize
- estado visual

O motor deve continuar aceitando:

- scripts JS como interface principal
- presets
- composicoes imperativas

### 4.2 Controles

Os controles do canvas devem existir como camada separada da demo.

Essa camada deve cuidar de:

- orbit
- fly
- pan
- zoom
- atalhos
- enable / disable
- overlay opcional
- detalhes tecnicos opcionais

Idealmente a demo consome essa camada, em vez de implementa-la diretamente.

### 4.3 Demo

Arquivos:

- `demo/index.html`
- `demo/ui.js`
- `demo/style.css`

Responsabilidade:

- chat
- sessoes
- presets
- inspector visual
- layout da experiencia

A demo nao deve ser dona da logica base de navegacao do canvas.

### 4.4 Servidor

Arquivos:

- `server/server_fastapi.py`

Responsabilidade:

- servir a interface canonica
- expor API de sessao
- expor API de IA
- orquestrar validacao e supervisor

### 4.5 IA

A IA deve continuar como interface opcional de entrada.

Ela:

- gera scripts
- ajuda a iterar
- nao define o diferencial central do projeto

## 5. Estado desejado do engine

O `engine.js` deve ficar com uma base mais robusta para virar motor reutilizavel.

### 5.1 Ja deveria existir

- `destroy()`
- `handleResize()` baseado no container
- `runScript()`
- `loadSceneScript()`
- `getRenderSnapshot()`
- `handlePan()`
- pontos de extensao para controles

### 5.2 Ainda precisa ser ajustado

- revisar se todos esses metodos estao consistentes com o runtime real
- consolidar `presetRegistry`
- definir superficie publica mais clara
- revisar documentacao da API publica do motor
- revisar destruicao de listeners, renderer e recursos GPU

## 6. Estado desejado dos controles

Os controles do canvas precisam ser tratados como parte da biblioteca.

### 6.1 Conceitualmente

Deveria ser biblioteca:

- orbit
- fly
- pan
- zoom
- wheel
- teclado
- pointer drag
- reset/focus/alinhamento
- enable/disable
- HUD tecnico opcional

Deveria ser demo:

- layout dos cards
- botao visual
- chat
- sessao
- presets como galeria
- organizacao visual do inspector

### 6.2 Ainda precisa ser feito

- expandir a camada de controles com mais flags e configuracoes publicas
- revisar se ainda existe listener duplicado entre engine, controles e interface
- decidir o que deve virar opcao publica de HUD tecnico
- documentar o uso da camada de controles para modo biblioteca

## 7. Estado desejado da UI

O viewport precisa ser tratado como superficie de ferramenta.

### 7.1 Hierarquia desejada

Separar claramente:

1. viewport status
2. viewport tools
3. scene inspectors

### 7.2 Problemas atuais a corrigir

- validar se cards ainda se sobrepoem em alguns estados reais de uso
- validar fullscreen/focus mode no navegador em todos os tamanhos
- continuar reduzindo excessos visuais onde ainda houver cara de demo
- revisar responsividade fina da nova hierarquia de viewport

### 7.3 Objetivo visual

A interface deve parecer:

- mais card
- mais ferramenta
- menos sci-fi decorativa
- mais profissional
- mais organizada para inspeção e operacao

## 8. Estado desejado do servidor

Precisa existir um servidor canonico claro.

### 8.1 Ajustar

- manter `server/server_fastapi.py` como entrada principal
- garantir que a interface servida e a da raiz
- manter isso documentado explicitamente

### 8.2 Evitar

- ambiguidade de qual frontend esta sendo servido
- estruturas paralelas apontando para `/`

## 9. Documentacao desejada

Docs precisam refletir a arquitetura real:

- motor como centro
- script-first
- IA opcional
- demo como consumidor
- servidor como camada de orquestracao

Hoje isso tambem precisa deixar explicito:

- `scene_spec` antes do plano
- `scene_nodes` e objetos nomeados
- `composer` e `fixer`
- heuristica de qualidade
- checagem de aderencia a spec
- analise espacial leve
- diferenca entre `spawnFireJet` e `spawnEngineExhaust`

Arquivos relevantes:

- `README.md`
- `docs/arquitetura-do-motor.md`
- `docs/uso-com-ia.md`
- `engine-api.md`
- `scene-script.md`

## 10. Estado atual do agente

O agente ja evoluiu para uma arquitetura mais supervisionada.

Hoje ele:

- classifica o prompt
- escolhe referencias reais do repositorio
- gera `scene_spec`
- gera `scene_plan`
- escreve o script
- valida runtime
- roda heuristica de qualidade
- confere aderencia a spec
- roda analise espacial leve
- tenta corrigir via `fixer`

Isso ja reduz bastante regressao do tipo:

- orb + gradiente
- cena sem partes obrigatorias
- FX sem nome
- foguete com fogo errado

## 11. Prioridades atuais recomendadas

### 11.1 Alta prioridade

- primitives geometricas gerais para composicao de formas reconheciveis
- continuar fortalecendo o agente sem cair em hardcode por objeto final
- preparar a futura critica visual por screenshot

### 11.2 Media prioridade

- quality modes `fast | balanced | high`
- mais ergonomia para edits por node
- melhor consolidacao da superficie publica de biblioteca

### 11.3 Baixa prioridade

- refinamentos cosméticos fora do fluxo principal
- presets muito especificos como solucao para problemas que deveriam ser resolvidos por primitives

## 12. Regra importante para os proximos ajustes

Nao resolver objetos complexos criando um helper fechado para cada forma final.

Evitar:

- `composeRocket()`
- `composeHouse()`
- `composeTree()`

Preferir:

- primitives geometricas gerais
- composicao de volumes
- scene nodes
- FX semanticos
- recipes leves por cima de primitives, quando necessario

Isso preserva a escalabilidade do sistema e mantem a IA composicional, em vez de depender de uma lista infinita de excecoes.
- `docs/arquitetura-do-motor.md`
- `docs/uso-com-ia.md`
- `engine-api.md`
- `scene-script.md`

## 10. Ordem recomendada de trabalho

### Estado da execucao atual

Ja foi aplicado:

- raiz reforcada como fonte canonica
- `server/server_fastapi.py` definido como caminho principal de execucao
- camada inicial de controles extraida para `engine/controls.js`
- demo atual consumindo a camada de controles
- `engine/engine.js` com menos acoplamento direto ao browser global
- viewport reorganizado em status / tools / inspectors
- fullscreen e studio mode alinhados com a nova hierarquia
- visual dos cards e inspectors movido em direcao mais profissional

Proximo foco recomendado:

- validar visual e responsividade no navegador
- consolidar docs da API publica do motor e dos controles
- revisar pendencias reais restantes no lifecycle e no `presetRegistry`
- consolidar a nova organizacao fisica em toda a documentacao

### Fase 1. Canonicalizar

Objetivo:

- garantir que a arvore da raiz e a referencia real

Tarefas:

- confirmar servidor canonico
- confirmar frontend servido
- registrar isso nas docs

### Fase 2. Fortalecer o motor

Objetivo:

- deixar `engine.js` mais solido e menos acoplado

Tarefas:

- lifecycle
- resize
- script API
- snapshot
- preset registry
- hooks para controles

### Fase 3. Extrair controles

Objetivo:

- separar navegacao do canvas da demo

Tarefas:

- mapear listeners em `ui.js`
- criar camada de controles
- conectar engine + controles
- permitir enable/disable e overlay opcional

### Fase 4. Reorganizar a UI

Objetivo:

- transformar a interface em superficie de ferramenta

Tarefas:

- reorganizar viewport status / tools / inspectors
- revisar fullscreen/focus
- refinar cards e hierarquia visual

### Fase 5. Consolidar docs e fluxo

Objetivo:

- fazer o repositorio comunicar claramente a arquitetura

Tarefas:

- README
- docs tecnicas
- docs de uso
- exemplos

## 11. Lista direta do que precisa ajustar

- [x] definir qual servidor e canonico
- [x] garantir que a interface da raiz e a unica servida
- [x] revisar o estado atual de `engine.js`
- [ ] consolidar lifecycle do motor
- [x] consolidar resize por container
- [ ] consolidar API script-first
- [ ] consolidar preset registry
- [x] extrair controles do canvas de `ui.js`
- [x] criar camada de controles reutilizavel
- [x] fazer a demo consumir essa camada
- [x] reorganizar hierarchy do viewport
- [x] revisar fullscreen e focus mode
- [x] reduzir visual excessivamente ciber dos cards
- [x] tratar render controls como card de ferramenta
- [x] revisar docs para refletir a arquitetura real

## 12. Regra de trabalho para a proxima sessao

Ao continuar este projeto:

1. considerar a raiz como unica fonte canonica
2. nao editar estruturas paralelas sem necessidade explicita
3. validar sempre qual arquivo esta sendo servido
4. fazer mudancas estruturais primeiro, UI depois
