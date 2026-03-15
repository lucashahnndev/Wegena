module.exports = function(engine) {
  engine.visualState.updaters = [];
  engine.visualState.onUpdate = null;
  engine.setBackground({
    type: 'linear',
    angle: 180,
    stops: [
      { color: '#1c0f07', pos: 0 },
      { color: '#5d3416', pos: 60 },
      { color: '#d2a064', pos: 100 }
    ]
  });

  engine.setFOV(72);
  engine.visualState.navigation.targetZoom = 160;
  engine.setDensity(60000, false);
  engine.setParticleSize(1.2);
  engine.clearFxFragments();
  engine.clearSceneNodes();

  engine.spawnEngineExhaust({
    name: 'fx_engine_exhaust',
    center: { x: 0, y: 14, z: 0 },
    direction: { x: 0, y: -1, z: 0 },
    count: 2600,
    fragments: 16,
    speed: 28,
    plumeLength: 8,
    coneSpread: 0.5,
    coreColor: '#fff5d8',
    color: '#ffd36a',
    secondaryColor: '#ff9432',
    tailColor: '#ff4b1f'
  });

  engine.spawnSmokeColumn({
    name: 'fx_engine_smoke',
    center: { x: 0, y: -8, z: 0 },
    count: 1800,
    fragments: 10,
    color: '#8a8a8a'
  });
};

module.exports.meta = {
  scriptVersion: '1.0.0',
  engineVersion: '4.2.0',
  sceneScriptApiVersion: '1.0.0',
  label: 'FX Engine Exhaust'
};
