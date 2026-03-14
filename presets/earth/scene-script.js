function scene(engine) {
  if (!window.AtlasPresets || typeof window.AtlasPresets.generateEarth !== 'function') {
    throw new Error('Earth preset runtime is unavailable');
  }
  window.AtlasPresets.generateEarth(engine);
}

scene.meta = {
  scriptVersion: '1.0.0',
  engineVersion: '4.2.0',
  sceneScriptApiVersion: '1.0.0',
  label: 'Earth preset'
};

module.exports = scene;
