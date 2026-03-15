function scene(engine) {
  engine.visualState.updaters = [];
  engine.visualState.onUpdate = null;
  engine.visualState.env.rotationSpeed = 0;
  engine.visualState.env.rotation = 0;
  engine.clearSceneNodes();
  engine.clearFxFragments();

  engine.setBackground({
    type: 'linear',
    angle: 180,
    stops: [
      { color: '#0b1424', pos: 0 },
      { color: '#182f4a', pos: 60 },
      { color: '#304b28', pos: 100 }
    ]
  });

  engine.setFOV(70);
  engine.visualState.navigation.targetZoom = 165;
  engine.visualState.navigation.targetRotation.x = 0.22;
  engine.visualState.navigation.targetRotation.y = -0.18;
  engine.setDensity(18000, false);
  engine.setParticleSize(1.1);

  engine.composeStarfield(0, 5000);
  engine.nameRange('background_starfield', 0, 5000, {
    kind: 'starfield',
    material: 4,
    tags: ['background', 'stars']
  });
  engine.setParticleRangeMaterial(0, 5000, 4);

  engine.composeOrb({
    name: 'planet_core',
    radius: 20,
    color: '#55b0ff',
    offset: { x: 0, y: -4, z: 0 }
  }, 5000, 10000);
  engine.setParticleRangeMaterial(5000, 10000, 1);

  engine.spawnWaterFlow({
    name: 'river_main',
    start: 10000,
    count: 4000,
    center: { x: -18, y: -24, z: -12 },
    direction: { x: 1, y: 0, z: 0.25 },
    color: '#39bfff',
    secondaryColor: '#b4f1ff',
    floorY: -26
  });

  engine.spawnFireJet({
    name: 'beacon_fire',
    start: 14000,
    count: 2500,
    center: { x: 18, y: -18, z: 6 },
    color: '#ffb347',
    secondaryColor: '#ff4a1f'
  });

  engine.spawnSmokeColumn({
    name: 'beacon_smoke',
    start: 16500,
    count: 1500,
    center: { x: 18, y: -13, z: 6 },
    color: '#8f8884'
  });
}

scene.meta = {
  scriptVersion: '1.0.0',
  engineVersion: '4.2.0',
  sceneScriptApiVersion: '1.0.0',
  label: 'Named Objects Example'
};

module.exports = scene;
