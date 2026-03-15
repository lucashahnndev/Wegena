function scene(engine) {
  engine.visualState.updaters = [];
  engine.visualState.onUpdate = null;
  engine.visualState.env.rotationSpeed = 0;
  engine.visualState.env.rotation = 0;
  engine.clearFxFragments();

  engine.setBackground({
    type: 'linear',
    angle: 180,
    stops: [
      { color: '#09111a', pos: 0 },
      { color: '#04070b', pos: 70 },
      { color: '#020205', pos: 100 }
    ]
  });

  engine.setFOV(70);
  engine.visualState.navigation.targetZoom = 170;
  engine.visualState.navigation.targetRotation.x = 0.18;
  engine.visualState.navigation.targetRotation.y = -0.18;
  engine.setDensity(28000, false);
  engine.setParticleSize(1.3);
  engine.setParticleMaterial(0);
  engine.composeStarfield();

  engine.spawnFireJet({
    start: 2000,
    count: 7000,
    center: { x: -18, y: -18, z: 0 },
    color: '#ffb347',
    secondaryColor: '#ff4d1f',
    life: 1.7,
    fragments: 14
  });

  engine.spawnSmokeColumn({
    start: 9500,
    count: 5000,
    center: { x: -18, y: -12, z: 0 },
    color: '#8e8782',
    life: 2.5,
    fragments: 9
  });

  engine.spawnWaterFlow({
    start: 15000,
    count: 8000,
    center: { x: 12, y: -20, z: -20 },
    direction: { x: 0.9, y: -0.04, z: 0.35 },
    color: '#35b6ff',
    secondaryColor: '#a6ecff',
    life: 2.8,
    fragments: 18,
    floorY: -24
  });
}

scene.meta = {
  scriptVersion: '1.0.0',
  engineVersion: '4.2.0',
  sceneScriptApiVersion: '1.0.0',
  label: 'FX Fire and Water Example'
};

module.exports = scene;
