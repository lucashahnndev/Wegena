/**
 * Atlas Scene Validator & Compiler
 * Validates .scene.json against schema or compiles .scene.js into JSON.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const schema = {
    version: "1.0",
    types: ["composition", "sphere", "ring", "spiral", "box", "matrix", "path", "text", "orb", "starfield"],
    animations: ["orbit", "pulse", "rotate"],
    modifiers: ["jitter", "noise", "twist"]
};

const ENGINE_VERSION = '4.2.0';
const SCENE_SCRIPT_API_VERSION = '1.0.0';

function parseVersionParts(version) {
    if (typeof version !== 'string') return null;
    const match = version.trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/);
    if (!match) return null;
    return {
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

function resolveSceneScriptModule(moduleValue, exportsValue) {
    const exported = moduleValue?.exports ?? exportsValue;
    if (typeof exported === 'function') {
        return { handler: exported, meta: exported.meta || exported.metadata || null };
    }
    if (exported && typeof exported === 'object' && typeof exported.run === 'function') {
        return {
            handler: exported.run,
            meta: exported.meta || exported.metadata || exported.run.meta || null
        };
    }
    throw new Error('Scene script must export a function or an object with run(engine).');
}

function validateSceneScriptMeta(meta) {
    if (!meta || typeof meta !== 'object') return;
    const engineVersion = meta.engineVersion || meta.engine || null;
    const apiVersion = meta.sceneScriptApiVersion || meta.apiVersion || null;

    if (engineVersion && !isVersionCompatible(engineVersion, ENGINE_VERSION)) {
        throw new Error(`Scene script expects engine ${engineVersion}, but validator runtime is ${ENGINE_VERSION}`);
    }
    if (apiVersion && !isVersionCompatible(apiVersion, SCENE_SCRIPT_API_VERSION)) {
        throw new Error(`Scene script expects API ${apiVersion}, but validator runtime is ${SCENE_SCRIPT_API_VERSION}`);
    }
}

function validate(scene) {
    if (!scene.version) throw new Error("Missing version");
    if (!scene.config) throw new Error("Missing config");
    if (!scene.content) throw new Error("Missing content");

    const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
    const validatePoint = (point, label) => {
        if (!isObject(point) || typeof point.x !== 'number' || typeof point.y !== 'number') {
            throw new Error(`Invalid ${label} point`);
        }
    };
    const validateBackground = (bg) => {
        if (!isObject(bg)) throw new Error("Background must be an object");
        if (!["solid", "linear", "radial"].includes(bg.type)) {
            throw new Error(`Unknown background type: ${bg.type}`);
        }
        if (bg.type === 'solid' && typeof bg.color !== 'string') {
            throw new Error("Solid background requires a color");
        }
        if ((bg.type === 'linear' || bg.type === 'radial')) {
            if (!Array.isArray(bg.stops) || bg.stops.length === 0) {
                throw new Error(`${bg.type} background requires stops`);
            }
            bg.stops.forEach((stop, index) => {
                if (!isObject(stop) || typeof stop.color !== 'string' || typeof stop.pos !== 'number') {
                    throw new Error(`Invalid background stop at index ${index}`);
                }
            });
        }
    };

    if (!isObject(scene.config)) throw new Error("Config must be an object");
    if (scene.config.env?.background) validateBackground(scene.config.env.background);
    
    const validateElement = (el) => {
        if (!isObject(el)) throw new Error("Element must be an object");
        const type = el.type || el.generator?.type;
        if (type === 'composition') {
            const list = el.elements || el.generator?.elements || [];
            if (!Array.isArray(list) || list.length === 0) throw new Error("Composition requires elements");
            list.forEach(validateElement);
        } else if (type && !schema.types.includes(type)) {
            throw new Error(`Unknown element type: ${type}`);
        }

        if (el.budget !== undefined && (typeof el.budget !== 'number' || el.budget <= 0)) {
            throw new Error("Element budget must be a positive number");
        }
        if (el.material !== undefined && typeof el.material !== 'number') {
            throw new Error("Element material must be numeric");
        }

        const data = el.data || el.generator?.data;
        if (type === 'matrix') {
            if (!data?.matrix || !Array.isArray(data.matrix) || !data.matrix.length) {
                throw new Error("Matrix element requires a 2D matrix");
            }
            const width = data.matrix[0].length;
            data.matrix.forEach((row, index) => {
                if (!Array.isArray(row) || row.length !== width) {
                    throw new Error(`Matrix row ${index} is invalid`);
                }
            });
        }
        if (type === 'path') {
            if (!Array.isArray(data?.path) || data.path.length < 2) {
                throw new Error("Path element requires at least 2 points");
            }
            data.path.forEach((point, index) => validatePoint(point, `path[${index}]`));
        }
        if (type === 'text' && typeof data !== 'string') {
            throw new Error("Text element data must be a string");
        }
        if (type === 'box' && data?.size && !isObject(data.size)) {
            throw new Error("Box size must be an object");
        }
        
        if (el.animation) {
            if (!schema.animations.includes(el.animation.type)) {
                throw new Error(`Unknown animation type: ${el.animation.type}`);
            }
        }

        if (el.modifiers) {
            if (!Array.isArray(el.modifiers)) throw new Error("Modifiers must be an array");
            el.modifiers.forEach((modifier, index) => {
                if (!schema.modifiers.includes(modifier.type)) {
                    throw new Error(`Unknown modifier type at index ${index}: ${modifier.type}`);
                }
            });
        }
    };

    validateElement(scene.content);
    return true;
}

const getMockEngine = () => {
    const sceneNodes = {};
    const sceneNodeOrder = [];
    let nextRangeStart = 0;

    const registerSceneNode = (name, descriptor = {}) => {
        const node = { name, ...(descriptor || {}) };
        sceneNodes[name] = node;
        if (!sceneNodeOrder.includes(name)) sceneNodeOrder.push(name);
        return node;
    };

    const allocateRange = (requestedStart = null, requestedEnd = null, fallbackCount = 256) => {
        const start = Number.isFinite(requestedStart) ? requestedStart : nextRangeStart;
        const end = Number.isFinite(requestedEnd) ? requestedEnd : (start + fallbackCount);
        nextRangeStart = Math.max(nextRangeStart, end);
        return { start, end };
    };

    return {
        version: ENGINE_VERSION,
        sceneScriptApiVersion: SCENE_SCRIPT_API_VERSION,
        getRuntimeInfo: () => ({ engineVersion: ENGINE_VERSION, sceneScriptApiVersion: SCENE_SCRIPT_API_VERSION }),
        visualState: {
            updaters: [],
            onUpdate: null,
            env: { rotationSpeed: 0, rotation: 0 },
            navigation: { targetZoom: 120, targetRotation: { x: 0, y: 0 }, pan: { targetX: 0, targetY: 0 } }
        },
        config: { activeCount: 50000 },
        basePositions: new Float32Array(300),
        targetPositions: new Float32Array(300),
        targetColors: new Float32Array(300),
        roles: new Float32Array(100),
        setBackground: (d) => {},
        setFOV: (v) => { if (v < 5 || v > 175) throw new Error("Invalid FOV: " + v); },
        setDensity: (v) => {},
        setParticleSize: (v) => {},
        setParticleMaterial: (v) => {},
        setParticleRangeMaterial: (s, e, m) => {},
        composeStarfield: (rangeStart, rangeEnd) => allocateRange(rangeStart, rangeEnd, 600),
        composeOrb: (d, rangeStart, rangeEnd) => allocateRange(rangeStart, rangeEnd, 1200),
        matrixToPoints: (d) => [],
        pathToPoints: (d) => [],
        textToPoints: (t) => [],
        clearSceneNodes: () => {
            for (const key of Object.keys(sceneNodes)) delete sceneNodes[key];
            sceneNodeOrder.length = 0;
        },
        registerSceneNode,
        nameRange: (name, start, end, descriptor) => registerSceneNode(name, { start, end, ...(descriptor || {}) }),
        getSceneNode: (name) => sceneNodes[name] || null,
        listSceneNodes: () => sceneNodeOrder.map((name) => sceneNodes[name]).filter(Boolean),
        clearFxFragments: () => {},
        spawnBurst: (options) => [],
        spawnDebris: (options) => [],
        spawnFireJet: (options) => [],
        spawnEngineExhaust: (options) => [],
        spawnSmokeColumn: (options) => [],
        spawnWaterFlow: (options) => [],
        resetNavigation: () => {}
    };
};

function validateSceneScriptSource(source) {
    if (typeof source !== 'string' || !source.trim()) {
        throw new Error('Scene script source is empty');
    }

    const sandbox = {
        module: { exports: {} },
        exports: {},
        THREE: { Color: class { constructor(c) { this.r = 0; this.g = 0; this.b = 0; } } },
        AtlasPresets: {
            generateEarth: (orb) => { console.log("  Mocked Earth Preset Execution"); },
            generateSolarSystem: (orb) => { console.log("  Mocked Solar System Preset Execution"); },
            generateBlank: (orb) => { console.log("  Mocked Blank Preset Execution"); }
        },
        engine: getMockEngine(),
        console: { log() {}, warn() {}, error() {} }
    };
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    sandbox.global = sandbox;
    
    vm.createContext(sandbox);
    const compiled = new vm.Script(source, {
        filename: 'scene-script.validation.js',
        timeout: 1000
    });
    compiled.runInContext(sandbox, { timeout: 1000 });

    const { handler, meta } = resolveSceneScriptModule(sandbox.module, sandbox.exports);
    validateSceneScriptMeta(meta);
    sandbox.module.exports = handler;

    // Runtime Validation: Call with mock engine INSIDE the sandbox
    try {
        console.log("  Executing script with mock engine in sandbox...");
        vm.runInContext('module.exports(engine)', sandbox, { timeout: 1000 });
    } catch (e) {
        throw new Error(`Runtime error in scene script: ${e.message}`);
    }

    return true;
}

module.exports = { validate, validateSceneScriptSource, schema };

if (require.main === module) {
    const args = process.argv.slice(2);
    if (args.length === 0) {
        console.log("Usage: node validator.js <file.scene.json | file.scene.js>");
        process.exit(1);
    }

    const file = args[0];
    const ext = path.extname(file);

    try {
        let scene;
        if (ext === '.js') {
            const source = fs.readFileSync(file, 'utf8');
            validateSceneScriptSource(source);
            console.log(`Successfully validated script: ${file}`);
        } else {
            scene = JSON.parse(fs.readFileSync(file, 'utf8'));
            validate(scene);
            console.log(`Successfully validated: ${file}`);
        }
    } catch (e) {
        console.error(`Validation Error: ${e.message}`);
        process.exit(1);
    }
}
