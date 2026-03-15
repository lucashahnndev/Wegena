function initAtlasUI(engine) {
    const appShell = document.getElementById('app-shell');
    const chatMessages = document.getElementById('chat-messages');
    const aiPrompt = document.getElementById('ai-prompt');
    const aiGenerateBtn = document.getElementById('ai-generate-btn');
    const aiStatusLabel = document.getElementById('ai-status-label');
    const agentNote = document.getElementById('agent-note');
    const btnFullscreen = document.getElementById('btn-fullscreen');
    const btnReset = document.getElementById('btn-reset');
    const themeToggle = document.getElementById('theme-toggle');
    const engineVersionLabel = document.getElementById('engine-version-label');
    const chatTabAi = document.getElementById('chat-tab-ai');
    const chatThreadTitle = document.getElementById('chat-thread-title');
    const chatSidebarToggle = document.getElementById('chat-sidebar-toggle');
    const chatList = document.getElementById('chat-list');
    const newChatBtn = document.getElementById('new-chat-btn');
    const chatPanel = document.getElementById('chat-panel');
    
    // Theme Management
    const runtimeInfo = engine.getRuntimeInfo?.() || {};
    if (engineVersionLabel) {
        engineVersionLabel.textContent = `NEURAL ENGINE v${runtimeInfo.engineVersion || engine.version || '4.2.0'}`;
    }

    let isLightTheme = false;
    themeToggle?.addEventListener('click', () => {
        isLightTheme = !isLightTheme;
        document.body.classList.toggle('light-theme', isLightTheme);
        const sunIcon = themeToggle.querySelector('.sun-icon');
        const moonIcon = themeToggle.querySelector('.moon-icon');
        if (sunIcon && moonIcon) {
            sunIcon.style.display = isLightTheme ? 'none' : 'block';
            moonIcon.style.display = isLightTheme ? 'block' : 'none';
        }
    });

    // Chat History Management
    let chats = {};
    let activeChatId = 'default';
    const pendingFileScreenshots = new Set();
    const presetScreenshotTimers = new Map();
    let refreshPresetsGrid = null;
    const SCREENSHOT_CAPTURE_DELAY_MS = 10000;

    const buildPresetSourcePath = (preset) => {
        if (!preset?.id || !preset?.entrypoint || preset.format === 'builtin') return null;
        return `/presets/${preset.id}/${preset.entrypoint}`;
    };

    const buildSessionSceneSourcePath = (sessionId, version) => {
        if (!sessionId || !version) return null;
        return `/temp_sessions/${sessionId}/scenes/v${version}/scene-script.js`;
    };

    const updateSceneThumbnailState = (sourcePath, screenshotUrl) => {
        if (!sourcePath || !screenshotUrl) return;

        Object.values(chats).forEach((chat) => {
            if (!chat) return;
            if (chat.sceneInfo?.path === sourcePath || chat.sceneInfo?.scriptPath === sourcePath) {
                chat.sceneInfo = { ...chat.sceneInfo, screenshot: screenshotUrl };
            }
            if (Array.isArray(chat.versions)) {
                chat.versions = chat.versions.map((scene) => {
                    if (scene?.path === sourcePath || scene?.scriptPath === sourcePath) {
                        return { ...scene, screenshot: screenshotUrl };
                    }
                    return scene;
                });
            }
        });

        if (activeChatId && chats[activeChatId]) {
            renderMessages(activeChatId);
        }
    };

    const captureFileScreenshotIfMissing = async (sourcePath, options = {}) => {
        if (!sourcePath || pendingFileScreenshots.has(sourcePath)) return;
        pendingFileScreenshots.add(sourcePath);

        try {
            const capture = await engine.captureScreenshotOnNextSettle({
                threshold: 0.45,
                timeoutMs: 18000,
                minElapsedMs: 11500,
                minFrames: 14,
                stableFrames: 18,
                captureOnTimeout: true
            });
            if (!capture?.dataUrl) return;

            const resp = await fetch('/api/file/screenshot', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    sourcePath,
                    imageDataUrl: capture.dataUrl,
                    force: !!options.force
                })
            });

            if (!resp.ok) {
                const payload = await resp.text();
                throw new Error(payload || 'Failed to persist screenshot');
            }

            const payload = await resp.json();
            if (payload?.screenshot) {
                updateSceneThumbnailState(sourcePath, payload.screenshot);
                await refreshPresetsGrid?.();
            }
        } catch (error) {
            console.error('File screenshot capture failed:', sourcePath, error);
        } finally {
            pendingFileScreenshots.delete(sourcePath);
        }
    };

    const scheduleFileScreenshotCapture = (sourcePath, options = {}) => {
        if (!sourcePath) return;
        const delayMs = Number.isFinite(options.delayMs) ? options.delayMs : SCREENSHOT_CAPTURE_DELAY_MS;
        const existingTimer = presetScreenshotTimers.get(sourcePath);
        if (existingTimer) {
            clearTimeout(existingTimer);
        }
        const timerId = window.setTimeout(() => {
            presetScreenshotTimers.delete(sourcePath);
            captureFileScreenshotIfMissing(sourcePath, options);
        }, delayMs);
        presetScreenshotTimers.set(sourcePath, timerId);
    };

    const schedulePresetFallbackScreenshot = (preset) => {
        const sourcePath = buildPresetSourcePath(preset);
        if (!sourcePath) return;
        scheduleFileScreenshotCapture(sourcePath, { force: true, delayMs: 50000 });
    };

    window.addEventListener('fileSceneLoaded', (event) => {
        const sourcePath = event.detail?.sourcePath;
        if (!sourcePath) return;
        scheduleFileScreenshotCapture(sourcePath, { force: true, delayMs: SCREENSHOT_CAPTURE_DELAY_MS });
    });

    const loadSessionsFromServer = async () => {
        try {
            const resp = await fetch('/api/session/list');
            const data = await resp.json();
            if (data.sessions) {
                if (chatList) chatList.innerHTML = '';
                chats = {};
                data.sessions.forEach(session => {
                    chats[session.sessionId] = {
                        title: session.title,
                        messages: [], // To be loaded on demand or if needed
                        state: null,
                        sceneInfo: session.currentScene || null,
                        versions: []
                    };
                    renderChatItem(session.sessionId, chats[session.sessionId]);
                });

                // If no sessions, default will remain. If sessions exist, activeChatId could be the first one.
                if (data.sessions.length > 0) {
                    // Try to restore previous active chat if valid, else pick first
                    const lastActive = localStorage.getItem('wegena_last_session_id'); // Still useful for UX
                    const targetId = chats[lastActive] ? lastActive : data.sessions[0].sessionId;
                    await switchChat(targetId);
                }
            }
        } catch (e) {
            console.error('Failed to load sessions from server:', e);
        }
    };

    const renderChatItem = (id, chat) => {
        const item = document.createElement('div');
        item.className = 'chat-item';
        if (id === activeChatId) item.classList.add('active');
        item.dataset.id = id;
        item.innerHTML = `
            <div class="chat-item-title">${chat.title}</div>
            <div class="chat-item-meta">${id.startsWith('chat-') ? 'Cloud' : 'Saved'}</div>
        `;
        item.onclick = () => switchChat(id);
        chatList?.appendChild(item);
    };

    const renderMessages = (id) => {
        if (!chatMessages) return;
        chatMessages.innerHTML = '';
        const sceneVersions = chats[id]?.versions || [];
        const messages = chats[id]?.messages || [];
        messages.forEach(msgData => {
            const msgEl = document.createElement('div');
            msgEl.className = `chat-msg ${msgData.role}`;
            
            const content = document.createElement('div');
            content.className = 'msg-content';
            content.textContent = msgData.text;
            
            const meta = document.createElement('div');
            meta.className = 'msg-meta';
            meta.textContent = msgData.role === 'agent' ? 'Wegena Agent' : 'Designer';
            
            msgEl.appendChild(content);
            msgEl.appendChild(meta);

            // Return Button for User Messages
            if (msgData.role === 'user') {
                const tools = document.createElement('div');
                tools.className = 'msg-tools';
                const returnBtn = document.createElement('button');
                returnBtn.className = 'btn-return';
                returnBtn.innerHTML = '↩ Return';
                returnBtn.title = 'Reset to this point and edit prompt';
                returnBtn.onclick = async () => {
                    const versionToKeep = msgData.restoreVersion || 0;
                    
                    // 1. PHYSICAL TRUNCATION on Server
                    try {
                        const truncResp = await fetch('/api/session/truncate', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ sessionId: id, version: versionToKeep })
                        });
                        const truncResult = await truncResp.json();
                        
                        // 2. Refresh Local State
                        if (truncResult.valid) {
                            if (aiPrompt) aiPrompt.value = msgData.text;
                            // Reload the current chat (this will fetch new truncated state)
                            await switchChat(id);
                            setAgentNote(`Session branched. History truncated back to v${versionToKeep}.`);
                        }
                    } catch (e) {
                        console.error('Failed to truncate session:', e);
                        setAgentNote('Erro ao truncar sessão.');
                    }
                };
                tools.appendChild(returnBtn);
                msgEl.appendChild(tools);
            }

            // Versioned Scene Button (Existing)
            if (msgData.role === 'agent' && msgData.version) {
                const versionScene = sceneVersions.find(v => v.version === msgData.version) || {
                    version: msgData.version,
                    meta: {
                        label: chats[id]?.title || `Scene v${msgData.version}`,
                        description: msgData.text || 'Cena salva nesta etapa.'
                    }
                };
                const versionCard = document.createElement('div');
                versionCard.className = 'scene-version-card';
                versionCard.innerHTML = renderSceneVersionCardMarkup(
                    versionScene,
                    msgData.text,
                    chats[id]?.title || 'Session Scene'
                );
                versionCard.querySelector('.scene-version-open')?.addEventListener('click', async () => {
                    await restoreSceneVersion(id, msgData.version);
                });
                versionCard.querySelector('.scene-version-save')?.addEventListener('click', async () => {
                    await saveSceneVersionAsPreset(id, versionScene, msgData.text);
                });
                msgEl.appendChild(versionCard);
            }
            chatMessages.appendChild(msgEl);
        });
        
        const container = document.getElementById('chat-messages-container');
        if (container) container.scrollTop = container.scrollHeight;
    };

    const renderSceneVersionCardMarkup = (sceneInfo, fallbackDescription = '', sessionTitle = 'Session Scene') => {
        const sceneLabel = sceneInfo?.meta?.label || sceneInfo?.meta?.title || sessionTitle || 'Scene';
        const sceneDescription = sceneInfo?.meta?.description || fallbackDescription || 'Cena salva nesta versao.';
        const sceneThumb = sceneInfo?.screenshot || sceneInfo?.meta?.screenshot || null;
        const sceneVersion = sceneInfo?.version ? `v${sceneInfo.version}` : 'draft';

        const thumbHtml = sceneThumb
            ? `<img src="${sceneThumb}" alt="${sceneLabel}" />`
            : `<div class="preset-card-thumb-placeholder">
                    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"></circle><path d="M7 15.5 10 12.5 12.5 15 17 10.5"></path></svg>
                    <span>VERSION</span>
               </div>`;

        return `
            <div class="preset-card scene-version-card-body" data-scene-version="${sceneVersion}">
                <div class="preset-card-thumb">${thumbHtml}</div>
                <div class="preset-card-info">
                    <div class="scene-workspace-meta">
                        <span class="scene-workspace-kicker">Saved Scene</span>
                        <span class="scene-workspace-version">${sceneVersion}</span>
                    </div>
                    <div class="preset-card-name">${sceneLabel}</div>
                    <div class="preset-card-desc">${sceneDescription}</div>
                    <div class="scene-version-actions">
                        <button type="button" class="scene-version-action scene-version-open">Open</button>
                        <button type="button" class="scene-version-action scene-version-save">Save as Preset</button>
                    </div>
                </div>
            </div>
        `;
    };

    const restoreSceneVersion = async (sessionId, versionNumber) => {
        const resp = await fetch(`/api/session/state?sessionId=${sessionId}`);
        const state = await resp.json();
        const targetV = state.versions.find(v => v.version === versionNumber);
        if (!targetV) return;
        chats[sessionId].versions = state.versions || [];
        const scriptResp = await fetch(targetV.path);
        const scriptText = await scriptResp.text();
        engine.applySceneScriptSource(scriptText);
        scheduleFileScreenshotCapture(targetV.path, { delayMs: SCREENSHOT_CAPTURE_DELAY_MS });
        chats[sessionId].sceneInfo = targetV;
        renderMessages(sessionId);
        setAgentNote(`Scene v${versionNumber} loaded.`);
    };

    const saveSceneVersionAsPreset = async (sessionId, sceneInfo, fallbackDescription = '') => {
        const defaultTitle = sceneInfo?.meta?.label || sceneInfo?.meta?.title || chats[sessionId]?.title || `Scene v${sceneInfo?.version || ''}`.trim();
        const title = window.prompt('Nome do preset permanente:', defaultTitle);
        if (title === null) return;

        try {
            const response = await fetch('/api/presets/promote', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    sessionId,
                    version: sceneInfo?.version,
                    title: title.trim() || defaultTitle,
                    description: sceneInfo?.meta?.description || fallbackDescription || 'Scene promoted from chat.'
                })
            });
            const payload = await response.json();
            if (!response.ok || !payload?.valid) {
                throw new Error(payload?.detail || 'Falha ao salvar preset.');
            }
            await refreshPresetsGrid?.();
            setAgentNote(`Preset '${payload.preset?.title || title}' salvo na biblioteca.`);
        } catch (error) {
            console.error('Failed to save preset:', error);
            setAgentNote(`Erro ao salvar preset: ${error.message}`);
        }
    };

    const createNewChat = () => {
        const tempId = 'pending-' + Date.now();
        chats[tempId] = { 
            title: `New Scene`, 
            messages: [], 
            state: null,
            isPending: true,
            sceneInfo: null,
            versions: []
        };
        renderChatItem(tempId, chats[tempId]);
        switchChat(tempId);
    };

    const switchChat = async (id) => {
        activeChatId = id;
        currentSessionId = id.startsWith('pending-') ? null : id;
        localStorage.setItem('wegena_last_session_id', id);
        if (chatThreadTitle) {
            chatThreadTitle.textContent = chats[id]?.title || 'Current Session';
        }
        
        document.querySelectorAll('.chat-item').forEach(i => i.classList.toggle('active', i.dataset.id === id));
        
        if (id.startsWith('pending-')) {
            chatMessages.innerHTML = '';
            if (chatThreadTitle) chatThreadTitle.textContent = 'New Scene';
            chats[id].sceneInfo = null;
            chats[id].versions = [];
            setAgentNote('Pronto para criar.');
            return;
        }

        // Fetch full state (including memory/history)
        try {
            const resp = await fetch(`/api/session/state?sessionId=${id}`);
            const state = await resp.json();
            if (state.valid) {
                const history = state.memory?.prompt_history || [];
                const versions = state.versions || [];
                
                // Reconstruct messages chronologically
                const msgs = [];
                
                // 1. Initial State (Version 1 is often a preset)
                if (versions.length > 0) {
                    const v1 = versions[0];
                    msgs.push({ 
                        role: 'agent', 
                        text: v1.version === 1 ? 'Cena inicial carregada.' : 'Estado recuperado.', 
                        version: v1.version 
                    });
                }

                // 2. Interleave User Prompts with the Versions they generated
                // history[i] produced versions[i+1]
                for (let i = 0; i < history.length; i++) {
                    const prevV = versions[i]?.version || null;
                    msgs.push({ 
                        role: 'user', 
                        text: history[i], 
                        restoreVersion: prevV 
                    });

                    if (versions[i + 1]) {
                        msgs.push({ 
                            role: 'agent', 
                            text: 'Cena atualizada pelo agente.', 
                            version: versions[i + 1].version 
                        });
                    }
                }
                
                chats[id].messages = msgs;
                chats[id].sceneInfo = state.currentScene || null;
                chats[id].versions = versions;
                renderMessages(id);
                if (chatThreadTitle) chatThreadTitle.textContent = chats[id].title || 'Current Session';
                
                if (state.script) {
                    engine.applySceneScriptSource(state.script);
                    if (state.scriptPath) {
                        scheduleFileScreenshotCapture(state.scriptPath, { delayMs: SCREENSHOT_CAPTURE_DELAY_MS });
                    }
                }
                
                // Restore Environment
                if (state.memory?.env) {
                    engine.setBackground(state.memory.env);
                }

                setAgentNote(`Chat switched: ${chats[id].title}`);
            }
        } catch (e) {
            console.error('Failed to switch chat:', e);
        }
    };

    newChatBtn?.addEventListener('click', createNewChat);

    const syncChatSidebarUi = () => {
        const collapsed = chatTabAi?.classList.contains('sessions-collapsed');
        chatPanel?.classList.toggle('sessions-collapsed', !!collapsed);
        if (chatSidebarToggle) {
            chatSidebarToggle.setAttribute('aria-label', collapsed ? 'Expand conversations' : 'Collapse conversations');
            chatSidebarToggle.classList.toggle('active', !collapsed);
        }
    };

    chatSidebarToggle?.addEventListener('click', () => {
        chatTabAi?.classList.toggle('sessions-collapsed');
        syncChatSidebarUi();
        scheduleViewportResize();
    });

    const setAiStatus = (text, state = 'idle') => {
        if (!aiStatusLabel) return;
        aiStatusLabel.textContent = text;
        aiStatusLabel.dataset.state = state;
        // Optional: Trigger a subtle pulse on text update
        aiStatusLabel.classList.remove('pulse-update');
        void aiStatusLabel.offsetWidth; // Trigger reflow
        aiStatusLabel.classList.add('pulse-update');
    };

    const setAgentNote = (text) => {
        if (agentNote) agentNote.textContent = text;
    };

    const addChatMessage = (text, role = 'agent', version = null, script = null) => {
        if (!chatMessages) return;
        
        if (!chats[activeChatId]) return;
        chats[activeChatId].messages.push({ text, role, version, script });
        
        renderMessages(activeChatId);
    };

    const applyScriptToEngine = (scriptSource, updateHistory = true) => {
        if (!scriptSource) return;
        engine.applySceneScriptSource(scriptSource);
    };

    const studioModeButton = document.getElementById('btn-studio-mode');
    const scheduleViewportResize = () => {
        engine.handleResize();
        requestAnimationFrame(() => {
            engine.handleResize();
            requestAnimationFrame(() => engine.handleResize());
        });
    };

    const syncViewportModeUi = () => {
        const isStudioMode = appShell.classList.contains('studio-fullscreen');
        const isViewportFullscreen = !!document.fullscreenElement;
        appShell.classList.toggle('viewport-fullscreen', isViewportFullscreen);

        if (studioModeButton) {
            studioModeButton.textContent = isStudioMode ? 'Show UI' : 'Hide UI';
        }
        if (btnFullscreen) {
            btnFullscreen.dataset.state = isViewportFullscreen ? 'exit' : 'enter';
            btnFullscreen.title = isViewportFullscreen ? 'Exit Fullscreen' : 'Fullscreen';
            btnFullscreen.setAttribute('aria-label', isViewportFullscreen ? 'Exit Fullscreen' : 'Fullscreen');
        }
    };

    // Fullscreen Logic (Viewport + overlays)
    btnFullscreen?.addEventListener('click', () => {
        if (!document.fullscreenElement) {
            viewport?.requestFullscreen().catch(err => {
                alert(`Error: ${err.message}`);
            });
            return;
        }
        document.exitFullscreen();
    });

    // Studio Mode Toggle (focus mode inside app shell)
    studioModeButton?.addEventListener('click', () => {
        appShell.classList.toggle('studio-fullscreen');
        syncViewportModeUi();
        scheduleViewportResize();
    });

    document.addEventListener('fullscreenchange', () => {
        syncViewportModeUi();
        scheduleViewportResize();
    });

    // Panel Collapse Logic
    document.querySelectorAll('.btn-panel-toggle').forEach(btn => {
        btn.addEventListener('click', () => {
            const panelId = btn.dataset.panel;
            const panel = document.getElementById(panelId);
            if (panel) {
                const willMinimize = !panel.classList.contains('minimized');
                if (!willMinimize) {
                    document.querySelectorAll('.studio-panel').forEach((otherPanel) => {
                        if (otherPanel !== panel) {
                            otherPanel.classList.add('minimized');
                            const otherToggle = otherPanel.querySelector('.btn-panel-toggle');
                            if (otherToggle) otherToggle.textContent = '+';
                        }
                    });
                }
                panel.classList.toggle('minimized');
                btn.textContent = panel.classList.contains('minimized') ? '+' : '—';
                scheduleViewportResize();
            }
        });
    });

    document.querySelectorAll('.panel-collapsed-icon').forEach((button) => {
        button.addEventListener('click', () => {
            const panel = button.closest('.studio-panel');
            if (!panel) return;
            document.querySelectorAll('.studio-panel').forEach((otherPanel) => {
                if (otherPanel !== panel) {
                    otherPanel.classList.add('minimized');
                    const otherToggle = otherPanel.querySelector('.btn-panel-toggle');
                    if (otherToggle) otherToggle.textContent = '+';
                }
            });
            panel.classList.remove('minimized');
            const toggleButton = panel.querySelector('.btn-panel-toggle');
            if (toggleButton) toggleButton.textContent = '—';
            scheduleViewportResize();
        });
    });

    // Dashboard Resizer Logic
    const resizer = document.getElementById('dashboard-resizer');
    let isResizing = false;

    resizer?.addEventListener('mousedown', (e) => {
        isResizing = true;
        resizer.classList.add('active');
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';
    });

    window.addEventListener('mousemove', (e) => {
        if (!isResizing) return;
        
        const newWidth = e.clientX;
        if (newWidth > 320 && newWidth < (window.innerWidth - 300)) {
            chatPanel.style.width = `${newWidth}px`;
            scheduleViewportResize();
        }
    });

    window.addEventListener('mouseup', () => {
        if (isResizing) {
            isResizing = false;
            resizer.classList.remove('active');
            document.body.style.cursor = 'default';
            document.body.style.userSelect = 'auto';
            scheduleViewportResize();
        }
    });

    const viewport = document.getElementById('viewport-panel');
    const canvasControls = viewport ? new WegenaCanvasControls(engine, {
        viewport,
        THREE,
        gizmoCanvas: document.getElementById('gizmo-canvas'),
        zoomInButton: document.getElementById('zoom-in'),
        zoomOutButton: document.getElementById('zoom-out'),
        zoomIndicator: document.getElementById('zoom-indicator'),
        resetButton: btnReset,
        navModeSelector: document.getElementById('nav-mode-selector'),
        shouldIgnoreTarget: (target) => !!target.closest('.studio-panel, .viewport-tools, .viewport-status'),
        onChange: () => {}
    }) : null;
    engine.setControlsManager(canvasControls);

    // Session Management
    let currentSessionId = null;
    const syncBtn = document.getElementById('sync-btn');
    
    const handleAiGeneration = async () => {
        const prompt = aiPrompt?.value?.trim();
        if (!prompt) return;

        addChatMessage(prompt, 'user');
        aiPrompt.value = '';
        setAiStatus('pensando...', 'working');
        
        if (aiGenerateBtn) aiGenerateBtn.disabled = true;
        if (syncBtn) syncBtn.disabled = true;

        try {
            // First message check for lazy session creation
            if (activeChatId.startsWith('pending-')) {
                 const initResp = await fetch('/api/session/init', { 
                    method: 'POST', 
                    body: JSON.stringify({ preset: 'blank' }), 
                    headers: { 'Content-Type': 'application/json' } 
                 });
                 const initData = await initResp.json();
                 
                 const oldId = activeChatId;
                 const newId = initData.sessionId;
                 
                 chats[newId] = chats[oldId];
                 delete chats[oldId];
                 chats[newId].isPending = false;
                 activeChatId = newId;
                 currentSessionId = newId;
                 
                 // Update sidebar UI mapping
                 const sidebarItem = document.querySelector(`.chat-item[data-id="${oldId}"]`);
                 if (sidebarItem) {
                     sidebarItem.dataset.id = newId;
                 }
            }

            const response = await fetch('/api/ai/scene', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                    prompt,
                    sessionId: currentSessionId
                })
            });
            
            const contentType = response.headers.get("content-type");
            if (!contentType || !contentType.includes("application/json")) {
                const text = await response.text();
                throw new Error("Server error (not JSON). Check console or logs.");
            }

            const result = await response.json();
            if (!response.ok) throw new Error(result.error || result.detail || "Request failed");

            applyScriptToEngine(result.script);
            const rationale = result.memory?.design_rationale || 'Cena atualizada.';
            addChatMessage(rationale, 'agent', result.version, result.script);
            const generatedScenePath = buildSessionSceneSourcePath(currentSessionId, result.version);
            chats[activeChatId].sceneInfo = {
                version: result.version,
                path: generatedScenePath,
                scriptPath: generatedScenePath,
                meta: {
                    label: chats[activeChatId]?.title || 'Current Scene',
                    description: rationale
                }
            };
            chats[activeChatId].versions = [
                ...(chats[activeChatId].versions || []).filter(scene => scene.version !== result.version),
                chats[activeChatId].sceneInfo
            ].sort((a, b) => (a?.version || 0) - (b?.version || 0));
            scheduleFileScreenshotCapture(generatedScenePath, { delayMs: SCREENSHOT_CAPTURE_DELAY_MS });
            renderMessages(activeChatId);
            setAiStatus('perfeito', 'success');
            setAgentNote('Cena aplicada com sucesso.');

        } catch (error) {
            setAiStatus('falhou', 'error');
            addChatMessage(`Erro: ${error.message}`, 'agent');
            console.error("AI Generation Error:", error);
        } finally {
            if (aiGenerateBtn) aiGenerateBtn.disabled = false;
            if (syncBtn) syncBtn.disabled = false;
        }
    };

    // Neural Generation Listeners
    aiGenerateBtn?.addEventListener('click', handleAiGeneration);
    syncBtn?.addEventListener('click', handleAiGeneration);

    // Manual Controls Listeners
    document.getElementById('density-slider')?.addEventListener('input', (e) => {
        const val = parseInt(e.target.value);
        engine.setDensity(val);
        document.getElementById('density-value').textContent = val >= 1000 ? (val/1000).toFixed(1) + 'k' : val;
    });

    document.getElementById('size-slider')?.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        engine.setParticleSize(val);
        document.getElementById('size-value').textContent = val.toFixed(1);
    });

    document.getElementById('sens-slider')?.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        engine.visualState.navigation.sensitivity.look = val;
        engine.visualState.navigation.sensitivity.orbit = val;
        document.getElementById('sens-value').textContent = val.toFixed(1);
    });

    document.getElementById('fov-slider')?.addEventListener('input', (e) => {
        const val = parseInt(e.target.value);
        engine.setFOV(val);
        document.getElementById('fov-value').textContent = val + '°';
    });

    document.querySelectorAll('.mat-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.mat-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            engine.setParticleMaterial(parseInt(btn.dataset.mat));
            const label = document.getElementById('mat-active-label');
            if (label) label.textContent = btn.textContent;
        });
    });

    // NOTE: Old preset-btn listener removed — functionality is now in initPresetsTab()

    // NOTE: Old bg-quick-btn listener removed — functionality is now in initManualTab()

    // Engine Mode Toggle (Manual)
    document.querySelectorAll('#engine-mode-selector .mode-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const mode = btn.dataset.mode;
            if (mode === 'gpu' && !engine.profiler.stats.gpuAvailable) {
                setAgentNote("GPU Simulation not available on this device.");
                return;
            }
            engine.setSimulatorMode(mode);
        });
    });

    window.addEventListener('engineModeChanged', (e) => {
        const { mode, maxDensity } = e.detail;
        document.querySelectorAll('#engine-mode-selector .mode-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.mode === mode);
        });

        const slider = document.getElementById('density-slider');
        if (slider && maxDensity) {
            slider.max = maxDensity;
            // Ensure step scales for high density
            slider.step = maxDensity > 1000000 ? 10000 : 1000;
        }

        if (perfMode) perfMode.textContent = mode;
        setAgentNote(`Engine switched to ${mode.toUpperCase()} mode. Max density: ${maxDensity >= 1000000 ? (maxDensity/1000000).toFixed(1)+'M' : (maxDensity/1000)+'k'}`);
    });

    // Special FX
    document.getElementById('chk-metaballs')?.addEventListener('change', (e) => {
        engine.setMetaballs(e.target.checked, 4.0, 0.28);
    });

    document.getElementById('chk-lattice')?.addEventListener('change', (e) => {
        engine.setLineConnections(e.target.checked);
    });

    // NOTE: Old mode-text / mode-sketch listeners removed — sketch is now in initManualTab()

    // Initial load
    loadSessionsFromServer();

    // -----------------------------------------------
    // CHAT MODE TABS
    // -----------------------------------------------
    const initTabs = () => {
        document.querySelectorAll('.chat-mode-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const tab = btn.dataset.tab;

                // Update buttons
                document.querySelectorAll('.chat-mode-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');

                // Update panels
                document.querySelectorAll('.chat-tab-panel').forEach(p => p.classList.remove('active'));
                const panel = document.getElementById(`chat-tab-${tab}`);
                if (panel) panel.classList.add('active');

                // On switching to presets, (re)render the grid if empty
                if (tab === 'presets') {
                    const grid = document.getElementById('preset-cards-grid');
                    if (grid && grid.childElementCount === 0) initPresetsTab();
                }

                scheduleViewportResize();
            });
        });
    };
    initTabs();

    // -----------------------------------------------
    // PRESETS TAB
    // -----------------------------------------------
    const initPresetsTab = async () => {
        const grid = document.getElementById('preset-cards-grid');
        const searchInput = document.getElementById('preset-search');
        if (!grid) return;

        let allPresets = [];
        const renderCards = (list) => {
            grid.innerHTML = '';
            list.forEach(preset => {
                const card = document.createElement('div');
                card.className = 'preset-card';
                card.dataset.preset = preset.id;
                const presetTitle = preset.title || preset.name || preset.id;
                const presetThumb = preset.thumbnail || preset.thumb;

                const thumbHtml = presetThumb
                    ? `<img src="${presetThumb}" alt="${presetTitle}" />`
                    : `<div class="preset-card-thumb-placeholder">
                            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>
                            <span>NO PREVIEW</span>
                       </div>`;

                card.innerHTML = `
                    <div class="preset-card-thumb">${thumbHtml}</div>
                    <div class="preset-card-info">
                        <div class="preset-card-name">${presetTitle}</div>
                        <div class="preset-card-desc">${preset.description || ''}</div>
                    </div>
                `;

                card.addEventListener('click', () => {
                    document.querySelectorAll('.preset-card').forEach(c => c.classList.remove('active'));
                    card.classList.add('active');
                    engine.applyPreset(preset.id);
                    schedulePresetFallbackScreenshot(preset);
                    setAgentNote(`Preset '${presetTitle}' aplicado.`);
                });

                grid.appendChild(card);
            });
        };

        refreshPresetsGrid = async () => {
            try {
                const resp = await fetch('/api/presets');
                allPresets = await resp.json();
                const query = searchInput?.value.toLowerCase().trim() || '';
                const filtered = query ? allPresets.filter(p =>
                    p.name.toLowerCase().includes(query) ||
                    (p.description || '').toLowerCase().includes(query)
                ) : allPresets;
                renderCards(filtered);
            } catch (e) {
                console.error('Failed to load presets index:', e);
            }
        };

        await refreshPresetsGrid();

        searchInput.oninput = () => {
            const q = searchInput.value.toLowerCase().trim();
            const filtered = q ? allPresets.filter(p =>
                p.name.toLowerCase().includes(q) ||
                (p.description || '').toLowerCase().includes(q)
            ) : allPresets;
            renderCards(filtered);
        };
    };

    // Eagerly load presets so the tab is ready on first click
    initPresetsTab();

    // -----------------------------------------------
    // MANUAL TAB
    // -----------------------------------------------
    const initManualTab = () => {
        // Text to particles
        const manualTextInput = document.getElementById('manual-text-input');
        const manualTextRender = document.getElementById('manual-text-render');

        const renderText = () => {
            const word = manualTextInput?.value?.trim();
            if (!word) return;
            // Use engine's text helper (same path as the old #node-input + sync-btn flow but limited to short text)
            const nodeInput = document.getElementById('node-input');
            if (nodeInput) nodeInput.value = word;
            const syncBtn = document.getElementById('sync-btn');
            if (syncBtn) syncBtn.click();
        };

        manualTextRender?.addEventListener('click', renderText);
        manualTextInput?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); renderText(); }
        });

        // Sketch toggle
        const sketchBtn = document.getElementById('manual-sketch-btn');
        const drawingPad = document.getElementById('drawing-pad-container');
        let sketchOpen = false;

        sketchBtn?.addEventListener('click', () => {
            sketchOpen = !sketchOpen;
            if (drawingPad) {
                if (sketchOpen) {
                    drawingPad.classList.add('active');
                    sketchBtn.classList.add('sketch-active');
                    sketchBtn.querySelector('svg + *') // text node fallback handled below
                    sketchBtn.childNodes.forEach(n => { if (n.nodeType === 3) n.textContent = 'Fechar Sketch Pad'; });
                } else {
                    drawingPad.classList.remove('active');
                    sketchBtn.classList.remove('sketch-active');
                    sketchBtn.childNodes.forEach(n => { if (n.nodeType === 3) n.textContent = 'Abrir Sketch Pad'; });
                }
            }
        });

        // Background buttons in Manual tab
        document.querySelectorAll('.bg-grid-manual .bg-quick-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                const descriptor = JSON.parse(btn.dataset.bg);
                engine.setBackground(descriptor);

                // Mark selected
                document.querySelectorAll('.bg-grid-manual .bg-quick-btn').forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');

                // Persist
                if (currentSessionId) {
                    try {
                        await fetch('/api/session/metadata', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ sessionId: currentSessionId, env: descriptor })
                        });
                    } catch (e) {
                        console.error('Failed to persist environment:', e);
                    }
                }
            });
        });
    };
    initManualTab();

    // Performance UI Update Loop
    const perfFps = document.getElementById('perf-fps');
    const perfCount = document.getElementById('perf-count');
    const perfMode = document.getElementById('perf-mode');
    const viewportSceneState = document.getElementById('viewport-scene-state');
    const viewportSizeLabel = document.getElementById('viewport-size-label');
    const viewportNavModeIsland = document.getElementById('viewport-nav-mode-island');
    const viewportZoomLevelIsland = document.getElementById('viewport-zoom-level-island');

    const formatSceneState = (shapeType) => {
        const raw = (shapeType || 'idleField').replace(/([a-z])([A-Z])/g, '$1 $2');
        return raw.charAt(0).toUpperCase() + raw.slice(1);
    };

    const updatePerfUI = () => {
        if (engine.profiler) {
            perfFps.textContent = `${Math.round(engine.profiler.stats.fps)} FPS`;
            const count = engine.config.activeCount;
            perfCount.textContent = count >= 1000 ? `${(count/1000).toFixed(1)}k` : count;
            perfMode.textContent = engine.visualState.mode || 'CPU';
        }
        if (viewportSceneState) viewportSceneState.textContent = formatSceneState(engine.visualState.currentShapeType);
        if (viewportNavModeIsland) viewportNavModeIsland.textContent = (engine.visualState.navigation.mode || 'orbit').toUpperCase();
        if (viewportZoomLevelIsland) viewportZoomLevelIsland.textContent = Math.round(engine.visualState.navigation.zoom);
        if (viewportSizeLabel) {
            const viewportData = engine.getRenderSnapshot().viewport;
            viewportSizeLabel.textContent = `${viewportData.width} x ${viewportData.height}`;
        }
        requestAnimationFrame(updatePerfUI);
    };
    updatePerfUI();
    syncViewportModeUi();
    syncChatSidebarUi();

    window.addEventListener('engineModeChanged', (e) => {
        if (perfMode) perfMode.textContent = e.detail.mode;
        setAgentNote(`Engine switched to ${e.detail.mode.toUpperCase()} mode.`);
    });

    window.addEventListener('densityChanged', (e) => {
        const val = e.detail.value;
        const slider = document.getElementById('density-slider');
        const label = document.getElementById('density-value');
        if (slider) slider.value = val;
        if (label) label.textContent = val >= 1000 ? (val/1000).toFixed(1) + 'k' : val;
    });
}

window.addEventListener('DOMContentLoaded', () => {
    const container = document.getElementById('canvas-container');
    if (container) {
        const engine = new WegenaEngine(container, { activeCount: 50000 });
        initAtlasUI(engine);
        window.wegena = engine;
        window.particleEngine = engine;
    }
});
