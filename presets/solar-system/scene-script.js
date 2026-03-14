module.exports = function(engine) {
  if (!window.AtlasPresets || typeof window.AtlasPresets.generateSolarSystem !== 'function') {
    throw new Error('Solar system preset runtime is unavailable');
  }
  window.AtlasPresets.generateSolarSystem(engine);
};
