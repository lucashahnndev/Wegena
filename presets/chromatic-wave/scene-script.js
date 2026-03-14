function scene(engine) {
  engine.visualState.updaters = [];
  engine.visualState.onUpdate = null;
  engine.visualState.env.rotationSpeed = 0;
  engine.visualState.env.rotation = 0;

  engine.setBackground({
    type: 'linear',
    angle: 180,
    stops: [
      { color: '#050713', pos: 0 },
      { color: '#09162a', pos: 55 },
      { color: '#020205', pos: 100 }
    ]
  });

  engine.setFOV(62);
  engine.visualState.navigation.targetZoom = 170;
  engine.visualState.navigation.targetRotation.x = 0.22;
  engine.visualState.navigation.targetRotation.y = -0.28;
  engine.setDensity(120000, false);
  engine.setParticleSize(1.35);

  const pCount = engine.config.activeCount;
  const { basePositions, targetPositions, targetColors, roles } = engine;
  let idx = 0;

  const bands = [
    { color: '#ff5d73', phase: 0.0, offsetY: -24 },
    { color: '#ffb84a', phase: 0.9, offsetY: -10 },
    { color: '#6cf0c2', phase: 1.8, offsetY: 8 },
    { color: '#61a8ff', phase: 2.7, offsetY: 24 }
  ];

  for (const band of bands) {
    const count = Math.floor(pCount / bands.length);
    const c = new THREE.Color(band.color);
    for (let i = 0; i < count && idx < pCount; i++, idx++) {
      const i3 = idx * 3;
      const t = i / Math.max(1, count - 1);
      const x = -180 + t * 360;
      const z = (Math.random() - 0.5) * 36;
      const y = band.offsetY + Math.sin(t * Math.PI * 3 + band.phase) * 20 + (Math.random() - 0.5) * 6;
      roles[idx] = 2;
      basePositions[i3] = x;
      basePositions[i3 + 1] = y;
      basePositions[i3 + 2] = z;
      targetPositions[i3] = x;
      targetPositions[i3 + 1] = y;
      targetPositions[i3 + 2] = z;
      targetColors[i3] = c.r;
      targetColors[i3 + 1] = c.g;
      targetColors[i3 + 2] = c.b;
    }
  }

  engine.setParticleRangeMaterial(0, idx, 0);

  engine.visualState.updaters.push((time) => {
    for (let i = 0; i < idx; i++) {
      const i3 = i * 3;
      const x = basePositions[i3];
      const y = basePositions[i3 + 1];
      const bandIndex = i % bands.length;
      targetPositions[i3] = x;
      targetPositions[i3 + 1] = y + Math.sin(time * 1.8 + x * 0.035 + bands[bandIndex].phase) * 10;
      targetPositions[i3 + 2] = basePositions[i3 + 2] + Math.cos(time * 1.4 + x * 0.025) * 12;
    }
  });

  engine.visualState.onUpdate = (time) => {
    engine.visualState.updaters.forEach((fn) => fn(time));
  };
}

scene.meta = {
  scriptVersion: '1.0.0',
  engineVersion: '4.2.0',
  sceneScriptApiVersion: '1.0.0',
  label: 'Chromatic wave preset'
};

module.exports = scene;
