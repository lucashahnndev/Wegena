const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { validate } = require('./validator');

function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function ensureObject(value, label) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(`${label} must be an object`);
    }
}

function ensureArray(value, label) {
    if (!Array.isArray(value)) {
        throw new Error(`${label} must be an array`);
    }
}

function normalizeElement(type, config = {}) {
    ensureObject(config, `${type} config`);
    const {
        budget,
        material,
        modifiers,
        animation,
        data,
        ...rest
    } = config;

    const element = {
        type,
        data: data !== undefined ? clone(data) : clone(rest)
    };

    if (budget !== undefined) element.budget = budget;
    if (material !== undefined) element.material = material;
    if (modifiers !== undefined) element.modifiers = clone(modifiers);
    if (animation !== undefined) element.animation = clone(animation);
    return element;
}

function createBuilder() {
    const state = {
        version: '1.0',
        config: {
            particles: {},
            env: {},
            camera: {},
            optics: {}
        },
        content: {
            type: 'composition',
            elements: []
        },
        animation: null
    };

    const pushElement = (element) => {
        ensureObject(element, 'element');
        state.content.elements.push(clone(element));
    };

    const builder = {
        background(descriptor) {
            ensureObject(descriptor, 'background');
            state.config.env.background = clone(descriptor);
            return builder;
        },
        environment(config) {
            ensureObject(config, 'environment');
            state.config.env = { ...state.config.env, ...clone(config) };
            return builder;
        },
        camera(config) {
            ensureObject(config, 'camera');
            state.config.camera = { ...state.config.camera, ...clone(config) };
            return builder;
        },
        optics(config) {
            ensureObject(config, 'optics');
            state.config.optics = { ...state.config.optics, ...clone(config) };
            return builder;
        },
        particles(config) {
            ensureObject(config, 'particles');
            state.config.particles = { ...state.config.particles, ...clone(config) };
            return builder;
        },
        animation(animation) {
            ensureObject(animation, 'animation');
            state.animation = clone(animation);
            return builder;
        },
        element(element) {
            pushElement(element);
            return builder;
        },
        compose(elements) {
            ensureArray(elements, 'compose elements');
            elements.forEach(pushElement);
            return builder;
        },
        sphere(config) {
            pushElement(normalizeElement('sphere', config));
            return builder;
        },
        ring(config) {
            pushElement(normalizeElement('ring', config));
            return builder;
        },
        spiral(config) {
            pushElement(normalizeElement('spiral', config));
            return builder;
        },
        box(config) {
            pushElement(normalizeElement('box', config));
            return builder;
        },
        matrix(config) {
            pushElement(normalizeElement('matrix', config));
            return builder;
        },
        path(config) {
            pushElement(normalizeElement('path', config));
            return builder;
        },
        text(config) {
            if (typeof config === 'string') {
                pushElement({ type: 'text', data: config });
            } else {
                ensureObject(config, 'text config');
                const { value, budget, material, modifiers, animation } = config;
                if (typeof value !== 'string') throw new Error('text.value must be a string');
                const element = { type: 'text', data: value };
                if (budget !== undefined) element.budget = budget;
                if (material !== undefined) element.material = material;
                if (modifiers !== undefined) element.modifiers = clone(modifiers);
                if (animation !== undefined) element.animation = clone(animation);
                pushElement(element);
            }
            return builder;
        },
        orb(config) {
            pushElement(normalizeElement('orb', config));
            return builder;
        },
        starfield(config = {}) {
            const element = normalizeElement('starfield', config);
            if (element.material === undefined) element.material = 4;
            pushElement(element);
            return builder;
        },
        atmosphere(config = {}) {
            ensureObject(config, 'atmosphere config');
            const element = normalizeElement('sphere', {
                hollow: true,
                material: 0,
                ...config
            });
            pushElement(element);
            return builder;
        },
        orbitRing(config = {}) {
            ensureObject(config, 'orbitRing config');
            const element = normalizeElement('ring', {
                innerRadius: config.innerRadius !== undefined ? config.innerRadius : Math.max(1, (config.radius || 10) - 3),
                material: 0,
                ...config
            });
            pushElement(element);
            return builder;
        },
        build() {
            const scene = {
                version: state.version,
                config: clone(state.config),
                content: state.content.elements.length === 1
                    ? clone(state.content.elements[0])
                    : clone(state.content)
            };
            if (state.animation) scene.animation = clone(state.animation);
            return scene;
        }
    };

    return builder;
}

function compileSceneScript(scriptSource) {
    if (typeof scriptSource !== 'string' || !scriptSource.trim()) {
        throw new Error('Scene script source is empty');
    }

    const builder = createBuilder();
    const sandbox = {
        module: { exports: {} },
        exports: {},
        Math,
        console: {
            log() {},
            warn() {},
            error() {}
        }
    };
    vm.createContext(sandbox);
    const wrapped = new vm.Script(scriptSource, { timeout: 1000, filename: 'scene-script.generated.js' });
    wrapped.runInContext(sandbox, { timeout: 1000 });

    const exported = sandbox.module.exports ?? sandbox.exports;
    const handler = typeof exported === 'function'
        ? exported
        : (exported && typeof exported === 'object' && typeof exported.run === 'function' ? exported.run : null);
    if (!handler) {
        throw new Error('Scene script must export a function or an object with run(scene).');
    }

    handler(builder);
    const scene = builder.build();
    validate(scene);
    return scene;
}

module.exports = { compileSceneScript };

if (require.main === module) {
    const inputFile = process.argv[2];
    if (!inputFile) {
        console.log('Usage: node script_compiler.js <file.scene-script.js>');
        process.exit(1);
    }

    try {
        const source = fs.readFileSync(inputFile, 'utf8');
        const scene = compileSceneScript(source);
        const outPath = inputFile.replace(/\.js$/, '.scene.json');
        fs.writeFileSync(outPath, JSON.stringify(scene, null, 2));
        console.log(`Successfully compiled and validated: ${path.resolve(outPath)}`);
    } catch (error) {
        console.error(`Compile Error: ${error.message}`);
        process.exit(1);
    }
}
