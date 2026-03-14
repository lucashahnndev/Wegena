function scene(engine) {
  engine.visualState.updaters = [];
  engine.visualState.onUpdate = null;
  engine.visualState.env.rotationSpeed = 0;
  engine.visualState.env.rotation = 0;

  engine.setBackground({
    type: 'radial',
    stops: [
      { color: '#1b1038', pos: 0 },
      { color: '#080610', pos: 52 },
      { color: '#020205', pos: 100 }
    ]
  });

  engine.setFOV(72);
  engine.visualState.navigation.targetZoom = 280;
  engine.visualState.navigation.targetRotation.x = 0.32;
  engine.visualState.navigation.targetRotation.y = -0.38;
  engine.setDensity(180000, false);
  engine.setParticleSize(1.15);

  const pCount = engine.config.activeCount;
  const { basePositions, targetPositions, targetColors, roles } = engine;
  let idx = 0;

  const addPoint = (x, y, z, color, role = 2) => {
    if (idx >= pCount) return false;
    const i3 = idx * 3;
    const c = new THREE.Color(color);
    roles[idx] = role;
    basePositions[i3] = x;
    basePositions[i3 + 1] = y;
    basePositions[i3 + 2] = z;
    targetPositions[i3] = x;
    targetPositions[i3 + 1] = y;
    targetPositions[i3 + 2] = z;
    targetColors[i3] = c.r;
    targetColors[i3 + 1] = c.g;
    targetColors[i3 + 2] = c.b;
    idx += 1;
    return true;
  };

  const starCount = Math.floor(pCount * 0.18);
  const coreCount = Math.floor(pCount * 0.22);
  const armCount = pCount - starCount - coreCount;

  const starStart = idx;
  for (let i = 0; i < starCount; i++) {
    const radius = 650 + Math.random() * 1450;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const glow = 0.55 + Math.random() * 0.45;
    addPoint(
      radius * Math.sin(phi) * Math.cos(theta),
      radius * Math.sin(phi) * Math.sin(theta),
      radius * Math.cos(phi),
      new THREE.Color(glow * 0.85, glow * 0.9, glow),
      0
    );
  }
  engine.setParticleRangeMaterial(starStart, idx, 4);

  const coreStart = idx;
  for (let i = 0; i < coreCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const radius = 8 + Math.pow(Math.random(), 0.35) * 30;
    const colors = ['#ffd6a5', '#fff0da', '#ff8ad8', '#9cc7ff'];
    addPoint(
      radius * Math.sin(phi) * Math.cos(theta),
      radius * Math.cos(phi) * 0.55,
      radius * Math.sin(phi) * Math.sin(theta),
      colors[Math.floor(Math.random() * colors.length)]
    );
  }
  engine.setParticleRangeMaterial(coreStart, idx, 0);

  const armStart = idx;
  const arms = 4;
  for (let i = 0; i < armCount; i++) {
    const arm = i % arms;
    const armAngle = (arm / arms) * Math.PI * 2;
    const radius = 35 + Math.pow(Math.random(), 0.72) * 220;
    const twist = radius * 0.045;
    const theta = armAngle + twist + (Math.random() - 0.5) * 0.55;
    const spread = 10 + radius * 0.06;
    const x = Math.cos(theta) * radius + (Math.random() - 0.5) * spread;
    const y = (Math.random() - 0.5) * (8 + radius * 0.02);
    const z = Math.sin(theta) * radius + (Math.random() - 0.5) * spread;
    const palette = ['#8cd8ff', '#9e88ff', '#ff77ba', '#ffe1a8'];
    addPoint(x, y, z, palette[(arm + i) % palette.length]);
  }
  engine.setParticleRangeMaterial(armStart, idx, 1);

  engine.visualState.updaters.push((time) => {
    const coreSpin = time * 0.18;
    const armSpin = time * 0.08;
    for (let i = coreStart; i < idx; i++) {
      const i3 = i * 3;
      const angle = i < armStart ? coreSpin : armSpin;
      const x = basePositions[i3];
      const z = basePositions[i3 + 2];
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      targetPositions[i3] = x * cos - z * sin;
      targetPositions[i3 + 2] = x * sin + z * cos;
      if (i >= armStart) {
        targetPositions[i3 + 1] = basePositions[i3 + 1] + Math.sin(time * 0.7 + i * 0.02) * 0.8;
      }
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
  label: 'Galaxy preset'
};

module.exports = scene;
