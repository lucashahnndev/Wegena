module.exports = function(engine) {
  if (!window.AtlasPresets || typeof window.AtlasPresets.generateEarth !== 'function') {
    throw new Error('Earth preset runtime is unavailable');
  }
  window.AtlasPresets.generateEarth(engine);
};
