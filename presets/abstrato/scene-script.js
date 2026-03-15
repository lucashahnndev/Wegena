module.exports = function(engine) {
  engine.visualState.updaters = [];
  engine.visualState.env.rotationSpeed = 0.5;
  engine.visualState.env.rotation = 0;

  engine.setBackground({
    type: 'radial',
    stops: [
      { color: '#1a1025', pos: 0 },
      { color: '#090510', pos: 100 }
    ]
  });

  engine.setFOV(60);
  engine.visualState.navigation.targetZoom = 130;
  
  const pCount = engine.config.activeCount;
  engine.setDensity(pCount, false);
  engine.setParticleSize(1.5);

  let currentIdx = 0;
  
  const addRange = (count, matIndex, generator) => {
    const start = currentIdx;
    for (let i = 0; i < count; i++) {
      if (currentIdx >= pCount) break;
      const i3 = currentIdx * 3;
      generator(i, i3, currentIdx);
      currentIdx++;
    }
    engine.setParticleRangeMaterial(start, currentIdx, matIndex);
    return { start, end: currentIdx };
  };

  const starCount = Math.floor(pCount * 0.1);
  addRange(starCount, 4, (i, i3) => {
    const r = 300 + Math.random() * 500;
    const u = Math.random(), v = Math.random();
    const theta = 2 * Math.PI * u;
    const phi = Math.acos(2 * v - 1);
    
    engine.basePositions[i3] = r * Math.sin(phi) * Math.cos(theta);
    engine.basePositions[i3+1] = r * Math.sin(phi) * Math.sin(theta);
    engine.basePositions[i3+2] = r * Math.cos(phi);
    
    engine.targetPositions[i3] = engine.basePositions[i3];
    engine.targetPositions[i3+1] = engine.basePositions[i3+1];
    engine.targetPositions[i3+2] = engine.basePositions[i3+2];
    
    const c = 0.3 + Math.random() * 0.4;
    engine.targetColors[i3] = c;
    engine.targetColors[i3+1] = c * 0.8;
    engine.targetColors[i3+2] = c * 1.5;
  });

  const coreCount = Math.floor(pCount * 0.4);
  const coreRadius = 20;
  const coreRange = addRange(coreCount, 5, (i, i3) => {
    const u = Math.random(), v = Math.random();
    const theta = 2 * Math.PI * u;
    const phi = Math.acos(2 * v - 1);
    let r = coreRadius * Math.pow(Math.random(), 1/3);
    
    const x = Math.sin(phi) * Math.cos(theta);
    const y = Math.sin(phi) * Math.sin(theta);
    const z = Math.cos(phi);
    
    const norm = Math.abs(x) + Math.abs(y) + Math.abs(z);
    
    engine.basePositions[i3] = (x / norm) * r;
    engine.basePositions[i3+1] = (y / norm) * r;
    engine.basePositions[i3+2] = (z / norm) * r;
    
    engine.targetPositions[i3] = engine.basePositions[i3];
    engine.targetPositions[i3+1] = engine.basePositions[i3+1];
    engine.targetPositions[i3+2] = engine.basePositions[i3+2];
    
    engine.targetColors[i3] = 1.0;
    engine.targetColors[i3+1] = 0.6 + Math.random() * 0.3;
    engine.targetColors[i3+2] = 0.1 + Math.random() * 0.2;
  });

  const ringCount = pCount - currentIdx;
  const rings = 3;
  const ringRange = addRange(ringCount, 0, (i, i3, idx) => {
    const ringId = i % rings;
    const baseR = 35 + ringId * 15;
    const r = baseR + (Math.random() - 0.5) * 4;
    const theta = Math.random() * Math.PI * 2;
    
    let x = r * Math.cos(theta);
    let y = (Math.random() - 0.5) * 2;
    let z = r * Math.sin(theta);
    
    const tiltX = (ringId - 1) * 0.5;
    const tiltZ = (ringId) * 0.3;
    
    const y2 = y * Math.cos(tiltX) - z * Math.sin(tiltX);
    const z2 = y * Math.sin(tiltX) + z * Math.cos(tiltX);
    
    const x3 = x * Math.cos(tiltZ) + y2 * Math.sin(tiltZ);
    const y3 = -x * Math.sin(tiltZ) + y2 * Math.cos(tiltZ);
    
    engine.basePositions[i3] = x3;
    engine.basePositions[i3+1] = y3;
    engine.basePositions[i3+2] = z2;
    
    engine.targetPositions[i3] = engine.basePositions[i3];
    engine.targetPositions[i3+1] = engine.basePositions[i3+1];
    engine.targetPositions[i3+2] = engine.basePositions[i3+2];
    
    if (ringId === 0) {
      engine.targetColors[i3] = 0.1; engine.targetColors[i3+1] = 0.8; engine.targetColors[i3+2] = 1.0;
    } else if (ringId === 1) {
      engine.targetColors[i3] = 0.8; engine.targetColors[i3+1] = 0.2; engine.targetColors[i3+2] = 0.9;
    } else {
      engine.targetColors[i3] = 0.9; engine.targetColors[i3+1] = 0.5; engine.targetColors[i3+2] = 0.1;
    }
  });

  engine.visualState.onUpdate = (time) => {
    const pulse = 1 + Math.sin(time * 2) * 0.05;
    
    for (let i = coreRange.start; i < coreRange.end; i++) {
      const i3 = i * 3;
      engine.targetPositions[i3] = engine.basePositions[i3] * pulse;
      engine.targetPositions[i3+1] = engine.basePositions[i3+1] * pulse;
      engine.targetPositions[i3+2] = engine.basePositions[i3+2] * pulse;
    }
    
    for (let i = ringRange.start; i < ringRange.end; i++) {
      const i3 = i * 3;
      const ringId = i % rings;
      const speed = (ringId + 1) * 0.5;
      const angle = time * speed;
      
      const px = engine.basePositions[i3];
      const pz = engine.basePositions[i3+2];
      
      const s = Math.sin(angle);
      const c = Math.cos(angle);
      
      engine.targetPositions[i3] = px * c - pz * s;
      engine.targetPositions[i3+2] = px * s + pz * c;
    }
  };
};
