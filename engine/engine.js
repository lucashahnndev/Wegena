/**
 * WegenaEngine - High-performance GPGPU Particle Core
 */
const WEGENA_ENGINE_VERSION = '4.2.0';
const WEGENA_SCENE_SCRIPT_API_VERSION = '1.0.0';

function parseVersionParts(version) {
    if (typeof version !== 'string') return null;
    const match = version.trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/);
    if (!match) return null;
    return {
        raw: version.trim(),
        major: Number(match[1] || 0),
        minor: Number(match[2] || 0),
        patch: Number(match[3] || 0)
    };
}

function isVersionCompatible(expectedVersion, currentVersion) {
    const expected = parseVersionParts(expectedVersion);
    const current = parseVersionParts(currentVersion);
    if (!expected || !current) return true;
    return expected.major === current.major && (
        current.minor > expected.minor ||
        (current.minor === expected.minor && current.patch >= expected.patch)
    );
}

class WegenaEngine {
    constructor(container, options = {}) {
        this.container = container;
        this.options = options;
        this.isDestroyed = false;
        this.animationFrameId = null;
        this.resizeObserver = null;
        this.globalObject = options.globalObject || globalThis;
        this.documentObject = options.documentObject || container?.ownerDocument || this.globalObject.document || null;
        this.fetchImpl = options.fetchImpl || this.globalObject.fetch?.bind(this.globalObject) || null;
        this.requestFrame = options.requestFrame || this.globalObject.requestAnimationFrame?.bind(this.globalObject) || ((cb) => setTimeout(cb, 16));
        this.cancelFrame = options.cancelFrame || this.globalObject.cancelAnimationFrame?.bind(this.globalObject) || clearTimeout;
        this.controlsManager = null;
        this.presetRegistry = options.presetRegistry || this.globalObject.ParticlePresets || this.globalObject.AtlasPresets || {};
        this.version = options.version || WEGENA_ENGINE_VERSION;
        this.sceneScriptApiVersion = options.sceneScriptApiVersion || WEGENA_SCENE_SCRIPT_API_VERSION;
        this.sceneLoadRevision = 0;
        this.pendingSettleRequests = [];
        this.config = {
            particleCount: options.particleCount || 5000000, 
            activeCount: options.activeCount || 50000,   
            baseColor: options.baseColor || new THREE.Color(0x00f2ff),
            glowColor: options.glowColor || new THREE.Color(0x0088ff),
            lerpSpeed: options.lerpSpeed || 0.05,
            friction: options.friction || 0.92,
            mouseRadius: options.mouseRadius || { idle: 30, morph: 18 }
        };

        // Performance & Simulation
        this.profiler = new PerformanceProfiler(this);
        this.simulators = {
            cpu: new CPUSimulator(this),
            gpu: new GPUSimulator(this)
        };
        this.currentSimulator = this.simulators.cpu;

        this.visualState = {
            currentShapeType: 'idleField', 
            isMorphing: false,
            transitionProgress: 0,
            mouse: new THREE.Vector3(-1000, -1000, 0),
            clock: new THREE.Clock(),
            budgets: { ambient: 0.5, core: 0.2, expressive: 0.3 },
            sketch: { isDrawing: false, lastX: 0, lastY: 0 },
            transition: { active: false, speed: 0.05, startTime: 0 },
            navigation: {
                mode: 'orbit', // 'orbit' or 'fly'
                rotation: new THREE.Euler(0, 0, 0),
                targetRotation: new THREE.Euler(0, 0, 0),
                pan: { x: 0, y: 0, targetX: 0, targetY: 0 },
                zoom: options.zoom || 120,
                targetZoom: options.zoom || 120,
                isDragging: false,
                isPanning: false,
                lastMouse: { x: 0, y: 0 },
                sensitivity: {
                    orbit: 1.0,
                    fly: 1.0,
                    look: 1.0
                },
                keys: {}, // Track keyboard state
                velocity: new THREE.Vector3(0, 0, 0)
            },
            settle: {
                error: Infinity,
                sampledParticles: 0,
                stableFrames: 0,
                sceneRevision: 0
            },
            env: { rotation: 0, rotationSpeed: 0 },
            updaters: [],
            onUpdate: null,
            fx: {
                fragments: [],
                nextId: 1
            },
            sceneNodes: {
                byName: {},
                order: []
            },
            lastPayload: null 
        };

        this.initEventListeners();

        this.initScene();
        this.initResizeObserver();
        this.initParticles();
        this.animate();
        this.setVisualTarget('idleField');

        // Boot Hardware Probing
        this.profiler.probeHardware().then(() => {
            this.profiler.runBenchmark().then(res => {
                if (this.isDestroyed) return;
                this.setDensity(res.density, true);
            });
        });
    }

    _getViewportSize() {
        const width = this.container?.clientWidth || this.options.width || this.globalObject.innerWidth;
        const height = this.container?.clientHeight || this.options.height || this.globalObject.innerHeight;
        return {
            width: Math.max(1, width),
            height: Math.max(1, height)
        };
    }

    _dispatchEngineEvent(name, detail) {
        if (!this.globalObject?.dispatchEvent) return;
        const EventCtor = this.globalObject.CustomEvent || globalThis.CustomEvent;
        if (!EventCtor) return;
        this.globalObject.dispatchEvent(new EventCtor(name, { detail }));
    }

    _resetBackgroundToDefault() {
        this.setBackground({ type: 'solid', color: '#020205' });
    }

    setSimulatorMode(mode) {
        if (!this.simulators[mode]) return;
        this.currentSimulator.deactivate();
        this.currentSimulator = this.simulators[mode];
        this.currentSimulator.activate();
        this.visualState.mode = mode;

        // One-shot density verification on toggle
        const recommended = this.profiler.getRecommendedDensity(mode);
        this.setDensity(recommended, true);

        // Dynamic UI Limits based on mode
        const maxLimit = mode === 'gpu' ? 5000000 : 1000000;
        this._dispatchEngineEvent('engineModeChanged', { mode, maxDensity: maxLimit });
    }

    initScene() {
        const { width, height } = this._getViewportSize();
        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(104, width / height, 0.1, 10000);
        this.camera.position.set(0, 0, 120);
        this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        this.renderer.setSize(width, height);
        this.renderer.setPixelRatio(Math.min(this.globalObject.devicePixelRatio || 1, 2));
        this.renderer.domElement.style.display = 'block';
        this.renderer.domElement.style.width = '100%';
        this.renderer.domElement.style.height = '100%';
        this.container.appendChild(this.renderer.domElement);
        if (!this.documentObject?.createElement) {
            throw new Error('WegenaEngine requires a document-like object with createElement support.');
        }
        this.scratchCanvas = this.documentObject.createElement('canvas');
        this.sCtx = this.scratchCanvas.getContext('2d', { willReadFrequently: true });
        this.initBackground();
        this.initMetaballs();
        this.initLineConnections();
    }

    initResizeObserver() {
        const ResizeObserverCtor = this.globalObject.ResizeObserver || globalThis.ResizeObserver;
        if (!ResizeObserverCtor || !this.container) return;

        this.resizeObserver = new ResizeObserverCtor(() => {
            this.handleResize();
        });
        this.resizeObserver.observe(this.container);
    }

    initMetaballs() {
        this.metaballsEnabled = false;
        const { width: w, height: h } = this._getViewportSize();
        this.metaRT = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat });
        this.metaScene = new THREE.Scene();
        const quadVert = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position, 1.0); }`;
        const quadFrag = `
            varying vec2 vUv;
            uniform sampler2D u_tex;
            uniform vec2 u_res;   
            uniform float u_blur;  
            uniform float u_thresh;
            void main() {
                vec4 sum = vec4(0.0); float total = 0.0;
                float weights[3]; weights[0] = 0.4; weights[1] = 0.25; weights[2] = 0.05;
                for (int x = -2; x <= 2; x++) {
                    for (int y = -2; y <= 2; y++) {
                        float dist = length(vec2(x, y)); if (dist > 2.2) continue;
                        float w = exp(-dist * dist * 0.8);
                        vec2 off = vec2(float(x), float(y)) * u_res * u_blur;
                        sum += texture2D(u_tex, vUv + off) * w; total += w;
                    }
                }
                vec4 blurred = sum / total;
                float a = smoothstep(u_thresh - 0.05, u_thresh + 0.05, blurred.a);
                if (a < 0.01) discard;
                gl_FragColor = vec4(blurred.rgb / max(blurred.a, 0.001), a);
            }
        `;
        this.metaUniforms = { u_tex: { value: this.metaRT.texture }, u_res: { value: new THREE.Vector2(1 / w, 1 / h) }, u_blur: { value: 4.0 }, u_thresh: { value: 0.28 } };
        const quadMat = new THREE.ShaderMaterial({ uniforms: this.metaUniforms, vertexShader: quadVert, fragmentShader: quadFrag, transparent: true, depthWrite: false, depthTest: false });
        const quadGeo = new THREE.BufferGeometry();
        quadGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1,-1,0, 1,-1,0, 1,1,0, -1,-1,0, 1,1,0, -1,1,0]), 3));
        quadGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0,0, 1,0, 1,1, 0,0, 1,1, 0,1]), 2));
        this.metaQuad = new THREE.Mesh(quadGeo, quadMat);
        this.metaQuadScene = new THREE.Scene();
        this.metaQuadScene.add(this.metaQuad);
        this.metaOrtho = new THREE.OrthographicCamera(-1,1,1,-1, 0, 1);
    }

    setMetaballs(enabled, blur = 4.0, threshold = 0.28) {
        this.metaballsEnabled = enabled;
        if (this.metaUniforms) { this.metaUniforms.u_blur.value = blur; this.metaUniforms.u_thresh.value = threshold; }
    }

    initEventListeners() {
        this._boundOnKeyDown = (e) => {
            this.visualState.navigation.keys[e.code] = true;
            // Immediate shortcuts
            if (e.code === 'KeyR') this.resetNavigation();
            if (e.code === 'KeyF') this.focusScene();
            if (e.code === 'Tab') {
                e.preventDefault();
                this.setNavigationMode(this.visualState.navigation.mode === 'orbit' ? 'fly' : 'orbit');
            }
        };
        this._boundOnKeyUp = (e) => {
            this.visualState.navigation.keys[e.code] = false;
        };
        this.globalObject.addEventListener('keydown', this._boundOnKeyDown);
        this.globalObject.addEventListener('keyup', this._boundOnKeyUp);
    }

    setNavigationMode(mode) {
        this.visualState.navigation.mode = mode;
        if (mode === 'fly') {
            this.visualState.navigation.velocity.set(0, 0, 0);
        }
        // Emit event for UI to update
        this._dispatchEngineEvent('navModeChanged', { mode });
    }

    focusScene() {
        const bounds = new THREE.Box3();
        bounds.setFromArray(this.positions);
        const center = new THREE.Vector3();
        bounds.getCenter(center);
        const size = new THREE.Vector3();
        bounds.getSize(size);
        const maxDim = Math.max(size.x, size.y, size.z);
        
        const nav = this.visualState.navigation;
        nav.pan.targetX = center.x;
        nav.pan.targetY = center.y;
        nav.targetZoom = maxDim * 1.5;
        nav.targetRotation.set(0, 0, 0);
    }

    alignToAxis(axis) {
        const nav = this.visualState.navigation;
        nav.targetRotation.set(0, 0, 0);
        if (axis === 'x') nav.targetRotation.y = Math.PI / 2;
        if (axis === 'y') nav.targetRotation.x = Math.PI / 2;
        if (axis === 'z') nav.targetRotation.y = 0;
        if (axis === '-x') nav.targetRotation.y = -Math.PI / 2;
        if (axis === '-y') nav.targetRotation.x = -Math.PI / 2;
        if (axis === '-z') nav.targetRotation.y = Math.PI;
    }

    _renderMetaballs() {
        if (!this.metaballsEnabled || !this.pointsPhysical) return;
        const prevBg = this.scene.background; this.scene.background = null;
        if (this.matUniforms) this.matUniforms.u_metaPass.value = true;
        this.scene.remove(this.pointsPhysical); this.metaScene.add(this.pointsPhysical);
        this.renderer.setRenderTarget(this.metaRT); this.renderer.setClearColor(0x000000, 0); this.renderer.clear();
        this.renderer.render(this.metaScene, this.camera);
        if (this.matUniforms) this.matUniforms.u_metaPass.value = false;
        this.metaScene.remove(this.pointsPhysical); this.scene.add(this.pointsPhysical);
        this.scene.background = prevBg; this.renderer.setRenderTarget(null);
        this.renderer.render(this.metaQuadScene, this.metaOrtho);
    }

    initLineConnections() {
        this.linesEnabled = false; this.lineMaxDist = 12.0; this.lineCount = 2000;
        const geo = new THREE.BufferGeometry();
        this.linePosAttr = new THREE.BufferAttribute(new Float32Array(this.lineCount * 6), 3);
        this.lineColAttr = new THREE.BufferAttribute(new Float32Array(this.lineCount * 6), 3);
        geo.setAttribute('position', this.linePosAttr); geo.setAttribute('color', this.lineColAttr);
        const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false });
        this.lines = new THREE.LineSegments(geo, mat); this.lines.visible = false; this.scene.add(this.lines);
    }

    setLineConnections(enabled, maxDist = 12.0) {
        this.linesEnabled = enabled; this.lineMaxDist = maxDist;
        if (this.lines) this.lines.visible = enabled;
    }

    _updateLineConnections() {
        if (!this.linesEnabled || !this.lines) return;
        const pos = this.positions; const linePos = this.linePosAttr.array; const lineCol = this.lineColAttr.array;
        let lineIdx = 0; const maxD2 = this.lineMaxDist * this.lineMaxDist;
        const count = Math.min(this.config.particleCount, 2000);
        for (let i = 0; i < count; i++) {
            if (lineIdx >= this.lineCount) break;
            const i3 = i * 3; const x1 = pos[i3], y1 = pos[i3+1], z1 = pos[i3+2];
            const searchRange = 50; 
            for (let j = i + 1; j < Math.min(i + searchRange, count); j++) {
                if (lineIdx >= this.lineCount) break;
                const j3 = j * 3; const dx = x1 - pos[j3], dy = y1 - pos[j3+1], dz = z1 - pos[j3+2];
                if (dx*dx + dy*dy + dz*dz < maxD2) {
                    const l6 = lineIdx * 6;
                    linePos[l6] = x1; linePos[l6+1] = y1; linePos[l6+2] = z1;
                    linePos[l6+3] = pos[j3]; linePos[l6+4] = pos[j3+1]; linePos[l6+5] = pos[j3+2];
                    lineCol[l6] = this.colors[i3]; lineCol[l6+1] = this.colors[i3+1]; lineCol[l6+2] = this.colors[i3+2];
                    lineCol[l6+3] = this.colors[j3]; lineCol[l6+4] = this.colors[j3+1]; lineCol[l6+5] = this.colors[j3+2];
                    lineIdx++;
                }
            }
        }
        this.linePosAttr.needsUpdate = true; this.lineColAttr.needsUpdate = true;
        this.lines.geometry.setDrawRange(0, lineIdx * 2);
    }

    initBackground() {
        // Procedural Skybox using a large sphere
        const geometry = new THREE.SphereGeometry(6000, 32, 32);
        const vertexShader = `
            varying vec3 vWorldPosition;
            void main() {
                vec4 worldPosition = modelMatrix * vec4(position, 1.0);
                vWorldPosition = worldPosition.xyz;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `;
        const fragmentShader = `
            varying vec3 vWorldPosition;
            uniform vec3 u_topColor;
            uniform vec3 u_bottomColor;
            uniform vec3 u_lightColor[3];
            uniform vec3 u_lightPos[3];
            uniform float u_lightIntensity[3];
            uniform float u_exponent;
            uniform float u_offset;

            void main() {
                vec3 viewDir = normalize(vWorldPosition);
                float h = viewDir.y;
                float f = max(0.0, h + u_offset);
                vec3 sky = mix(u_bottomColor, u_topColor, pow(f, u_exponent));
                
                // Add Multi-point Lights (HDRI-like spots)
                vec3 lights = vec3(0.0);
                for(int i = 0; i < 3; i++) {
                    float d = max(0.0, dot(viewDir, normalize(u_lightPos[i])));
                    lights += u_lightColor[i] * pow(d, 40.0) * u_lightIntensity[i]; // Tight spot
                    lights += u_lightColor[i] * pow(d, 4.0) * u_lightIntensity[i] * 0.3; // Soft glow
                }
                
                gl_FragColor = vec4(sky + lights, 1.0);
            }
        `;
        this.bgUniforms = {
            u_topColor: { value: new THREE.Color('#020205') },
            u_bottomColor: { value: new THREE.Color('#020205') },
            u_lightColor: { value: [new THREE.Color(0,0,0), new THREE.Color(0,0,0), new THREE.Color(0,0,0)] },
            u_lightPos: { value: [new THREE.Vector3(1,1,1), new THREE.Vector3(-1,0.5,-1), new THREE.Vector3(0,-1,0)] },
            u_lightIntensity: { value: [0, 0, 0] },
            u_exponent: { value: 0.6 },
            u_offset: { value: 0.1 }
        };
        const material = new THREE.ShaderMaterial({
            vertexShader, fragmentShader, uniforms: this.bgUniforms, side: THREE.BackSide, depthWrite: false
        });
        this.skybox = new THREE.Mesh(geometry, material);
        this.scene.add(this.skybox);
        
        this.bgState = { 
            current: { top: '#020205', bottom: '#020205' }, 
            target: { top: '#020205', bottom: '#020205' }, 
            progress: 1.0, speed: 0.02 
        };
    }

    setBackground(desc) {
        if (typeof desc === 'string') {
            desc = { type: 'solid', color: desc };
        }
        
        let top = '#020205', bottom = '#020205';
        let lights = [
            { color: '#000000', pos: [1, 1, 1], intensity: 0 },
            { color: '#000000', pos: [-1, 0.5, -1], intensity: 0 },
            { color: '#000000', pos: [0, -1, 0], intensity: 0 }
        ];

        if (desc.type === 'solid') {
            top = bottom = desc.color || '#020205';
            // Subtle ambient spot even for solid
            lights[0] = { color: top, pos: [0, 1, 0], intensity: 0.2 };
        } else if (desc.type === 'linear' || desc.type === 'radial') {
            const stops = desc.stops || [];
            if (stops.length >= 1) top = stops[0].color;
            if (stops.length >= 2) bottom = stops[stops.length - 1].color;
            
            if (desc.type === 'radial') {
                // Bright center spot
                lights[0] = { color: top, pos: [0, 1, 0.5], intensity: 1.0 };
                lights[1] = { color: top, pos: [0.5, 0.5, -0.5], intensity: 0.3 };
            } else {
                // Linear: add horizontal "glow"
                lights[0] = { color: top, pos: [0, 1, 0], intensity: 0.5 };
                lights[1] = { color: bottom, pos: [0, -1, 0], intensity: 0.2 };
            }
        } else if (desc.type === 'hdri') {
            top = desc.sky?.top || '#020205';
            bottom = desc.sky?.bottom || '#010102';
            if (desc.lights) {
                desc.lights.forEach((l, i) => { if (i < 3) lights[i] = { ...lights[i], ...l }; });
            }
        }

        this.bgState.current = { 
            top: '#' + this.bgUniforms.u_topColor.value.getHex().toString(16).padStart(6, '0'), 
            bottom: '#' + this.bgUniforms.u_bottomColor.value.getHex().toString(16).padStart(6, '0'),
            lights: this.bgUniforms.u_lightColor.value.map((c, i) => ({
                color: '#' + c.getHex().toString(16).padStart(6, '0'),
                intensity: this.bgUniforms.u_lightIntensity.value[i],
                pos: [this.bgUniforms.u_lightPos.value[i].x, this.bgUniforms.u_lightPos.value[i].y, this.bgUniforms.u_lightPos.value[i].z]
            }))
        };
        
        this.bgState.target = { top, bottom, lights };
        this.bgState.progress = 0.0;
    }

    _tickBackground() {
        const s = this.bgState;
        if (s.progress < 1.0) {
            s.progress = Math.min(1.0, s.progress + s.speed);
            const c1 = new THREE.Color(s.current.top).lerp(new THREE.Color(s.target.top), s.progress);
            const c2 = new THREE.Color(s.current.bottom).lerp(new THREE.Color(s.target.bottom), s.progress);
            this.bgUniforms.u_topColor.value.copy(c1);
            this.bgUniforms.u_bottomColor.value.copy(c2);

            // Lerp Lights
            for(let i = 0; i < 3; i++) {
                const targetLight = s.target.lights[i];
                const currentLight = s.current.lights[i] || { color: '#000000', intensity: 0, pos: [0,1,0] };
                
                if (targetLight) {
                    const lCol = new THREE.Color(currentLight.color).lerp(new THREE.Color(targetLight.color), s.progress);
                    const lInt = currentLight.intensity + (targetLight.intensity - currentLight.intensity) * s.progress;
                    
                    this.bgUniforms.u_lightColor.value[i].copy(lCol);
                    this.bgUniforms.u_lightIntensity.value[i] = lInt;
                    
                    if (targetLight.pos && currentLight.pos) {
                        this.bgUniforms.u_lightPos.value[i].set(
                            currentLight.pos[0] + (targetLight.pos[0] - currentLight.pos[0]) * s.progress,
                            currentLight.pos[1] + (targetLight.pos[1] - currentLight.pos[1]) * s.progress,
                            currentLight.pos[2] + (targetLight.pos[2] - currentLight.pos[2]) * s.progress
                        );
                    }
                } else {
                    this.bgUniforms.u_lightIntensity.value[i] *= (1.0 - s.speed); // Fade out
                }
            }
        }
        // Keep skybox centered on camera to prevent parralax issues for the infinite background
        if (this.skybox && this.camera) {
            this.skybox.position.copy(this.camera.position);
        }
    }

    initParticles() {
        this.geometry = new THREE.BufferGeometry();
        const pCount = this.config.particleCount;
        this.positions = new Float32Array(pCount * 3); this.targetPositions = new Float32Array(pCount * 3);
        this.basePositions = new Float32Array(pCount * 3);
        this.colors = new Float32Array(pCount * 3); this.targetColors = new Float32Array(pCount * 3);
        this.roles = new Float32Array(pCount); this.materialTypes = new Float32Array(pCount);
        for (let i = 0; i < pCount; i++) {
            const i3 = i * 3; const radius = 300 + Math.random() * 900; const theta = Math.random() * Math.PI * 2; const phi = Math.acos(2 * Math.random() - 1);
            this.positions[i3] = radius * Math.sin(phi) * Math.cos(theta); this.positions[i3+1] = radius * Math.sin(phi) * Math.sin(theta); this.positions[i3+2] = radius * Math.cos(phi);
            this.colors[i3] = this.config.baseColor.r; this.colors[i3+1] = this.config.baseColor.g; this.colors[i3+2] = this.config.baseColor.b;
            this.targetColors[i3] = this.config.baseColor.r; this.targetColors[i3+1] = this.config.baseColor.g; this.targetColors[i3+2] = this.config.baseColor.b;
            this.roles[i] = 0; 
        }
        this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
        this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
        this.geometry.setAttribute('materialType', new THREE.BufferAttribute(this.materialTypes, 1));
        this.geometry.setAttribute('role', new THREE.BufferAttribute(this.roles, 1));
        this.geometry.setDrawRange(0, this.config.activeCount);

        const vertexShader = `
            attribute float materialType; attribute float role; varying vec3 vColor; varying float vMaterial; uniform float u_size; uniform bool u_metaPass;
            void main() {
                if (u_metaPass && int(role + 0.5) == 0) { gl_PointSize = 0.0; gl_Position = vec4(-2.0, -2.0, -2.0, 1.0); return; }
                vColor = color; vMaterial = materialType;
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                float ps = u_size * (300.0 / -mv.z);
                if (materialType > 0.5 && materialType < 2.5) ps *= 1.6;
                if (materialType > 3.5 && materialType < 4.5) ps *= 2.2;
                gl_PointSize = ps; gl_Position = projectionMatrix * mv;
            }
        `;
        const fragmentShader = `
            varying vec3 vColor; varying float vMaterial; uniform float u_time;
            void main() {
                vec2 co = gl_PointCoord - 0.5; float dist = length(co); int mt = int(vMaterial + 0.5);
                if (mt == 1 || mt == 2 || mt == 3) discard;
                if (mt == 0) { if (dist > 0.5) discard; float a = exp(-dist * dist * 7.0) * 0.95; gl_FragColor = vec4(vColor * (1.0 + a * 1.5), a); }
                else if (mt == 4) { if (dist > 0.5) discard; float core = exp(-dist * dist * 22.0); float spike = max(exp(-abs(co.x) * 22.0) * exp(-co.y * co.y * 3.0), exp(-abs(co.y) * 22.0) * exp(-co.x * co.x * 3.0)); float a = max(core, spike * 0.55); if (a < 0.01) discard; gl_FragColor = vec4(vColor * (1.0 + core * 3.5), a); }
                else { if (dist > 0.5) discard; float ring = smoothstep(0.05, 0.25, dist) * smoothstep(0.5, 0.3, dist); float shift = dist * 3.14 + u_time * 0.8; vec3 tint = vec3(0.5 + 0.5*sin(shift), 0.5 + 0.5*sin(shift+2.1), 0.5 + 0.5*sin(shift+4.2)); float a = exp(-dist * dist * 5.5) * 0.9 + ring * 0.5; gl_FragColor = vec4(mix(vColor, tint, ring * 0.6), a); }
            }
        `;
        const fragmentShaderPhysical = `
            varying vec3 vColor; varying float vMaterial; uniform float u_time;
            void main() {
                vec2 co = gl_PointCoord - 0.5; float dist = length(co); int mt = int(vMaterial + 0.5);
                if (mt == 0 || mt == 4 || mt == 5) discard;
                if (mt == 1) { if (dist > 0.49) discard; float edge = smoothstep(0.49, 0.48, dist); gl_FragColor = vec4(vColor, edge); }
                else if (mt == 2) { if (dist > 0.49) discard; float edge = smoothstep(0.49, 0.48, dist); vec2 n2 = co * 2.0; float nz = sqrt(max(0.001, 1.0 - dot(n2, n2))); vec3 norm = normalize(vec3(n2, nz)); vec3 ldir = normalize(vec3(0.6, 0.9, 1.0)); float spec = pow(max(dot(norm, ldir), 0.0), 28.0) * 0.85; vec3 col = vColor + vec3(spec); gl_FragColor = vec4(col, edge); }
                else { if (dist > 0.49) discard; float edge = smoothstep(0.49, 0.48, dist); gl_FragColor = vec4(vColor * 0.8, edge); }
            }
        `;
        this.matUniforms = { u_size: { value: 1.0 }, u_time: { value: 0.0 }, u_metaPass: { value: false } };
        this.material = new THREE.ShaderMaterial({ uniforms: this.matUniforms, vertexShader, fragmentShader, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
        this.points = new THREE.Points(this.geometry, this.material);
        this.materialPhysical = new THREE.ShaderMaterial({ uniforms: this.matUniforms, vertexShader, fragmentShader: fragmentShaderPhysical, vertexColors: true, transparent: true, blending: THREE.NormalBlending, depthWrite: true });
        this.pointsPhysical = new THREE.Points(this.geometry, this.materialPhysical);
        this.scene.add(this.pointsPhysical); this.scene.add(this.points);
    }

    setParticleMaterial(typeIndex) {
        for (let i = 0; i < this.config.particleCount; i++) this.materialTypes[i] = typeIndex;
        this.geometry.getAttribute('materialType').needsUpdate = true;
    }

    setParticleRangeMaterial(start, end, typeIndex) {
        const s = Math.max(0, start);
        const e = Math.min(this.config.particleCount, end);
        for (let i = s; i < e; i++) this.materialTypes[i] = typeIndex;
        this.geometry.getAttribute('materialType').needsUpdate = true;
    }

    setParticleSize(v) { if (this.matUniforms) this.matUniforms.u_size.value = v; }

    clearFxFragments() {
        this.visualState.fx.fragments = [];
    }

    clearSceneNodes() {
        this.visualState.sceneNodes.byName = {};
        this.visualState.sceneNodes.order = [];
    }

    registerSceneNode(name, descriptor = {}) {
        if (!name || typeof name !== 'string') {
            throw new Error('Scene node name is required.');
        }
        const normalizedName = name.trim();
        if (!normalizedName) {
            throw new Error('Scene node name is required.');
        }
        const prev = this.visualState.sceneNodes.byName[normalizedName] || {};
        const next = {
            name: normalizedName,
            start: descriptor.start ?? prev.start ?? null,
            end: descriptor.end ?? prev.end ?? null,
            kind: descriptor.kind ?? prev.kind ?? null,
            material: descriptor.material ?? prev.material ?? null,
            tags: Array.isArray(descriptor.tags) ? [...descriptor.tags] : (prev.tags || []),
            meta: descriptor.meta ? { ...descriptor.meta } : (prev.meta || {}),
            source: descriptor.source ?? prev.source ?? null
        };
        this.visualState.sceneNodes.byName[normalizedName] = next;
        if (!this.visualState.sceneNodes.order.includes(normalizedName)) {
            this.visualState.sceneNodes.order.push(normalizedName);
        }
        return next;
    }

    nameRange(name, start, end, descriptor = {}) {
        return this.registerSceneNode(name, {
            ...descriptor,
            start,
            end
        });
    }

    getSceneNode(name) {
        return this.visualState.sceneNodes.byName[name] || null;
    }

    listSceneNodes() {
        return this.visualState.sceneNodes.order.map((name) => this.visualState.sceneNodes.byName[name]).filter(Boolean);
    }

    _spawnFxFragment(options = {}) {
        const pCount = this.config.particleCount;
        const start = Math.max(0, Math.min(pCount - 1, options.start ?? 0));
        const end = Math.max(start, Math.min(pCount, options.end ?? start));
        const center = options.center || { x: 0, y: 0, z: 0 };
        const velocity = options.velocity || { x: 0, y: 0, z: 0 };
        const color = options.color ? new THREE.Color(options.color) : null;
        const secondaryColor = options.secondaryColor ? new THREE.Color(options.secondaryColor) : null;
        const spread = options.spread || { x: 0, y: 0, z: 0 };
        const rotation = options.rotation || 0;
        const angularVelocity = options.angularVelocity || 0;
        const fragment = {
            id: this.visualState.fx.nextId++,
            start,
            end,
            center: { x: center.x || 0, y: center.y || 0, z: center.z || 0 },
            velocity: { x: velocity.x || 0, y: velocity.y || 0, z: velocity.z || 0 },
            gravity: options.gravity ?? -18,
            drag: options.drag ?? 0.985,
            bounce: options.bounce ?? 0.35,
            floorY: options.floorY ?? -60,
            life: options.life ?? 1.4,
            age: 0,
            rotation,
            angularVelocity,
            fade: options.fade ?? true,
            kind: options.kind || 'generic',
            color,
            secondaryColor,
            material: options.material,
            waveAmp: options.waveAmp ?? 0,
            waveFreq: options.waveFreq ?? 0,
            drift: options.drift || { x: 0, y: 0, z: 0 },
            spread: { x: spread.x || 0, y: spread.y || 0, z: spread.z || 0 }
        };

        for (let i = start; i < end; i++) {
            const i3 = i * 3;
            const rx = (Math.random() - 0.5) * fragment.spread.x;
            const ry = (Math.random() - 0.5) * fragment.spread.y;
            const rz = (Math.random() - 0.5) * fragment.spread.z;
            this.basePositions[i3] = this.targetPositions[i3] = fragment.center.x + rx;
            this.basePositions[i3 + 1] = this.targetPositions[i3 + 1] = fragment.center.y + ry;
            this.basePositions[i3 + 2] = this.targetPositions[i3 + 2] = fragment.center.z + rz;
            if (fragment.color) {
                this.targetColors[i3] = fragment.color.r;
                this.targetColors[i3 + 1] = fragment.color.g;
                this.targetColors[i3 + 2] = fragment.color.b;
            }
            this.roles[i] = 2;
        }

        if (fragment.material !== undefined) {
            this.setParticleRangeMaterial(start, end, fragment.material);
        }

        if (options.name) {
            this.nameRange(options.name, start, end, {
                kind: options.kind || 'fx',
                material: fragment.material,
                tags: options.tags || ['fx'],
                source: 'fx'
            });
        }

        this.visualState.fx.fragments.push(fragment);
        return fragment;
    }

    spawnBurst(options = {}) {
        const count = Math.max(1, options.count ?? 1200);
        const start = Math.max(0, Math.min(this.config.particleCount - 1, options.start ?? 0));
        const end = Math.max(start + 1, Math.min(this.config.particleCount, options.end ?? (start + count)));
        const center = options.center || { x: 0, y: 0, z: 0 };
        const baseSpeed = options.speed ?? 36;
        const spread = options.spread || 10;
        const velocityJitter = options.velocityJitter ?? 0.45;
        const color = options.color || '#ffb347';
        const material = options.material ?? 0;
        const fragmentCount = Math.max(3, options.fragments ?? 12);
        const fragmentSize = Math.max(1, Math.floor((end - start) / fragmentCount));
        const created = [];

        for (let f = 0; f < fragmentCount; f++) {
            const fragStart = start + f * fragmentSize;
            const fragEnd = f === fragmentCount - 1 ? end : Math.min(end, fragStart + fragmentSize);
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.acos(2 * Math.random() - 1);
            const dir = {
                x: Math.sin(phi) * Math.cos(theta),
                y: Math.sin(phi) * Math.sin(theta),
                z: Math.cos(phi)
            };
            const speed = baseSpeed * (0.6 + Math.random() * 0.9);
            created.push(this._spawnFxFragment({
                start: fragStart,
                end: fragEnd,
                center,
                velocity: {
                    x: dir.x * speed * (1 + (Math.random() - 0.5) * velocityJitter),
                    y: dir.y * speed * (1 + (Math.random() - 0.5) * velocityJitter) + (options.upwardBias || 0),
                    z: dir.z * speed * (1 + (Math.random() - 0.5) * velocityJitter)
                },
                gravity: options.gravity ?? -22,
                drag: options.drag ?? 0.976,
                bounce: options.bounce ?? 0.26,
                floorY: options.floorY ?? -60,
                life: options.life ?? 1.2,
                color,
                material,
                angularVelocity: (Math.random() - 0.5) * 5,
                spread: { x: spread, y: spread, z: spread }
            }));
        }

        return created;
    }

    spawnDebris(options = {}) {
        return this.spawnBurst({
            ...options,
            material: options.material ?? 3,
            color: options.color || '#8a6a52',
            gravity: options.gravity ?? -30,
            drag: options.drag ?? 0.982,
            bounce: options.bounce ?? 0.38,
            speed: options.speed ?? 24,
            life: options.life ?? 1.8,
            upwardBias: options.upwardBias ?? 8
        });
    }

    spawnSmokeColumn(options = {}) {
        const count = Math.max(1, options.count ?? 1000);
        const start = Math.max(0, Math.min(this.config.particleCount - 1, options.start ?? 0));
        const end = Math.max(start + 1, Math.min(this.config.particleCount, options.end ?? (start + count)));
        const center = options.center || { x: 0, y: 0, z: 0 };
        const fragmentCount = Math.max(3, options.fragments ?? 8);
        const fragmentSize = Math.max(1, Math.floor((end - start) / fragmentCount));
        const created = [];

        for (let f = 0; f < fragmentCount; f++) {
            const fragStart = start + f * fragmentSize;
            const fragEnd = f === fragmentCount - 1 ? end : Math.min(end, fragStart + fragmentSize);
            created.push(this._spawnFxFragment({
                start: fragStart,
                end: fragEnd,
                center: {
                    x: center.x + (Math.random() - 0.5) * 6,
                    y: center.y + Math.random() * 6,
                    z: center.z + (Math.random() - 0.5) * 6
                },
                velocity: {
                    x: (Math.random() - 0.5) * 3,
                    y: 8 + Math.random() * 6,
                    z: (Math.random() - 0.5) * 3
                },
                gravity: options.gravity ?? -2,
                drag: options.drag ?? 0.992,
                bounce: 0,
                floorY: options.floorY ?? -1000,
                life: options.life ?? 2.4,
                color: options.color || '#b0b0b0',
                material: options.material ?? 0,
                angularVelocity: (Math.random() - 0.5) * 1.5,
                spread: { x: 8, y: 8, z: 8 }
            }));
        }
        return created;
    }

    spawnFireJet(options = {}) {
        const count = Math.max(1, options.count ?? 1800);
        const start = Math.max(0, Math.min(this.config.particleCount - 1, options.start ?? 0));
        const end = Math.max(start + 1, Math.min(this.config.particleCount, options.end ?? (start + count)));
        const center = options.center || { x: 0, y: 0, z: 0 };
        const fragmentCount = Math.max(4, options.fragments ?? 12);
        const fragmentSize = Math.max(1, Math.floor((end - start) / fragmentCount));
        const created = [];

        for (let f = 0; f < fragmentCount; f++) {
            const fragStart = start + f * fragmentSize;
            const fragEnd = f === fragmentCount - 1 ? end : Math.min(end, fragStart + fragmentSize);
            created.push(this._spawnFxFragment({
                start: fragStart,
                end: fragEnd,
                center: {
                    x: center.x + (Math.random() - 0.5) * 4,
                    y: center.y + Math.random() * 2,
                    z: center.z + (Math.random() - 0.5) * 4
                },
                velocity: {
                    x: (Math.random() - 0.5) * 4,
                    y: 12 + Math.random() * 8,
                    z: (Math.random() - 0.5) * 4
                },
                gravity: options.gravity ?? -6,
                drag: options.drag ?? 0.988,
                bounce: 0,
                floorY: options.floorY ?? -1000,
                life: options.life ?? 1.5,
                color: options.color || '#ff9c3c',
                secondaryColor: options.secondaryColor || '#ff3c1f',
                material: options.material ?? 0,
                kind: 'fire',
                angularVelocity: (Math.random() - 0.5) * 2.4,
                waveAmp: options.waveAmp ?? 1.6,
                waveFreq: options.waveFreq ?? 4.2,
                spread: { x: 4, y: 6, z: 4 }
            }));
        }
        return created;
    }

    spawnEngineExhaust(options = {}) {
        const count = Math.max(1, options.count ?? 3200);
        const start = Math.max(0, Math.min(this.config.particleCount - 1, options.start ?? 0));
        const end = Math.max(start + 1, Math.min(this.config.particleCount, options.end ?? (start + count)));
        const center = options.center || options.origin || { x: 0, y: 0, z: 0 };
        const direction = options.direction || { x: 0, y: -1, z: 0 };
        const fragmentCount = Math.max(6, options.fragments ?? 18);
        const fragmentSize = Math.max(1, Math.floor((end - start) / fragmentCount));
        const created = [];
        const dirLen = Math.hypot(direction.x || 0, direction.y || 0, direction.z || 0) || 1;
        const dir = {
            x: (direction.x || 0) / dirLen,
            y: (direction.y || -1) / dirLen,
            z: (direction.z || 0) / dirLen
        };
        const speed = options.speed ?? 26;
        const coneSpread = options.coneSpread ?? 0.42;
        const plumeLength = options.plumeLength ?? 5.5;

        for (let f = 0; f < fragmentCount; f++) {
            const fragStart = start + f * fragmentSize;
            const fragEnd = f === fragmentCount - 1 ? end : Math.min(end, fragStart + fragmentSize);
            const t = fragmentCount <= 1 ? 0 : f / (fragmentCount - 1);
            const lateralScale = 1.5 + t * 8.5;
            const coreBrightness = 1 - t * 0.6;
            created.push(this._spawnFxFragment({
                start: fragStart,
                end: fragEnd,
                center: {
                    x: center.x + dir.x * plumeLength * t,
                    y: center.y + dir.y * plumeLength * t,
                    z: center.z + dir.z * plumeLength * t
                },
                velocity: {
                    x: dir.x * (speed + Math.random() * 8) + (Math.random() - 0.5) * coneSpread * lateralScale,
                    y: dir.y * (speed + Math.random() * 10) + (Math.random() - 0.5) * coneSpread * lateralScale * 0.65,
                    z: dir.z * (speed + Math.random() * 8) + (Math.random() - 0.5) * coneSpread * lateralScale
                },
                gravity: options.gravity ?? 0,
                drag: options.drag ?? 0.982,
                bounce: 0,
                floorY: options.floorY ?? -1000,
                life: options.life ?? (0.8 + t * 0.7),
                color: t < 0.28 ? (options.coreColor || '#fff4cf') : (options.color || '#ffd166'),
                secondaryColor: t < 0.35 ? (options.secondaryColor || '#ff8a2a') : (options.tailColor || '#ff4d1f'),
                material: options.material ?? 0,
                kind: 'engine_exhaust',
                angularVelocity: (Math.random() - 0.5) * 1.4,
                waveAmp: options.waveAmp ?? (0.8 + t * 1.6),
                waveFreq: options.waveFreq ?? (5.4 + t * 1.2),
                drift: {
                    x: (Math.random() - 0.5) * 0.4,
                    y: 0,
                    z: (Math.random() - 0.5) * 0.4
                },
                spread: {
                    x: 1.2 + lateralScale * coreBrightness,
                    y: 1.6 + t * 3.4,
                    z: 1.2 + lateralScale * coreBrightness
                }
            }));
        }
        return created;
    }

    spawnWaterFlow(options = {}) {
        const count = Math.max(1, options.count ?? 2000);
        const start = Math.max(0, Math.min(this.config.particleCount - 1, options.start ?? 0));
        const end = Math.max(start + 1, Math.min(this.config.particleCount, options.end ?? (start + count)));
        const center = options.center || { x: 0, y: 0, z: 0 };
        const direction = options.direction || { x: 1, y: 0, z: 0 };
        const fragmentCount = Math.max(4, options.fragments ?? 14);
        const fragmentSize = Math.max(1, Math.floor((end - start) / fragmentCount));
        const created = [];
        const dirLen = Math.hypot(direction.x || 0, direction.y || 0, direction.z || 0) || 1;
        const dir = {
            x: (direction.x || 0) / dirLen,
            y: (direction.y || 0) / dirLen,
            z: (direction.z || 0) / dirLen
        };
        const speed = options.speed ?? 14;

        for (let f = 0; f < fragmentCount; f++) {
            const fragStart = start + f * fragmentSize;
            const fragEnd = f === fragmentCount - 1 ? end : Math.min(end, fragStart + fragmentSize);
            created.push(this._spawnFxFragment({
                start: fragStart,
                end: fragEnd,
                center: {
                    x: center.x + dir.x * f * 4,
                    y: center.y + (Math.random() - 0.5) * 2,
                    z: center.z + dir.z * f * 4
                },
                velocity: {
                    x: dir.x * speed + (Math.random() - 0.5) * 2,
                    y: dir.y * speed + (Math.random() - 0.5) * 0.8,
                    z: dir.z * speed + (Math.random() - 0.5) * 2
                },
                gravity: options.gravity ?? -4,
                drag: options.drag ?? 0.993,
                bounce: options.bounce ?? 0.12,
                floorY: options.floorY ?? center.y - 2,
                life: options.life ?? 2.2,
                color: options.color || '#3cb6ff',
                secondaryColor: options.secondaryColor || '#8cecff',
                material: options.material ?? 0,
                kind: 'water',
                angularVelocity: (Math.random() - 0.5) * 0.8,
                waveAmp: options.waveAmp ?? 1.2,
                waveFreq: options.waveFreq ?? 2.8,
                spread: { x: 6, y: 2, z: 6 }
            }));
        }
        return created;
    }

    _updateFxFragments(delta) {
        const fragments = this.visualState.fx.fragments;
        if (!fragments?.length) return;
        const alive = [];
        for (const fragment of fragments) {
            fragment.age += delta;
            if (fragment.age >= fragment.life) {
                continue;
            }

            fragment.velocity.x *= fragment.drag;
            fragment.velocity.y = fragment.velocity.y * fragment.drag + fragment.gravity * delta;
            fragment.velocity.z *= fragment.drag;
            fragment.center.x += fragment.velocity.x * delta;
            fragment.center.y += fragment.velocity.y * delta;
            fragment.center.z += fragment.velocity.z * delta;
            fragment.center.x += (fragment.drift?.x || 0) * delta;
            fragment.center.y += (fragment.drift?.y || 0) * delta;
            fragment.center.z += (fragment.drift?.z || 0) * delta;
            fragment.rotation += fragment.angularVelocity * delta;

            if (fragment.center.y < fragment.floorY) {
                fragment.center.y = fragment.floorY;
                if (Math.abs(fragment.velocity.y) > 0.5) {
                    fragment.velocity.y = Math.abs(fragment.velocity.y) * fragment.bounce;
                    fragment.velocity.x *= 0.92;
                    fragment.velocity.z *= 0.92;
                } else {
                    fragment.velocity.y = 0;
                }
            }

            const fadeT = fragment.fade ? Math.max(0, 1 - fragment.age / fragment.life) : 1;
            const cos = Math.cos(fragment.rotation);
            const sin = Math.sin(fragment.rotation);
            const wave = fragment.waveAmp
                ? Math.sin(fragment.age * fragment.waveFreq + fragment.id * 0.37) * fragment.waveAmp
                : 0;
            for (let i = fragment.start; i < fragment.end; i++) {
                const i3 = i * 3;
                const localX = this.basePositions[i3] - fragment.center.x;
                const localY = this.basePositions[i3 + 1] - fragment.center.y;
                const localZ = this.basePositions[i3 + 2] - fragment.center.z;
                const rotX = localX * cos - localZ * sin;
                const rotZ = localX * sin + localZ * cos;
                let targetX = fragment.center.x + rotX;
                let targetY = fragment.center.y + localY;
                let targetZ = fragment.center.z + rotZ;

                if (fragment.kind === 'fire') {
                    targetX += Math.sin(fragment.age * 6 + i * 0.01) * (0.4 + wave * 0.2);
                    targetZ += Math.cos(fragment.age * 5 + i * 0.013) * (0.4 + wave * 0.2);
                    targetY += Math.abs(wave) * 0.6;
                } else if (fragment.kind === 'engine_exhaust') {
                    targetX += Math.sin(fragment.age * 7.5 + i * 0.012) * (0.28 + Math.abs(wave) * 0.18);
                    targetZ += Math.cos(fragment.age * 6.8 + i * 0.011) * (0.28 + Math.abs(wave) * 0.18);
                    targetY += wave * 0.18;
                } else if (fragment.kind === 'water') {
                    targetY += wave * 0.35;
                    targetX += Math.sin(fragment.age * 3 + i * 0.005) * 0.25;
                    targetZ += Math.cos(fragment.age * 2.7 + i * 0.006) * 0.25;
                }

                this.targetPositions[i3] = targetX;
                this.targetPositions[i3 + 1] = targetY;
                this.targetPositions[i3 + 2] = targetZ;

                if (fragment.color) {
                    const mixT = fragment.secondaryColor
                        ? Math.max(0, Math.min(1, (fragment.kind === 'fire' || fragment.kind === 'engine_exhaust') ? (1 - fadeT) : (0.5 + wave * 0.08)))
                        : 0;
                    const r = fragment.secondaryColor ? (fragment.color.r * (1 - mixT) + fragment.secondaryColor.r * mixT) : fragment.color.r;
                    const g = fragment.secondaryColor ? (fragment.color.g * (1 - mixT) + fragment.secondaryColor.g * mixT) : fragment.color.g;
                    const b = fragment.secondaryColor ? (fragment.color.b * (1 - mixT) + fragment.secondaryColor.b * mixT) : fragment.color.b;
                    const alphaTint = fragment.kind === 'water' ? (0.7 + fadeT * 0.3) : fadeT;
                    this.targetColors[i3] = r * alphaTint;
                    this.targetColors[i3 + 1] = g * alphaTint;
                    this.targetColors[i3 + 2] = b * alphaTint;
                }
            }

            alive.push(fragment);
        }
        this.visualState.fx.fragments = alive;
    }

    setControlsManager(manager) {
        this.controlsManager = manager || null;
    }

    getControlsManager() {
        return this.controlsManager;
    }

    getPresetRegistry() {
        return this.presetRegistry || {};
    }

    setPresetRegistry(registry) {
        this.presetRegistry = registry || {};
    }

    getRenderSnapshot() {
        const nav = this.visualState.navigation;
        return {
            engineVersion: this.version,
            sceneScriptApiVersion: this.sceneScriptApiVersion,
            sceneRevision: this.sceneLoadRevision,
            density: this.config.activeCount,
            particleCount: this.config.particleCount,
            particleSize: this.matUniforms?.u_size?.value ?? null,
            zoom: nav.zoom,
            targetZoom: nav.targetZoom,
            navigationMode: nav.mode,
            metaballsEnabled: !!this.metaballsEnabled,
            lineConnectionsEnabled: !!this.linesEnabled,
            simulatorMode: this.visualState.mode || 'cpu',
            viewport: this._getViewportSize(),
            controls: this.controlsManager?.getState?.() || null,
            settle: { ...this.visualState.settle }
        };
    }

    getRuntimeInfo() {
        return {
            engineVersion: this.version,
            sceneScriptApiVersion: this.sceneScriptApiVersion
        };
    }

    _now() {
        return this.globalObject?.performance?.now?.() ?? Date.now();
    }

    _beginSceneRevision() {
        this.sceneLoadRevision += 1;
        this.visualState.settle = {
            error: Infinity,
            sampledParticles: 0,
            stableFrames: 0,
            sceneRevision: this.sceneLoadRevision
        };
    }

    _measureSceneSettle() {
        const { activeCount: particleCount } = this.config;
        if (!particleCount || !this.positions || !this.targetPositions || !this.roles) {
            return { error: Infinity, sampledParticles: 0 };
        }

        const desiredSamples = 96;
        const step = Math.max(1, Math.floor(particleCount / desiredSamples));
        let sampledParticles = 0;
        let errorSum = 0;

        for (let i = 0; i < particleCount; i += step) {
            if (this.roles[i] !== 2) continue;
            const i3 = i * 3;
            const dx = this.targetPositions[i3] - this.positions[i3];
            const dy = this.targetPositions[i3 + 1] - this.positions[i3 + 1];
            const dz = this.targetPositions[i3 + 2] - this.positions[i3 + 2];
            errorSum += Math.abs(dx) + Math.abs(dy) + Math.abs(dz);
            sampledParticles += 1;
        }

        if (!sampledParticles) {
            return { error: Infinity, sampledParticles: 0 };
        }

        return {
            error: errorSum / sampledParticles,
            sampledParticles
        };
    }

    _processSettleRequests(sample) {
        if (!this.pendingSettleRequests.length) return;

        const now = this._now();
        this.pendingSettleRequests = this.pendingSettleRequests.filter((request) => {
            if (request.revision !== this.sceneLoadRevision) {
                request.resolve({
                    settled: false,
                    reason: 'superseded',
                    revision: request.revision,
                    currentRevision: this.sceneLoadRevision
                });
                return false;
            }

            request.observedFrames += 1;
            const elapsedMs = now - request.startedAt;
            const hasStaticSample = sample.sampledParticles > 0;
            if (hasStaticSample && sample.error <= request.threshold) {
                request.stableFrames += 1;
            } else {
                request.stableFrames = 0;
            }

            if (
                elapsedMs >= request.minElapsedMs &&
                request.observedFrames >= request.minFrames &&
                hasStaticSample &&
                request.stableFrames >= request.stableFramesRequired
            ) {
                request.resolve({
                    settled: true,
                    reason: 'settled',
                    revision: request.revision,
                    sampledParticles: sample.sampledParticles,
                    error: sample.error,
                    elapsedMs
                });
                return false;
            }

            if ((now - request.startedAt) >= request.timeoutMs) {
                request.resolve({
                    settled: false,
                    reason: 'timeout',
                    revision: request.revision,
                    sampledParticles: sample.sampledParticles,
                    error: sample.error,
                    elapsedMs
                });
                return false;
            }

            return true;
        });
    }

    waitForSceneSettle(options = {}) {
        const revision = options.revision ?? this.sceneLoadRevision;
        return new Promise((resolve) => {
            this.pendingSettleRequests.push({
                resolve,
                revision,
                threshold: options.threshold ?? 0.45,
                stableFramesRequired: options.stableFrames ?? 18,
                minFrames: options.minFrames ?? 14,
                minElapsedMs: options.minElapsedMs ?? 1500,
                timeoutMs: options.timeoutMs ?? 8000,
                startedAt: this._now(),
                stableFrames: 0,
                observedFrames: 0
            });
        });
    }

    captureCanvasDataUrl(options = {}) {
        const canvas = this.renderer?.domElement;
        if (!canvas?.toDataURL) {
            throw new Error('Canvas screenshot capture is unavailable.');
        }
        return canvas.toDataURL(options.type || 'image/png', options.quality);
    }

    _normalizePublicSourcePath(path) {
        if (typeof path !== 'string' || !path.trim()) return null;
        return path.startsWith('/') ? path : `/${path}`;
    }

    async captureScreenshotOnNextSettle(options = {}) {
        const revision = options.revision ?? this.sceneLoadRevision;
        const settleResult = await this.waitForSceneSettle({ ...options, revision });
        const canCaptureOnTimeout = options.captureOnTimeout !== false;
        const timedOutButReady = canCaptureOnTimeout &&
            settleResult?.reason === 'timeout' &&
            (settleResult.elapsedMs ?? 0) >= (options.minElapsedMs ?? 1500);

        if (!settleResult?.settled && !timedOutButReady) {
            return null;
        }
        return {
            ...settleResult,
            dataUrl: this.captureCanvasDataUrl(options)
        };
    }

    _resolveSceneScriptModule(exportsValue, moduleValue) {
        const exported = moduleValue?.exports ?? exportsValue;
        if (typeof exported === 'function') {
            return {
                handler: exported,
                meta: exported.meta || exported.metadata || null
            };
        }

        if (exported && typeof exported === 'object' && typeof exported.run === 'function') {
            return {
                handler: exported.run,
                meta: exported.meta || exported.metadata || exported.run.meta || null
            };
        }

        throw new Error('Scene script must export a function or an object with run(engine).');
    }

    _validateSceneScriptMeta(meta) {
        if (!meta || typeof meta !== 'object') return null;

        const normalized = {
            scriptVersion: meta.scriptVersion || meta.version || null,
            engineVersion: meta.engineVersion || meta.engine || null,
            sceneScriptApiVersion: meta.sceneScriptApiVersion || meta.apiVersion || null,
            label: meta.label || meta.name || null
        };

        if (normalized.engineVersion && !isVersionCompatible(normalized.engineVersion, this.version)) {
            throw new Error(
                `Scene script expects engine ${normalized.engineVersion}, but runtime is ${this.version}.`
            );
        }

        if (normalized.sceneScriptApiVersion && !isVersionCompatible(normalized.sceneScriptApiVersion, this.sceneScriptApiVersion)) {
            throw new Error(
                `Scene script expects API ${normalized.sceneScriptApiVersion}, but runtime API is ${this.sceneScriptApiVersion}.`
            );
        }

        return normalized;
    }

    applySceneScriptSource(scriptSource) {
        if (!scriptSource) return;
        const module = { exports: null };
        const exports = {};
        try {
            const runtime = new Function('module', 'exports', 'THREE', 'window', scriptSource);
            runtime(module, exports, THREE, this.globalObject);
            const { handler, meta } = this._resolveSceneScriptModule(exports, module);
            const normalizedMeta = this._validateSceneScriptMeta(meta);
            this._beginSceneRevision();

            // Set state once
            this.visualState.currentShapeType = 'script';
            this.visualState.lastPayload = {
                scriptSource,
                scriptMeta: normalizedMeta,
                engineVersion: this.version,
                sceneScriptApiVersion: this.sceneScriptApiVersion,
                sceneRevision: this.sceneLoadRevision
            };
            
            // Clean dynamic state
            this.visualState.updaters = [];
            this.visualState.onUpdate = null;
            this.visualState.env.rotationSpeed = 0;
            this.visualState.env.rotation = 0;
            this.clearFxFragments();
            this.clearSceneNodes();
            this._resetBackgroundToDefault();

            handler(this);
        } catch (e) {
            console.error("Error executing scene script:", e);
        }
    }

    runScript(scriptSource) {
        return this.applySceneScriptSource(scriptSource);
    }

    async loadSceneScript(scriptUrl) {
        if (!this.fetchImpl) {
            throw new Error('loadSceneScript requires fetch support.');
        }

        const response = await this.fetchImpl(scriptUrl);
        if (!response.ok) {
            throw new Error(`Failed to load scene script: ${scriptUrl} (${response.status})`);
        }

        const scriptSource = await response.text();
        this.applySceneScriptSource(scriptSource);
        this._dispatchEngineEvent('fileSceneLoaded', {
            sourcePath: this._normalizePublicSourcePath(scriptUrl),
            kind: 'script'
        });
        return scriptSource;
    }

    async setVisualTarget(type, payload = null) {
        this.visualState.currentShapeType = type; this.visualState.lastPayload = payload; this.visualState.isMorphing = (type !== 'idleField');
        for (let i = 0; i < this.config.particleCount; i++) this.roles[i] = 0;
        if (payload?.version && payload?.config) return this.loadScene(payload);
        if (['text', 'sketch', 'matrix', 'path', 'orb', 'idleField'].includes(type)) {
            this.setParticleMaterial(0); this.setBackground({ type: 'solid', color: '#020205' });
            this.visualState.onUpdate = null; this.visualState.env.rotationSpeed = 0; this.visualState.env.rotation = 0;
        }
        this._applySubConfig(payload?.config);
        const presets = this.getPresetRegistry();
        switch(type) {
            case 'script': 
                if (payload?.scriptSource) this.applySceneScriptSource(payload.scriptSource);
                break;
            case 'galaxy': presets.generateGalaxy?.(this); break;
            case 'solarSystem': presets.generateSolarSystem?.(this); break;
            case 'landscape': presets.generateLandscape?.(this); break;
            case "earth": presets.generateEarth?.(this); break;
            case 'text': this.textToPoints(payload); break;
            case 'sketch': this.sketchToPoints(); break;
            case 'matrix': this.matrixToPoints(payload); break;
            case 'path': this.pathToPoints(payload); break;
            case 'orb': this.composeOrb(); break;
            default: this.composeStarfield(); break;
        }
    }

    loadScene(scene) {
        if (!scene || !scene.config) return; const { config, content, animation } = scene;
        this._resetBackgroundToDefault();
        if (config.optics?.fov) { this.setFOV(config.optics.fov); }
        if (config.particles) { if (config.particles.density) this.setDensity(config.particles.density, false); if (config.particles.size !== undefined) this.setParticleSize(config.particles.size); if (config.particles.material !== undefined) this.setParticleMaterial(config.particles.material); }
        if (config.env) { if (config.env.background) this.setBackground(config.env.background); if (config.env.rotationSpeed !== undefined) this.visualState.env.rotationSpeed = config.env.rotationSpeed; }
        if (config.camera) { const nav = this.visualState.navigation; if (config.camera.zoom !== undefined) nav.targetZoom = config.camera.zoom; if (config.camera.rotation) { if (config.camera.rotation.x !== undefined) nav.targetRotation.x = config.camera.rotation.x; if (config.camera.rotation.y !== undefined) nav.targetRotation.y = config.camera.rotation.y; } if (config.camera.pan) { if (config.camera.pan.x !== undefined) nav.pan.targetX = config.camera.pan.x; if (config.camera.pan.y !== undefined) nav.pan.targetY = config.camera.pan.y; } }
        if (content) { this.visualState.updaters = []; if (content.type === 'composition' && content.elements) { let pos = 0; content.elements.forEach(el => { const budget = el.budget || 0.1; this._loadElement(el, Math.floor(pos * this.config.particleCount), Math.min(this.config.particleCount, Math.floor((pos + budget) * this.config.particleCount))); pos += budget; }); } else { this._loadElement(content, 0, Math.floor(this.config.particleCount * 0.85)); } this.visualState.onUpdate = (time, delta) => this.visualState.updaters.forEach(fn => fn(time, delta)); }
        if (animation && animation.type) this._applyAnimation(animation, this.visualState);
    }

    _loadElement(el, start, end) {
        const { generator, modifiers, animation, data = {}, type, elements } = el;
        if (type === 'composition' || generator?.type === 'composition') {
            const list = elements || generator?.elements || []; let pos = 0; const range = end - start;
            list.forEach(sub => { const b = sub.budget || (1/list.length); const mData = { ...data, ...(sub.data || {}) }; if (data.offset && sub.data?.offset) mData.offset = { x: (data.offset.x||0)+(sub.data.offset.x||0), y: (data.offset.y||0)+(sub.data.offset.y||0), z: (data.offset.z||0)+(sub.data.offset.z||0) }; else if (data.offset) mData.offset = data.offset; this._loadElement({ ...sub, data: mData }, start + Math.floor(pos*range), start + Math.min(range, Math.floor((pos+b)*range))); pos += b; });
            return;
        }
        this._runGenerator(generator?.type || type || 'starfield', generator?.data || data || {}, start, end);
        if (modifiers) this._applyModifiers(start, end, modifiers);
        if (animation) this._registerLocalAnimation(animation, start, end);
        if (el.material !== undefined) this.setParticleRangeMaterial(start, end, el.material);
        const nodeName = el.name || data.name || generator?.data?.name;
        if (nodeName) {
            this.nameRange(nodeName, start, end, {
                kind: generator?.type || type || 'starfield',
                material: el.material,
                tags: data.tags || el.tags || [],
                meta: {
                    animation: animation?.type || null
                },
                source: 'loadElement'
            });
        }
    }

    _runGenerator(type, data, start, end) {
        const color = data.color ? new THREE.Color(data.color) : null;
        switch(type) {
            case 'sphere':
                const rad = data.radius || 30; const off = data.offset || {x:0,y:0,z:0};
                for (let i = start; i < end; i++) {
                    const i3 = i * 3; this.roles[i] = 2;
                    const u = Math.random(), v = Math.random(), theta = 2*Math.PI*u, phi = Math.acos(2*v-1), r = data.hollow ? rad : rad*Math.pow(Math.random(), 1/3);
                    this.basePositions[i3] = r*Math.sin(phi)*Math.cos(theta)+off.x;
                    this.basePositions[i3+1] = r*Math.sin(phi)*Math.sin(theta)+off.y;
                    this.basePositions[i3+2] = r*Math.cos(phi)+off.z;
                    this.targetPositions[i3] = this.basePositions[i3];
                    this.targetPositions[i3+1] = this.basePositions[i3+1];
                    this.targetPositions[i3+2] = this.basePositions[i3+2];
                    if (color) { this.targetColors[i3] = color.r; this.targetColors[i3+1] = color.g; this.targetColors[i3+2] = color.b; }
                }
                break;
            case 'ring':
                const rr = data.radius||50, ri = data.innerRadius||rr*0.8, rt = (data.tilt||0)*(Math.PI/180), ro = data.offset||{x:0,y:0,z:0};
                for (let i=start; i<end; i++) {
                    const i3=i*3; this.roles[i]=2;
                    const r=ri+Math.random()*(rr-ri), theta=Math.random()*Math.PI*2, x=r*Math.cos(theta), z=r*Math.sin(theta);
                    this.basePositions[i3]=x+ro.x;
                    this.basePositions[i3+1]=z*Math.sin(rt)+ro.y;
                    this.basePositions[i3+2]=z*Math.cos(rt)+ro.z;
                    this.targetPositions[i3] = this.basePositions[i3];
                    this.targetPositions[i3+1] = this.basePositions[i3+1];
                    this.targetPositions[i3+2] = this.basePositions[i3+2];
                    if(color){this.targetColors[i3]=color.r;this.targetColors[i3+1]=color.g;this.targetColors[i3+2]=color.b;}
                }
                break;
            case 'spiral':
                const sa=data.arms||2, sr=data.radius||100, st=data.tightness||2.5, so=data.offset||{x:0,y:0,z:0};
                for(let i=start;i<end;i++){
                    const i3=i*3;this.roles[i]=2;
                    const arm=i%sa, armO=(arm*Math.PI*2)/sa, dist=Math.pow(Math.random(),0.5)*sr, ang=st*Math.log(dist+1)+armO;
                    this.basePositions[i3]=Math.cos(ang)*dist+so.x;
                    this.basePositions[i3+1]=Math.sin(ang)*dist+so.y;
                    this.basePositions[i3+2]=(Math.random()-0.5)*(dist*0.1)+so.z;
                    this.targetPositions[i3] = this.basePositions[i3];
                    this.targetPositions[i3+1] = this.basePositions[i3+1];
                    this.targetPositions[i3+2] = this.basePositions[i3+2];
                    if(color){this.targetColors[i3]=color.r;this.targetColors[i3+1]=color.g;this.targetColors[i3+2]=color.b;}
                }
                break;
            case 'box':
                const bs=data.size||{x:50,y:50,z:50}, bo=data.offset||{x:0,y:0,z:0};
                for(let i=start;i<end;i++){
                    const i3=i*3;this.roles[i]=2;
                    this.basePositions[i3]=(Math.random()-0.5)*bs.x+bo.x;
                    this.basePositions[i3+1]=(Math.random()-0.5)*bs.y+bo.y;
                    this.basePositions[i3+2]=(Math.random()-0.5)*bs.z+bo.z;
                    this.targetPositions[i3] = this.basePositions[i3];
                    this.targetPositions[i3+1] = this.basePositions[i3+1];
                    this.targetPositions[i3+2] = this.basePositions[i3+2];
                    if(color){this.targetColors[i3]=color.r;this.targetColors[i3+1]=color.g;this.targetColors[i3+2]=color.b;}}
                break;
            case 'matrix': this.matrixToPoints(data, start, end); break;
            case 'path': this.pathToPoints(data, start, end); break;
            case 'text': this.textToPoints(data, start, end); break;
            case 'orb': this.composeOrb(data, start, end); break;
            default: this.composeStarfield(start, end); break;
        }
    }

    _applyModifiers(start, end, modifiers) {
        modifiers.forEach(mod => {
            const { type, amount = 1.0, scale = 1.0 } = mod;
            for (let i = start; i < end; i++) {
                const i3 = i * 3;
                if (type === 'jitter') { this.targetPositions[i3] += (Math.random()-0.5)*amount; this.targetPositions[i3+1] += (Math.random()-0.5)*amount; this.targetPositions[i3+2] += (Math.random()-0.5)*amount; }
                else if (type === 'noise') { const x=this.targetPositions[i3]*scale, y=this.targetPositions[i3+1]*scale, z=this.targetPositions[i3+2]*scale, n=Math.sin(x*0.1)*Math.cos(y*0.1)*Math.sin(z*0.1); this.targetPositions[i3]+=n*amount; this.targetPositions[i3+1]+=n*amount; this.targetPositions[i3+2]+=n*amount; }
                else if (type === 'twist') { const angle=this.targetPositions[i3+2]*amount, cos=Math.cos(angle), sin=Math.sin(angle), tx=this.targetPositions[i3], ty=this.targetPositions[i3+1]; this.targetPositions[i3]=tx*cos-ty*sin; this.targetPositions[i3+1]=tx*sin+ty*cos; }
            }
        });
    }

    _registerLocalAnimation(anim, start, end) {
        const { type, params: p = {} } = anim; const speed = p.speed || 1.0;
        if (type === 'orbit') {
            this.visualState.updaters.push((time) => {
                const angle = time * speed;
                const cos = Math.cos(angle), sin = Math.sin(angle);
                for (let i = start; i < end; i++) {
                    const i3 = i * 3;
                    const bx = this.basePositions[i3], bz = this.basePositions[i3+2];
                    this.targetPositions[i3] = bx * cos - bz * sin;
                    this.targetPositions[i3+2] = bx * sin + bz * cos;
                }
            });
        }
        else if (type === 'pulse') {
            const amp = p.amplitude || 0.1;
            this.visualState.updaters.push((time) => {
                const b = 1.0 + Math.sin(time * speed) * amp;
                for (let i = start; i < end; i++) {
                    const i3 = i * 3;
                    this.targetPositions[i3] = this.basePositions[i3] * b;
                    this.targetPositions[i3+1] = this.basePositions[i3+1] * b;
                    this.targetPositions[i3+2] = this.basePositions[i3+2] * b;
                }
            });
        }
    }

    _applyAnimation(anim, state) {
        const { type, params: p = {} } = anim; const speed = p.speed || 1.0; const amp = p.amplitude || 0.2;
        const prev = state.onUpdate;
        const initialSize = this.matUniforms.u_size.value;
        state.onUpdate = (time) => {
            if (prev) prev(time);
            if (type === 'pulse') {
                const b = 1.0 + Math.sin(time * speed) * amp;
                this.setParticleSize(initialSize * b);
            }
            else if (type === 'rotate') { const nav = this.visualState.navigation; if (!nav.isDragging && !nav.isPanning) nav.targetRotation.y += speed * 0.01; }
            else if (type === 'orbit') { const r = p.radius || 50, nav = this.visualState.navigation; if (!nav.isDragging && !nav.isPanning) { nav.pan.targetX = Math.cos(time * speed) * r; nav.pan.targetY = Math.sin(time * speed) * r; } }
        };
    }

    _applySubConfig(config) {
        if (!config) return;
        if (config.camera) { const c = config.camera; if (c.zoom !== undefined) this.visualState.navigation.targetZoom = c.zoom; if (c.rotation) { if (c.rotation.x !== undefined) this.visualState.navigation.targetRotation.x = c.rotation.x; if (c.rotation.y !== undefined) this.visualState.navigation.targetRotation.y = c.rotation.y; } if (c.pan) { if (c.pan.x !== undefined) this.visualState.navigation.pan.targetX = c.pan.x; if (c.pan.y !== undefined) this.visualState.navigation.pan.targetY = c.pan.y; } }
        if (config.env) { const e = config.env; if (e.rotationSpeed !== undefined) this.visualState.env.rotationSpeed = e.rotationSpeed; if (e.rotation !== undefined) this.visualState.env.rotation = e.rotation; }
    }

    composeStarfield(rangeStart = -1, rangeEnd = -1) {
        const start = rangeStart === -1 ? 0 : rangeStart; const end = rangeEnd === -1 ? this.config.particleCount : rangeEnd;
        for (let i = start; i < end; i++) { this.roles[i] = 0; const i3 = i * 3; const radius = 600 + Math.random() * 1400; const theta = Math.random() * Math.PI * 2, phi = Math.acos(2 * Math.random() - 1); this.basePositions[i3] = radius * Math.sin(phi) * Math.cos(theta); this.basePositions[i3 + 1] = radius * Math.sin(phi) * Math.sin(theta); this.basePositions[i3 + 2] = radius * Math.cos(phi); this.targetPositions[i3] = this.basePositions[i3]; this.targetPositions[i3+1] = this.basePositions[i3+1]; this.targetPositions[i3+2] = this.basePositions[i3+2]; }
    }

    composeOrb(data = {}, rangeStart = -1, rangeEnd = -1) {
        const start = rangeStart === -1 ? 0 : rangeStart; const end = rangeEnd === -1 ? Math.floor(this.config.particleCount * this.visualState.budgets.core) : rangeEnd;
        const radius = data.radius || 35, offset = data.offset || { x: 0, y: 0, z: 0 }, col = data.color ? new THREE.Color(data.color) : null;
        for (let i = start; i < end; i++) { if (i >= this.config.particleCount) break; this.roles[i] = 1; const i3 = i * 3, u = Math.random(), v = Math.random(), theta = 2 * Math.PI * u, phi = Math.acos(2 * v - 1); this.basePositions[i3] = radius * Math.sin(phi) * Math.cos(theta) + offset.x; this.basePositions[i3 + 1] = radius * Math.sin(phi) * Math.sin(theta) + offset.y; this.basePositions[i3 + 2] = radius * Math.cos(phi) + offset.z; this.targetPositions[i3] = this.basePositions[i3]; this.targetPositions[i3+1] = this.basePositions[i3+1]; this.targetPositions[i3+2] = this.basePositions[i3+2]; if (col) { this.targetColors[i3] = col.r; this.targetColors[i3+1] = col.g; this.targetColors[i3+2] = col.b; } }
    }

    matrixToPoints({ matrix, palette = null, x = 0.5, y = 0.5, width = 0.4, height = 0.4 }, rangeStart = -1, rangeEnd = -1) {
        const rows = matrix.length, cols = matrix[0].length; this.scratchCanvas.width = 800; this.scratchCanvas.height = 800; this.sCtx.clearRect(0, 0, 800, 800); const cellW = (800 * width) / cols, cellH = (800 * height) / rows;
        for (let r = 0; r < rows; r++) { for (let c = 0; c < cols; c++) { const val = matrix[r][c]; if (val !== 0) { this.sCtx.fillStyle = (palette && palette[val]) ? palette[val] : (typeof val === 'string' ? val : '#fff'); this.sCtx.beginPath(); this.sCtx.roundRect((800 * x) - (800 * width) / 2 + c * cellW, (800 * y) - (800 * height) / 2 + r * cellH, cellW * 0.9, cellH * 0.9, cellW * 0.2); this.sCtx.fill(); } } }
        this.mapPixelsToParticles(this.sCtx, 800, 800, 0.2, rangeStart, rangeEnd);
    }

    pathToPoints({ path, x = 0.5, y = 0.5, scale = 0.3, strokeWidth = 5 }, rangeStart = -1, rangeEnd = -1) {
        this.scratchCanvas.width = 1000; this.scratchCanvas.height = 1000; this.sCtx.clearRect(0, 0, 1000, 1000); this.sCtx.translate(1000 * x, 1000 * y); this.sCtx.scale(1000 * scale, 1000 * scale); this.sCtx.strokeStyle = '#fff'; this.sCtx.lineWidth = strokeWidth / (1000 * scale); this.sCtx.beginPath();
        if (path.length > 0) { this.sCtx.moveTo(path[0].x, path[0].y); for (let i = 1; i < path.length; i++) this.sCtx.lineTo(path[i].x, path[i].y); }
        this.sCtx.stroke(); this.mapPixelsToParticles(this.sCtx, 1000, 1000, 0.2, rangeStart, rangeEnd);
    }

    handleResize() {
        const { width, height } = this._getViewportSize();
        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(width, height);
        if (this.metaRT) {
            this.metaRT.setSize(width, height);
        }
        if (this.metaUniforms?.u_res?.value) {
            this.metaUniforms.u_res.value.set(1 / width, 1 / height);
        }
    }

    handleMouseMove(x, y) {
        this.visualState.mouse.x = x; this.visualState.mouse.y = y; const v = new THREE.Vector3(x, y, 0.5); v.unproject(this.camera);
        const dir = v.sub(this.camera.position).normalize(); this.visualState.mouse = this.camera.position.clone().add(dir.multiplyScalar(-this.camera.position.z/dir.z));
    }

    handleRotation(dx, dy) { this.visualState.navigation.targetRotation.y += dx * 0.008; this.visualState.navigation.targetRotation.x += dy * 0.008; }

    handlePan(dx, dy) {
        const zoomFactor = Math.max(0.2, this.visualState.navigation.zoom / 200);
        this.visualState.navigation.pan.targetX -= dx * 0.05 * zoomFactor;
        this.visualState.navigation.pan.targetY += dy * 0.05 * zoomFactor;
    }

    handleZoom(delta) { this.visualState.navigation.targetZoom = Math.max(10, Math.min(1500, this.visualState.navigation.targetZoom + delta)); }

    resetNavigation() {
        this.visualState.navigation.targetRotation.set(0, 0, 0);
        this.visualState.navigation.pan.targetX = 0;
        this.visualState.navigation.pan.targetY = 0;
        this.visualState.navigation.targetZoom = 120;
    }

    async applyPreset(type) {
        if (!this.fetchImpl) {
            throw new Error('applyPreset requires fetch support.');
        }

        const manifestPath = `/presets/${type}/manifest.json`;
        try {
            const response = await this.fetchImpl(manifestPath);
            if (!response.ok) {
                throw new Error(`Manifest not found (${response.status})`);
            }

            const manifest = await response.json();
            const format = (manifest.format || 'script').toLowerCase();
            const entrypoint = manifest.entrypoint;

            if (format === 'script') {
                const sourcePath = this._normalizePublicSourcePath(`/presets/${type}/${entrypoint || 'scene-script.js'}`);
                await this.loadSceneScript(sourcePath);
                return manifest;
            }

            if (format === 'declarative') {
                const sourcePath = this._normalizePublicSourcePath(`/presets/${type}/${entrypoint || 'scene.json'}`);
                const sceneResp = await this.fetchImpl(sourcePath);
                if (!sceneResp.ok) {
                    throw new Error(`Failed to load declarative scene (${sceneResp.status})`);
                }
                const scene = await sceneResp.json();
                this.loadScene(scene);
                this._dispatchEngineEvent('fileSceneLoaded', {
                    sourcePath,
                    kind: 'scene'
                });
                return manifest;
            }

            if (format === 'builtin') {
                const builtinTarget = manifest.builtinTarget || manifest.id || type;
                this.setVisualTarget(builtinTarget);
                return manifest;
            }

            throw new Error(`Unsupported preset format: ${format}`);
        } catch (error) {
            console.error(`Preset load error: ${type}`, error);
        }

        const presets = this.getPresetRegistry();
        const preset = presets[type];
        if (preset) {
            if (preset.type === 'path') this.setVisualTarget('path', preset);
            else if (preset.type === 'matrix') this.setVisualTarget('matrix', { matrix: preset.data, ...preset.config });
            else this.setVisualTarget(type);
            return preset;
        }

        this.setVisualTarget(type);
    }

    textToPoints(text, rangeStart = -1, rangeEnd = -1) {
        this.scratchCanvas.width = 1200; this.scratchCanvas.height = 800; this.sCtx.clearRect(0, 0, 1200, 800); let fontSize = 120;
        const fitText = () => { this.sCtx.font = `bold ${fontSize}px Orbitron`; if (this.sCtx.measureText(text).width > 1100 && fontSize > 20) { fontSize -= 5; fitText(); } }
        fitText(); this.sCtx.fillStyle = 'white'; this.sCtx.textAlign = 'center'; this.sCtx.textBaseline = 'middle'; this.sCtx.fillText(text, 600, 400);
        this.mapPixelsToParticles(this.sCtx, 1200, 800, 0.15, rangeStart, rangeEnd);
    }

    sketchToPoints(externalCtx, width, height) { this.mapPixelsToParticles(externalCtx, width, height, 0.2); }

    mapPixelsToParticles(ctx, width, height, scale, rangeStart = -1, rangeEnd = -1) {
        const imageData = ctx.getImageData(0, 0, width, height).data; const points = []; const step = 2; 
        for (let y = 0; y < height; y += step) { for (let x = 0; x < width; x += step) { const index = (y * width + x) * 4; if (imageData[index + 3] > 100) { points.push({ x: (x - width / 2) * scale, y: (height / 2 - y) * scale, color: { r: imageData[index]/255, g: imageData[index+1]/255, b: imageData[index+2]/255 } }); } } }
        if (points.length === 0) return; const start = rangeStart === -1 ? 0 : rangeStart, end = rangeEnd === -1 ? Math.floor(this.config.particleCount * 0.85) : rangeEnd;
        const count = end - start, ppp = count / points.length, jitter = 0.5 * Math.min(2.5, Math.log10(ppp + 1));
        for (let i = start; i < end; i++) { const i3 = i * 3; if (i >= this.config.particleCount) break; this.roles[i] = 2; const p = points[i % points.length]; this.basePositions[i3] = p.x + (Math.random()-0.5)*jitter; this.basePositions[i3+1] = p.y + (Math.random()-0.5)*jitter; this.basePositions[i3+2] = (Math.random()-0.5)*2 + (Math.random()-0.5)*jitter; this.targetPositions[i3] = this.basePositions[i3]; this.targetPositions[i3+1] = this.basePositions[i3+1]; this.targetPositions[i3+2] = this.basePositions[i3+2]; if (p.color) { this.targetColors[i3] = p.color.r; this.targetColors[i3+1] = p.color.g; this.targetColors[i3+2] = p.color.b; } }
    }

    setDensity(val, rerender = true) {
        if (this.isDestroyed) return;
        this.config.activeCount = val;
        this.geometry.setDrawRange(0, val);
        this._dispatchEngineEvent('densityChanged', { value: val });
        if (rerender) this.setVisualTarget(this.visualState.currentShapeType, this.visualState.lastPayload);
    }

    setFOV(val) { this.camera.fov = val; this.camera.updateProjectionMatrix(); }

    _updateFlyNavigation(delta) {
        const nav = this.visualState.navigation;
        const keys = nav.keys;
        const moveSpeed = (keys['ShiftLeft'] || keys['ShiftRight']) ? 200 : (keys['ControlLeft'] || keys['ControlRight']) ? 20 : 80;
        
        const direction = new THREE.Vector3();
        if (keys['KeyW']) direction.z -= 1;
        if (keys['KeyS']) direction.z += 1;
        if (keys['KeyA']) direction.x -= 1;
        if (keys['KeyD']) direction.x += 1;
        if (keys['KeyQ']) direction.y -= 1;
        if (keys['KeyE']) direction.y += 1;
        
        if (direction.length() > 0) {
            direction.normalize();
            // Rotate direction by camera orientation
            const rotation = new THREE.Quaternion().setFromEuler(nav.rotation);
            direction.applyQuaternion(rotation);
            
            nav.velocity.copy(direction).multiplyScalar(moveSpeed * delta);
            nav.pan.targetX += nav.velocity.x;
            nav.pan.targetY += nav.velocity.y;
            nav.targetZoom += nav.velocity.z;
        }
    }

    animate() {
        if (this.isDestroyed) return;
        this.animationFrameId = this.requestFrame(() => this.animate());
        const { activeCount: pCount } = this.config;
        const delta = this.visualState.clock.getDelta();
        const time = this.visualState.clock.getElapsedTime();
        
        if (this.visualState.navigation.mode === 'fly') {
            this._updateFlyNavigation(delta);
        }

        // Run Modular Simulation
        if (this.currentSimulator) {
            this.currentSimulator.update(time, delta);
        }
        
        // Update Profiler
        this.profiler.update(delta);

        const nav = this.visualState.navigation; nav.zoom += (nav.targetZoom - nav.zoom) * 0.1; this.camera.position.z = nav.zoom;
        nav.rotation.x += (nav.targetRotation.x - nav.rotation.x) * 0.05; nav.rotation.y += (nav.targetRotation.y - nav.rotation.y) * 0.05;
        this.camera.position.x = nav.pan.x += (nav.pan.targetX - nav.pan.x) * 0.1; this.camera.position.y = nav.pan.y += (nav.pan.targetY - nav.pan.y) * 0.1;
        this.points.rotation.x = this.pointsPhysical.rotation.x = (this.points.rotation.x + (nav.rotation.x - this.points.rotation.x) * 0.1); this.points.rotation.y = this.pointsPhysical.rotation.y = (this.points.rotation.y + (nav.rotation.y - this.points.rotation.y) * 0.1);
        this._tickBackground(time); if (this.visualState.onUpdate) this.visualState.onUpdate(time, this.visualState.clock.getDelta());
        this._updateFxFragments(delta);
        if (this.matUniforms) this.matUniforms.u_time.value = time; this.geometry.attributes.position.needsUpdate = true; this.geometry.attributes.color.needsUpdate = true; this.geometry.attributes.materialType.needsUpdate = true; this.geometry.attributes.role.needsUpdate = true;
        this._updateLineConnections(); if (this.metaballsEnabled) { this.pointsPhysical.visible = false; this.renderer.render(this.scene, this.camera); this.pointsPhysical.visible = true; this._renderMetaballs(); } else { this.renderer.render(this.scene, this.camera); }
        const settleSample = this._measureSceneSettle();
        const nextStableFrames = Number.isFinite(settleSample.error) && settleSample.error <= 0.18
            ? (this.visualState.settle.stableFrames || 0) + 1
            : 0;
        this.visualState.settle = {
            error: settleSample.error,
            sampledParticles: settleSample.sampledParticles,
            stableFrames: nextStableFrames,
            sceneRevision: this.sceneLoadRevision
        };
        this._processSettleRequests(settleSample);
    }

    destroy() {
        if (this.isDestroyed) return;
        this.isDestroyed = true;

        if (this.animationFrameId !== null) {
            this.cancelFrame(this.animationFrameId);
            this.animationFrameId = null;
        }

        this.resizeObserver?.disconnect?.();
        this.resizeObserver = null;

        this.pendingSettleRequests.forEach((request) => request.resolve({
            settled: false,
            reason: 'destroyed',
            revision: request.revision,
            currentRevision: this.sceneLoadRevision
        }));
        this.pendingSettleRequests = [];

        if (this._boundOnKeyDown) {
            this.globalObject.removeEventListener('keydown', this._boundOnKeyDown);
            this._boundOnKeyDown = null;
        }
        if (this._boundOnKeyUp) {
            this.globalObject.removeEventListener('keyup', this._boundOnKeyUp);
            this._boundOnKeyUp = null;
        }

        this.controlsManager?.destroy?.();
        this.controlsManager = null;

        this.currentSimulator?.deactivate?.();
        this.geometry?.dispose?.();
        this.material?.dispose?.();
        this.materialPhysical?.dispose?.();
        this.metaRT?.dispose?.();
        this.metaQuad?.geometry?.dispose?.();
        this.metaQuad?.material?.dispose?.();
        this.lines?.geometry?.dispose?.();
        this.lines?.material?.dispose?.();
        this.skybox?.geometry?.dispose?.();
        this.skybox?.material?.dispose?.();
        this.renderer?.dispose?.();

        const canvas = this.renderer?.domElement;
        if (canvas?.parentNode === this.container) {
            this.container.removeChild(canvas);
        }
    }
}

WegenaEngine.VERSION = WEGENA_ENGINE_VERSION;
WegenaEngine.SCENE_SCRIPT_API_VERSION = WEGENA_SCENE_SCRIPT_API_VERSION;
