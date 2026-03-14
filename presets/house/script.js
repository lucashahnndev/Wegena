function scene(engine) {
  engine.visualState.updaters = [];
  engine.visualState.onUpdate = null;
  engine.visualState.env.rotationSpeed = 0;
  engine.visualState.env.rotation = 0;

  // 1. Environment: Sunny Blue Sky
  engine.setBackground({
    type: 'linear',
    angle: 180,
    stops: [
      { color: '#2b84d6', pos: 0 },
      { color: '#7bc1f7', pos: 50 },
      { color: '#dcf0ff', pos: 100 }
    ]
  });

  engine.setFOV(65);
  engine.visualState.navigation.targetZoom = 130;
  engine.visualState.navigation.targetRotation.x = 0.3;
  engine.visualState.navigation.targetRotation.y = -0.2;

  // Extreme density setup
  engine.setDensity(150000, false);
  engine.setParticleSize(2.4);

  const pCount = engine.config.activeCount;
  let currentIdx = 0;

  // Helper to add volumes
  const addParticles = (count, generator, colorHex, materialIndex = 1) => {
    const start = currentIdx;
    const colObj = new THREE.Color(colorHex);
    for (let i = 0; i < count; i++) {
      if (currentIdx >= pCount) break;
      const pos = generator();
      const i3 = currentIdx * 3;
      engine.roles[currentIdx] = 2;
      engine.basePositions[i3] = pos.x;
      engine.basePositions[i3+1] = pos.y;
      engine.basePositions[i3+2] = pos.z;
      engine.targetPositions[i3] = pos.x;
      engine.targetPositions[i3+1] = pos.y;
      engine.targetPositions[i3+2] = pos.z;
      
      const lum = 0.75 + Math.random() * 0.35;
      engine.targetColors[i3] = Math.min(1, colObj.r * lum);
      engine.targetColors[i3+1] = Math.min(1, colObj.g * lum);
      engine.targetColors[i3+2] = Math.min(1, colObj.b * lum);
      
      currentIdx++;
    }
    if (currentIdx > start) {
        engine.setParticleRangeMaterial(start, currentIdx, materialIndex);
    }
  };

  // Aggressive Proportional Budgeting
  const budget = {
    houseBase: Math.floor(pCount * 0.08),
    roof: Math.floor(pCount * 0.06),
    details: Math.floor(pCount * 0.03),
    fence: Math.floor(pCount * 0.035),
    sun: Math.floor(pCount * 0.04),
    clouds: Math.floor(pCount * 0.06),
    trees: Math.floor(pCount * 0.08),
    cow: Math.floor(pCount * 0.015),
    dust: Math.floor(pCount * 0.005)
  };

  const houseW = 26, houseH = 16, houseD = 20;
  const houseX = 0, houseY = -18, houseZ = -12;

  // 2. House Base (Solid)
  addParticles(budget.houseBase, () => ({
    x: houseX + (Math.random() - 0.5) * houseW,
    y: houseY + Math.random() * houseH,
    z: houseZ + (Math.random() - 0.5) * houseD
  }), '#fcf9ee', 1);

  // 3. Roof (Solid)
  addParticles(budget.roof, () => {
    const localX = (Math.random() - 0.5) * (houseW + 4);
    const localZ = (Math.random() - 0.5) * (houseD + 4);
    const x = houseX + localX;
    const z = houseZ + localZ;
    const roofPeakHeight = 12;
    const distFromCenter = Math.abs(localX) / ((houseW + 4) / 2);
    const maxH = roofPeakHeight * (1 - distFromCenter);
    const y = houseY + houseH + Math.random() * maxH;
    return { x, y, z };
  }, '#9e3522', 1);

  // 4. Details
  const detailPortion = Math.floor(budget.details / 5);
  // Door
  addParticles(detailPortion, () => ({
    x: houseX + (Math.random() - 0.5) * 5,
    y: houseY + Math.random() * 9,
    z: houseZ + houseD/2 + 0.5
  }), '#4a2e15', 1);
  
  // Windows
  const addWindow = (wx, wy, wz) => {
    addParticles(detailPortion, () => ({
      x: wx + (Math.random() - 0.5) * 5,
      y: wy + Math.random() * 6,
      z: wz
    }), '#cbe6f5', 2);
  };
  addWindow(houseX - 7, houseY + 5, houseZ + houseD/2 + 0.6);
  addWindow(houseX + 7, houseY + 5, houseZ + houseD/2 + 0.6);

  // Path
  addParticles(detailPortion * 2, () => {
    const pZ = houseZ + houseD/2 + Math.random() * 50;
    const pX = houseX + (Math.random() - 0.5) * 8;
    const pY = -19.5 + Math.sin(pX*0.05)*3 + Math.cos(pZ*0.05)*3 + 1.2;
    return { x: pX, y: pY, z: pZ };
  }, '#a39783', 3);

  // 4.5 Fence
  addParticles(budget.fence, () => {
    let x = 0, z = 0;
    const minX = -28, maxX = 28;
    const minZ = -32, maxZ = 16;
    let isPost = false;

    const side = Math.random();
    if (side < 0.3) {
        x = minX; z = minZ + Math.random() * (maxZ - minZ);
        if (Math.random() < 0.15) { isPost = true; z = Math.round(z / 4) * 4; }
    } else if (side < 0.6) {
        x = maxX; z = minZ + Math.random() * (maxZ - minZ);
        if (Math.random() < 0.15) { isPost = true; z = Math.round(z / 4) * 4; }
    } else if (side < 0.8) {
        z = minZ; x = minX + Math.random() * (maxX - minX);
        if (Math.random() < 0.15) { isPost = true; x = Math.round(x / 4) * 4; }
    } else {
        z = maxZ;
        let p = Math.random();
        if (p < 0.5) {
            x = minX + Math.random() * (-6 - minX);
        } else {
            x = 6 + Math.random() * (maxX - 6);
        }
        if (Math.random() < 0.15) { isPost = true; x = Math.round(x / 4) * 4; }
    }

    const groundY = -20 + Math.sin(x*0.05)*3 + Math.cos(z*0.05)*3;
    
    let y;
    if (isPost) {
        y = groundY + Math.random() * 5.5;
        x += (Math.random() - 0.5) * 1.0;
        z += (Math.random() - 0.5) * 1.0;
    } else {
        let rail = Math.random();
        if (rail < 0.4) y = groundY + 1.5 + (Math.random() - 0.5) * 0.6; // bottom rail
        else if (rail < 0.8) y = groundY + 3.8 + (Math.random() - 0.5) * 0.6; // top rail
        else y = groundY + Math.random() * 4.5; // random fill
        
        x += (Math.random() - 0.5) * 0.5;
        z += (Math.random() - 0.5) * 0.5;
    }

    return { x, y, z };
  }, '#6b4423', 1);

  // 5. Trees
  const treeBudget = Math.floor(budget.trees / 4);
  const addTree = (tx, tz, scale) => {
    const trunkH = 15 * scale;
    const trunkW = 4 * scale;
    const leavesR = 12 * scale;
    const ty = -20 + Math.sin(tx*0.05)*3 + Math.cos(tz*0.05)*3;
    
    // Trunk
    addParticles(Math.floor(treeBudget * 0.15), () => ({
      x: tx + (Math.random() - 0.5) * trunkW,
      y: ty + Math.random() * trunkH,
      z: tz + (Math.random() - 0.5) * trunkW
    }), '#5c3a21', 1);
    
    // Leaves
    addParticles(Math.floor(treeBudget * 0.55), () => {
      const r = leavesR * Math.pow(Math.random(), 1/3);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      return {
        x: tx + r * Math.sin(phi) * Math.cos(theta),
        y: ty + trunkH + r * Math.cos(phi),
        z: tz + r * Math.sin(phi) * Math.sin(theta)
      };
    }, '#2d631d', 1);
    
    // Secondary foliage cluster
    addParticles(Math.floor(treeBudget * 0.3), () => {
      const r = (leavesR * 0.8) * Math.pow(Math.random(), 1/3);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      return {
        x: tx + 5*scale + r * Math.sin(phi) * Math.cos(theta),
        y: ty + trunkH + 5*scale + r * Math.cos(phi),
        z: tz + r * Math.sin(phi) * Math.sin(theta)
      };
    }, '#438f29', 1);
  };

  addTree(-32, 15, 1.2);
  addTree(35, -5, 1.0);
  addTree(-40, -25, 1.4);
  addTree(45, 30, 0.9);

  // 6. The Sun
  const sunPos = {x: -70, y: 90, z: -90};
  
  // Core
  addParticles(Math.floor(budget.sun * 0.25), () => {
    const r = 9 * Math.pow(Math.random(), 1/3);
    const theta = Math.random() * Math.PI * 2, phi = Math.acos(2 * Math.random() - 1);
    return { x: sunPos.x + r * Math.sin(phi) * Math.cos(theta), y: sunPos.y + r * Math.sin(phi) * Math.sin(theta), z: sunPos.z + r * Math.cos(phi) };
  }, '#ffffff', 0);

  // Inner Halo
  const haloStart = currentIdx;
  addParticles(Math.floor(budget.sun * 0.4), () => {
    const r = 9 + Math.random() * 11;
    const theta = Math.random() * Math.PI * 2, phi = Math.acos(2 * Math.random() - 1);
    return { x: sunPos.x + r * Math.sin(phi) * Math.cos(theta), y: sunPos.y + r * Math.sin(phi) * Math.sin(theta), z: sunPos.z + r * Math.cos(phi) };
  }, '#ffea00', 0);

  // Outer Corona
  const coronaStart = currentIdx;
  addParticles(Math.floor(budget.sun * 0.35), () => {
    const r = 20 + Math.random() * 25;
    const theta = Math.random() * Math.PI * 2, phi = Math.acos(2 * Math.random() - 1);
    return { x: sunPos.x + r * Math.sin(phi) * Math.cos(theta), y: sunPos.y + r * Math.sin(phi) * Math.sin(theta), z: sunPos.z + r * Math.cos(phi) };
  }, '#ff9900', 0);
  const coronaEnd = currentIdx;

  engine.visualState.updaters.push((time) => {
    const pulseHalo = 1.0 + Math.sin(time * 2.5) * 0.05;
    for (let i = haloStart; i < coronaStart; i++) {
      const i3 = i * 3;
      engine.targetPositions[i3] = sunPos.x + (engine.basePositions[i3] - sunPos.x) * pulseHalo;
      engine.targetPositions[i3+1] = sunPos.y + (engine.basePositions[i3+1] - sunPos.y) * pulseHalo;
      engine.targetPositions[i3+2] = sunPos.z + (engine.basePositions[i3+2] - sunPos.z) * pulseHalo;
    }
    const pulseCorona = 1.0 + Math.sin(time * 1.5) * 0.15;
    for (let i = coronaStart; i < coronaEnd; i++) {
      const i3 = i * 3;
      engine.targetPositions[i3] = sunPos.x + (engine.basePositions[i3] - sunPos.x) * pulseCorona;
      engine.targetPositions[i3+1] = sunPos.y + (engine.basePositions[i3+1] - sunPos.y) * pulseCorona;
      engine.targetPositions[i3+2] = sunPos.z + (engine.basePositions[i3+2] - sunPos.z) * pulseCorona;
    }
  });

  // 7. Clouds
  const cloudsStart = currentIdx;
  const numClouds = 4;
  const cloudBudget = Math.floor(budget.clouds / numClouds);

  const addCloud = (cx, cy, cz, scale) => {
    addParticles(cloudBudget, () => {
      const part = Math.random();
      let ox = 0, oy = 0, oz = 0, r = 10 * scale;
      if (part < 0.35) { ox = -8 * scale; oy = -2 * scale; oz = Math.random()*2; r = 7 * scale; }
      else if (part < 0.7) { ox = 8 * scale; oy = -1 * scale; oz = -Math.random()*2; r = 8 * scale; }
      else { ox = 0; oy = 3 * scale; oz = 0; r = 11 * scale; }

      const localR = r * Math.pow(Math.random(), 1/3);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      return {
        x: cx + ox + localR * Math.sin(phi) * Math.cos(theta),
        y: cy + oy + localR * Math.cos(phi),
        z: cz + oz + localR * Math.sin(phi) * Math.sin(theta)
      };
    }, '#ffffff', 1);
  };

  addCloud(-50, 70, -40, 1.5);
  addCloud(40, 85, -60, 1.8);
  addCloud(0, 100, -100, 2.2);
  addCloud(70, 55, -30, 1.2);
  const cloudsEnd = currentIdx;

  engine.visualState.updaters.push((time) => {
    for (let i = cloudsStart; i < cloudsEnd; i++) {
       const i3 = i * 3;
       const startX = engine.basePositions[i3];
       const startY = engine.basePositions[i3+1];
       engine.targetPositions[i3] = startX + Math.sin(time * 0.1 + startY * 0.05) * 8;
       engine.targetPositions[i3+1] = startY + Math.sin(time * 0.15 + startX * 0.05) * 3;
    }
  });

  // 8. Animated Cow (Autonomous Wandering)
  const cowParts = [];
  const cowPattern = (x, y, z) => {
    const noise = Math.sin(x * 1.2) + Math.sin(y * 1.8) + Math.cos(z * 1.5);
    return noise > 0.8 ? '#181818' : '#fafafa';
  };
  
  const addCowPart = (bdg, dimX, dimY, dimZ, offX, offY, offZ, colorFn) => {
    const start = currentIdx;
    for(let i = 0; i < bdg; i++) {
      if (currentIdx >= pCount) break;
      const lx = (Math.random() - 0.5) * dimX + offX;
      const ly = (Math.random() - 0.5) * dimY + offY;
      const lz = (Math.random() - 0.5) * dimZ + offZ;
      
      const colHex = typeof colorFn === 'function' ? colorFn(lx, ly, lz) : colorFn;
      const c = new THREE.Color(colHex);
      
      const i3 = currentIdx * 3;
      engine.roles[currentIdx] = 2;
      engine.basePositions[i3] = lx;
      engine.basePositions[i3+1] = ly;
      engine.basePositions[i3+2] = lz;
      
      const lum = 0.7 + Math.random() * 0.3;
      engine.targetColors[i3] = c.r * lum;
      engine.targetColors[i3+1] = c.g * lum;
      engine.targetColors[i3+2] = c.b * lum;
      currentIdx++;
    }
    if (currentIdx > start) {
      engine.setParticleRangeMaterial(start, currentIdx, 1);
    }
    return { start, end: currentIdx };
  };

  const bodyBdg = Math.floor(budget.cow * 0.45);
  const headBdg = Math.floor(budget.cow * 0.15);
  const udderBdg = Math.floor(budget.cow * 0.05);
  const snoutBdg = Math.floor(budget.cow * 0.05);
  const legBdg = Math.floor(budget.cow * 0.075);

  cowParts.push({ ...addCowPart(bodyBdg, 3, 3, 6, 0, 4, 0, cowPattern), swing: 0 });
  cowParts.push({ ...addCowPart(headBdg, 2, 2, 2, 0, 5.5, 3.5, cowPattern), swing: 0 });
  cowParts.push({ ...addCowPart(snoutBdg, 1.5, 1, 1, 0, 4.8, 4.5, '#ff99aa'), swing: 0 });
  cowParts.push({ ...addCowPart(udderBdg, 1.5, 0.8, 1.5, 0, 2.3, -1.0, '#ffb6c1'), swing: 0 });
  cowParts.push({ ...addCowPart(legBdg, 1, 2.5, 1, -1, 1.25, 2, cowPattern), swing: 1 });
  cowParts.push({ ...addCowPart(legBdg, 1, 2.5, 1,  1, 1.25, 2, cowPattern), swing: -1 });
  cowParts.push({ ...addCowPart(legBdg, 1, 2.5, 1, -1, 1.25, -2, cowPattern), swing: -1 });
  cowParts.push({ ...addCowPart(legBdg, 1, 2.5, 1,  1, 1.25, -2, cowPattern), swing: 1 });

  // Cow State variables for wander behavior
  let lastTime = null;
  let cowPos = { x: 15, z: 5 };
  let cowHeading = 0;
  let cowSpeed = 4.5;
  let wanderAngle = 0;

  engine.visualState.updaters.push((time) => {
    if (lastTime === null) { 
        lastTime = time; 
        return; 
    }
    let dt = time - lastTime;
    lastTime = time;
    if (dt > 0.1 || dt <= 0) dt = 0.016;

    // Autonomous Steering Logic
    wanderAngle += (Math.random() - 0.5) * dt * 10.0;
    wanderAngle *= 0.9; // Prevent endless spinning
    
    let forceX = Math.sin(cowHeading + wanderAngle);
    let forceZ = Math.cos(cowHeading + wanderAngle);

    const obstacles = [
      { x: houseX, z: houseZ, r: 22 }, // House Base
      { x: -32, z: 15, r: 9 },         // Trees
      { x: 35, z: -5, r: 9 },
      { x: -40, z: -25, r: 9 },
      { x: 45, z: 30, r: 9 }
    ];

    // Obstacle Avoidance Repulsion
    for (let obs of obstacles) {
      let dx = cowPos.x - obs.x;
      let dz = cowPos.z - obs.z;
      let dist = Math.sqrt(dx*dx + dz*dz) || 0.001;
      let influenceRadius = obs.r + 8;
      if (dist < influenceRadius) {
         let push = Math.pow((influenceRadius - dist) / influenceRadius, 2); 
         forceX += (dx / dist) * push * 15.0;
         forceZ += (dz / dist) * push * 15.0;
      }
    }

    // Fence Boundaries (keep inside yard)
    const margin = 5;
    if (cowPos.x < -28 + margin) forceX += ( (-28+margin) - cowPos.x ) * 3.0;
    if (cowPos.x > 28 - margin) forceX -= ( cowPos.x - (28-margin) ) * 3.0;
    if (cowPos.z < -32 + margin) forceZ += ( (-32+margin) - cowPos.z ) * 3.0;
    if (cowPos.z > 16 - margin) forceZ -= ( cowPos.z - (16-margin) ) * 3.0;

    // Apply steering forces
    let moveHeading = Math.atan2(forceX, forceZ);
    let diff = moveHeading - cowHeading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    
    cowHeading += diff * dt * 3.5;
    
    let vx = Math.sin(cowHeading) * cowSpeed;
    let vz = Math.cos(cowHeading) * cowSpeed;
    
    cowPos.x += vx * dt;
    cowPos.z += vz * dt;

    const cx = cowPos.x;
    const cz = cowPos.z;
    const theta = cowHeading;
    // Read height from the exact ground function used globally
    const cy = -20 + Math.sin(cx * 0.05) * 3 + Math.cos(cz * 0.05) * 3;

    cowParts.forEach(part => {
       // Walk cycle matches speed
       const swingAngle = part.swing ? Math.sin(time * cowSpeed * 1.5) * 0.6 * part.swing : 0;
       for (let i = part.start; i < part.end; i++) {
           const i3 = i * 3;
           const lx = engine.basePositions[i3];
           const ly = engine.basePositions[i3+1];
           const lz = engine.basePositions[i3+2];
           
           let final_ly = ly;
           let final_lz = lz;
           
           if (part.swing) {
               // Pivot joint for legs
               const dy = ly - 2.5;
               final_lz = lz + dy * Math.sin(swingAngle);
               final_ly = 2.5 + dy * Math.cos(swingAngle);
           }
           
           // Transform to world aligned with walking direction
           const wx = lx * Math.cos(theta) + final_lz * Math.sin(theta);
           const wz = -lx * Math.sin(theta) + final_lz * Math.cos(theta);
           
           engine.targetPositions[i3] = cx + wx;
           engine.targetPositions[i3+1] = cy + final_ly;
           engine.targetPositions[i3+2] = cz + wz;
       }
    });
  });

  // 9. Ambient Pollen / Dust
  const dustStart = currentIdx;
  addParticles(budget.dust, () => ({
    x: (Math.random() - 0.5) * 120,
    y: -18 + Math.random() * 40,
    z: (Math.random() - 0.5) * 120
  }), '#ffffff', 0);
  const dustEnd = currentIdx;
  
  if (dustEnd > dustStart) {
    engine.visualState.updaters.push((time) => {
      for(let i = dustStart; i < dustEnd; i++){
        const i3 = i * 3;
        const x = engine.basePositions[i3];
        const y = engine.basePositions[i3+1];
        const z = engine.basePositions[i3+2];
        engine.targetPositions[i3] = x + Math.sin(time * 0.5 + y) * 2;
        engine.targetPositions[i3+1] = y + Math.sin(time * 0.3 + x) * 1.5;
        engine.targetPositions[i3+2] = z + Math.cos(time * 0.4 + y) * 2;
      }
    });
  }

  // 10. Ultra-Compact Ground Chunk (Maximum Density)
  const groundStart = currentIdx;
  const groundRadius = 75; 
  const groundThickness = 16;
  const colGrass = new THREE.Color('#438a2e');
  const colDirt = new THREE.Color('#4a3520');
  const colDeepDirt = new THREE.Color('#21150b');

  const remaining = pCount - currentIdx;
  for (let i = 0; i < remaining; i++) {
    if (currentIdx >= pCount) break;
    
    const r = groundRadius * Math.sqrt(Math.random());
    const theta = Math.random() * Math.PI * 2;
    const x = r * Math.cos(theta);
    const z = r * Math.sin(theta);
    const surfaceY = -20 + Math.sin(x*0.05)*3 + Math.cos(z*0.05)*3;

    const depthRatio = Math.pow(Math.random(), 1.5);
    const depth = depthRatio * groundThickness;
    const y = surfaceY - depth;

    const i3 = currentIdx * 3;
    engine.roles[currentIdx] = 2;
    engine.basePositions[i3] = x;
    engine.basePositions[i3+1] = y;
    engine.basePositions[i3+2] = z;
    engine.targetPositions[i3] = x;
    engine.targetPositions[i3+1] = y;
    engine.targetPositions[i3+2] = z;

    let rC, gC, bC;
    if (depthRatio < 0.15) {
      rC = colGrass.r; gC = colGrass.g; bC = colGrass.b;
    } else {
      const t = (depthRatio - 0.15) / 0.85;
      rC = colDirt.r * (1 - t) + colDeepDirt.r * t;
      gC = colDirt.g * (1 - t) + colDeepDirt.g * t;
      bC = colDirt.b * (1 - t) + colDeepDirt.b * t;
    }

    const lum = 0.65 + Math.random() * 0.35;
    engine.targetColors[i3] = Math.min(1, rC * lum);
    engine.targetColors[i3+1] = Math.min(1, gC * lum);
    engine.targetColors[i3+2] = Math.min(1, bC * lum);

    currentIdx++;
  }
  if (currentIdx > groundStart) {
    engine.setParticleRangeMaterial(groundStart, currentIdx, 3);
  }

  if (currentIdx < pCount) {
    for (let i = currentIdx; i < pCount; i++) {
      engine.targetPositions[i*3] = 99999;
      engine.targetPositions[i*3+1] = 99999;
      engine.targetPositions[i*3+2] = 99999;
    }
  }

  // Register Animation Loop
  engine.visualState.onUpdate = (t) => {
    engine.visualState.updaters.forEach(fn => fn(t));
  };
}

scene.meta = {
  scriptVersion: '1.0.0',
  engineVersion: '4.2.0',
  sceneScriptApiVersion: '1.0.0',
  label: 'House preset'
};

module.exports = scene;
