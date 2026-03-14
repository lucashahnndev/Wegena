function scene(engine) {
  engine.visualState.updaters = [];
  engine.visualState.onUpdate = null;
  engine.visualState.env.rotationSpeed = 0.002;
  engine.visualState.env.rotation = 0;

  engine.setBackground({
    type: 'linear',
    angle: 180,
    stops: [
      { color: '#78b9ff', pos: 0 },
      { color: '#dff2ff', pos: 60 },
      { color: '#4f8d43', pos: 100 }
    ]
  });

  engine.setFOV(65);
  engine.visualState.navigation.targetZoom = 105;
  engine.setDensity(70000, false);
  engine.setParticleSize(1.35);
  engine.setParticleMaterial(3);

  const pCount = engine.config.activeCount;
  let idx = 0;
  const mark = () => idx;
  const paint = (start, end, color, material) => {
    const c = new THREE.Color(color);
    for (let i = start; i < end; i++) {
      const i3 = i * 3;
      engine.targetColors[i3] = c.r;
      engine.targetColors[i3 + 1] = c.g;
      engine.targetColors[i3 + 2] = c.b;
    }
    engine.setParticleRangeMaterial(start, end, material);
  };

  const fillBox = (count, size, offset) => {
    const start = mark();
    for (let i = 0; i < count && idx < pCount; i++, idx++) {
      const i3 = idx * 3;
      engine.roles[idx] = 2;
      engine.basePositions[i3] = offset.x + (Math.random() - 0.5) * size.x;
      engine.basePositions[i3 + 1] = offset.y + (Math.random() - 0.5) * size.y;
      engine.basePositions[i3 + 2] = offset.z + (Math.random() - 0.5) * size.z;
      engine.targetPositions[i3] = engine.basePositions[i3];
      engine.targetPositions[i3 + 1] = engine.basePositions[i3 + 1];
      engine.targetPositions[i3 + 2] = engine.basePositions[i3 + 2];
    }
    return [start, idx];
  };

  const fillSphere = (count, radius, offset) => {
    const start = mark();
    for (let i = 0; i < count && idx < pCount; i++, idx++) {
      const i3 = idx * 3;
      engine.roles[idx] = 2;
      const u = Math.random();
      const v = Math.random();
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      const r = radius * Math.pow(Math.random(), 1 / 3);
      engine.basePositions[i3] = offset.x + r * Math.sin(phi) * Math.cos(theta);
      engine.basePositions[i3 + 1] = offset.y + r * Math.sin(phi) * Math.sin(theta);
      engine.basePositions[i3 + 2] = offset.z + r * Math.cos(phi);
      engine.targetPositions[i3] = engine.basePositions[i3];
      engine.targetPositions[i3 + 1] = engine.basePositions[i3 + 1];
      engine.targetPositions[i3 + 2] = engine.basePositions[i3 + 2];
    }
    return [start, idx];
  };

  const ground = fillBox(16000, { x: 150, y: 4, z: 120 }, { x: 0, y: -26, z: 0 });
  paint(...ground, '#4c8b41', 3);

  const house = fillBox(18000, { x: 30, y: 24, z: 24 }, { x: -4, y: -8, z: 0 });
  paint(...house, '#ead7b8', 3);

  const roofLeft = fillBox(7000, { x: 20, y: 4, z: 26 }, { x: -10, y: 7, z: 0 });
  paint(...roofLeft, '#a53f3a', 3);
  const roofRight = fillBox(7000, { x: 20, y: 4, z: 26 }, { x: 2, y: 7, z: 0 });
  paint(...roofRight, '#8f302d', 3);

  const tree1Trunk = fillBox(2500, { x: 5, y: 20, z: 5 }, { x: 32, y: -12, z: 10 });
  paint(...tree1Trunk, '#6b4328', 3);
  const tree1Crown = fillSphere(9000, 12, { x: 32, y: 6, z: 10 });
  paint(...tree1Crown, '#3f7f36', 3);

  const tree2Trunk = fillBox(2200, { x: 4, y: 18, z: 4 }, { x: -34, y: -13, z: -6 });
  paint(...tree2Trunk, '#6b4328', 3);
  const tree2Crown = fillSphere(8000, 10, { x: -34, y: 3, z: -6 });
  paint(...tree2Crown, '#4c9341', 3);
}

scene.meta = {
  scriptVersion: '1.0.0',
  engineVersion: '4.2.0',
  sceneScriptApiVersion: '1.0.0',
  label: 'House example'
};

module.exports = scene;
