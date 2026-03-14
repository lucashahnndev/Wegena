function scene(engine) {
    engine.visualState.updaters = [];
    engine.visualState.onUpdate = null;
    engine.visualState.env.rotationSpeed = 0;

    engine.setBackground({
        type: 'radial',
        stops: [
            { color: '#16192b', pos: 0 },
            { color: '#090a14', pos: 60 },
            { color: '#020205', pos: 100 }
        ]
    });

    engine.setFOV(65);
    engine.visualState.navigation.targetZoom = 280;
    engine.visualState.navigation.targetRotation = { x: 0.45, y: -0.5 };
    engine.setDensity(250000, false);
    engine.setParticleSize(0.85);

    const pCount = engine.config.activeCount;
    const { basePositions, targetPositions, targetColors, roles } = engine;
    let currentIdx = 0;

    function addP(x, y, z, r, g, b, role) {
        if (currentIdx >= pCount) return false;
        const i3 = currentIdx * 3;
        roles[currentIdx] = role;
        basePositions[i3] = x; basePositions[i3+1] = y; basePositions[i3+2] = z;
        targetPositions[i3] = x; targetPositions[i3+1] = y; targetPositions[i3+2] = z;
        targetColors[i3] = r; targetColors[i3+1] = g; targetColors[i3+2] = b;
        currentIdx++;
        return true;
    }

    const starCount = Math.floor(pCount * 0.06);
    const atmCount = Math.floor(pCount * 0.08);
    const bodyCount = Math.floor(pCount * 0.40);
    const ringCount = pCount - starCount - atmCount - bodyCount;

    const starStart = currentIdx;
    for(let i=0; i<starCount; i++) {
        const radius = 600 + Math.random() * 1200;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const lum = 0.4 + Math.random() * 0.6;
        addP(
            radius * Math.sin(phi) * Math.cos(theta),
            radius * Math.sin(phi) * Math.sin(theta),
            radius * Math.cos(phi),
            lum * 0.9, lum * 0.95, lum,
            0
        );
    }
    const starEnd = currentIdx;
    engine.setParticleRangeMaterial(starStart, starEnd, 4);

    const eqR = 42;
    const polR = 37;

    const atmStart = currentIdx;
    for(let i=0; i<atmCount; i++) {
        const u = Math.random(), v = Math.random();
        const theta = 2 * Math.PI * u, phi = Math.acos(2 * v - 1);
        const rF = 1.0 + Math.random() * 0.08;
        const lum = 0.25 * (1.0 - (rF - 1.0)/0.08);
        addP(
            eqR * rF * Math.sin(phi) * Math.cos(theta),
            polR * rF * Math.cos(phi),
            eqR * rF * Math.sin(phi) * Math.sin(theta),
            0.9 * lum, 0.85 * lum, 0.7 * lum,
            2
        );
    }
    const atmEnd = currentIdx;
    engine.setParticleRangeMaterial(atmStart, atmEnd, 0);

    const bodyStart = currentIdx;
    for(let i=0; i<bodyCount; i++) {
        const u = Math.random(), v = Math.random();
        const theta = 2 * Math.PI * u, phi = Math.acos(2 * v - 1);
        const r = Math.random() > 0.25 ? (0.97 + Math.random() * 0.03) : Math.cbrt(Math.random());
        const yNorm = Math.cos(phi);
        
        let c = [0.95, 0.90, 0.70];
        const absY = Math.abs(yNorm + Math.sin(yNorm * 15)*0.03);
        if (absY > 0.85) c = [0.55, 0.60, 0.65];
        else if (absY > 0.70) c = [0.75, 0.70, 0.55];
        else if (absY > 0.55) c = [0.85, 0.75, 0.50];
        else if (absY > 0.40) c = [0.75, 0.65, 0.45];
        else if (absY > 0.20) c = [0.90, 0.85, 0.60];
        else if (absY > 0.10) c = [0.95, 0.90, 0.70];
        else c = [1.0, 0.95, 0.80];

        const lum = 0.4 + 0.6 * r;
        addP(
            eqR * r * Math.sin(phi) * Math.cos(theta),
            polR * r * Math.cos(phi),
            eqR * r * Math.sin(phi) * Math.sin(theta),
            c[0]*lum, c[1]*lum, c[2]*lum,
            2
        );
    }
    const bodyEnd = currentIdx;
    engine.setParticleRangeMaterial(bodyStart, bodyEnd, 1);

    const ringStart = currentIdx;
    for(let i=0; i<ringCount; i++) {
        const rRand = Math.random();
        let dist, rgb;
        if (rRand < 0.03) { dist = 50 + Math.random()*8; rgb = [0.4, 0.35, 0.3]; }
        else if (rRand < 0.10) { dist = 58 + Math.random()*12; rgb = [0.5, 0.45, 0.4]; }
        else if (rRand < 0.65) { 
            dist = 70 + Math.random()*20; 
            const w = Math.sin((dist-70)*2)*0.08;
            rgb = [0.85+w, 0.8+w, 0.7+w]; 
        }
        else if (rRand < 0.67) { dist = 90 + Math.random()*3; rgb = [0.25, 0.2, 0.2]; }
        else if (rRand < 0.95) { 
            dist = 93 + Math.random()*15; 
            if (dist > 105 && dist < 106.5) rgb = [0.15, 0.15, 0.15]; 
            else {
                const w = Math.cos((dist-93)*3)*0.06;
                rgb = [0.75+w, 0.7+w, 0.65+w];
            }
        }
        else { dist = 109.5 + Math.random()*1.5; rgb = [0.65, 0.6, 0.55]; }

        const theta = Math.random() * Math.PI * 2;
        const thickness = (Math.random() - 0.5) * (0.2 + (dist/110)*0.5);
        const clump = 0.9 + 0.1 * Math.sin(theta * 30);

        addP(
            dist * Math.cos(theta),
            thickness,
            dist * Math.sin(theta),
            rgb[0]*clump, rgb[1]*clump, rgb[2]*clump,
            2
        );
    }
    const ringEnd = currentIdx;
    engine.setParticleRangeMaterial(ringStart, ringEnd, 3);

    engine.visualState.updaters.push((time) => {
        let angle = time * 0.15;
        let cosA = Math.cos(angle), sinA = Math.sin(angle);
        for(let i = atmStart; i < bodyEnd; i++) {
            const i3 = i * 3;
            const x = engine.basePositions[i3];
            const z = engine.basePositions[i3+2];
            engine.targetPositions[i3] = x * cosA - z * sinA;
            engine.targetPositions[i3+2] = x * sinA + z * cosA;
        }

        angle = time * 0.25;
        cosA = Math.cos(angle); sinA = Math.sin(angle);
        for(let i = ringStart; i < ringEnd; i++) {
            const i3 = i * 3;
            const x = engine.basePositions[i3];
            const z = engine.basePositions[i3+2];
            engine.targetPositions[i3] = x * cosA - z * sinA;
            engine.targetPositions[i3+2] = x * sinA + z * cosA;
        }
    });

    engine.visualState.onUpdate = (t) => {
        engine.visualState.updaters.forEach(fn => fn(t));
    };
}

scene.meta = {
  scriptVersion: '1.0.0',
  engineVersion: '4.2.0',
  sceneScriptApiVersion: '1.0.0',
  label: 'Saturn preset'
};

module.exports = scene;
