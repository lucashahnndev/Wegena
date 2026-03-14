function scene(engine) {
  engine.visualState.updaters = [];
  engine.visualState.onUpdate = null;
  engine.visualState.env.rotationSpeed = 0;
  engine.visualState.env.rotation = 0;

  engine.setBackground({
    type: 'radial',
    stops: [
      { color: '#10213b', pos: 0 },
      { color: '#05070d', pos: 100 }
    ]
  });

  engine.setFOV(58);
  engine.visualState.navigation.targetZoom = 120;
  engine.visualState.navigation.targetRotation.y = -0.25;
  engine.setDensity(85000, false);
  engine.setParticleSize(1.15);
  engine.setParticleMaterial(2);

  const pCount = engine.config.activeCount;
  let idx = 0;
  const addCylinderBand = (count, radius, yMin, yMax, color, material) => {
    const col = new THREE.Color(color);
    const start = idx;
    for (let i = 0; i < count && idx < pCount; i++, idx++) {
      const i3 = idx * 3;
      engine.roles[idx] = 2;
      const theta = Math.random() * Math.PI * 2;
      const y = yMin + Math.random() * (yMax - yMin);
      engine.basePositions[i3] = Math.cos(theta) * radius;
      engine.basePositions[i3 + 1] = y;
      engine.basePositions[i3 + 2] = Math.sin(theta) * radius;
      engine.targetPositions[i3] = engine.basePositions[i3];
      engine.targetPositions[i3 + 1] = engine.basePositions[i3 + 1];
      engine.targetPositions[i3 + 2] = engine.basePositions[i3 + 2];
      engine.targetColors[i3] = col.r;
      engine.targetColors[i3 + 1] = col.g;
      engine.targetColors[i3 + 2] = col.b;
    }
    engine.setParticleRangeMaterial(start, idx, material);
  };

  engine.composeStarfield(0, Math.floor(pCount * 0.18));
  engine.setParticleRangeMaterial(0, Math.floor(pCount * 0.18), 4);

  idx = Math.floor(pCount * 0.18);
  addCylinderBand(22000, 14, -30, 24, '#9aa4b2', 2);
  addCylinderBand(9000, 10, 24, 42, '#c9d4df', 2);
  addCylinderBand(7000, 4, 42, 62, '#d6e1ea', 0);
  addCylinderBand(5000, 18, -34, -28, '#4d5968', 3);
}

scene.meta = {
  scriptVersion: '1.0.0',
  engineVersion: '4.2.0',
  sceneScriptApiVersion: '1.0.0',
  label: 'Tower example'
};

module.exports = scene;
