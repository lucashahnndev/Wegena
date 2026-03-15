function scene(engine) {
  engine.visualState.updaters = [];
  engine.visualState.onUpdate = null;
  engine.visualState.env.rotationSpeed = 0;
  engine.visualState.env.rotation = 0;
  engine.clearFxFragments();

  engine.setBackground({
    type: 'radial',
    stops: [
      { color: '#16090c', pos: 0 },
      { color: '#050608', pos: 68 },
      { color: '#020205', pos: 100 }
    ]
  });

  engine.setFOV(68);
  engine.visualState.navigation.targetZoom = 180;
  engine.visualState.navigation.targetRotation.x = 0.15;
  engine.visualState.navigation.targetRotation.y = -0.22;
  engine.setDensity(24000, false);
  engine.setParticleSize(1.4);
  engine.setParticleMaterial(0);
  engine.composeStarfield();

  engine.spawnBurst({
    start: 0,
    count: 6000,
    center: { x: 0, y: -5, z: 0 },
    color: '#ff9a3c',
    material: 0,
    speed: 42,
    life: 1.1,
    spread: 12,
    fragments: 18,
    upwardBias: 8,
    floorY: -48
  });

  engine.spawnDebris({
    start: 7000,
    count: 5000,
    center: { x: 0, y: -6, z: 0 },
    color: '#7d6853',
    material: 3,
    speed: 24,
    life: 1.7,
    spread: 10,
    fragments: 16,
    floorY: -48
  });

  engine.spawnSmokeColumn({
    start: 13000,
    count: 5000,
    center: { x: 0, y: -4, z: 0 },
    color: '#9a8f88',
    material: 0,
    life: 2.6,
    fragments: 10
  });
}

scene.meta = {
  scriptVersion: '1.0.0',
  engineVersion: '4.2.0',
  sceneScriptApiVersion: '1.0.0',
  label: 'FX Burst Example'
};

module.exports = scene;
