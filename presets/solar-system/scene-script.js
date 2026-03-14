function scene(engine) {
  if (!window.AtlasPresets || typeof window.AtlasPresets.generateSolarSystem !== 'function') {
    throw new Error('Solar system preset runtime is unavailable');
  }
  window.AtlasPresets.generateSolarSystem(engine);
}

scene.meta = {
  scriptVersion: '1.0.0',
  engineVersion: '4.2.0',
  sceneScriptApiVersion: '1.0.0',
  label: 'Solar system preset'
};

module.exports = scene;
