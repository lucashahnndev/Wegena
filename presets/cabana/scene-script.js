module.exports = function(engine) {
    engine.visualState.updaters = [];
    engine.visualState.onUpdate = null;
    engine.visualState.env.rotationSpeed = 0.03;
    engine.visualState.env.rotation = 0;
    engine.visualState.navigation.targetRotation.x = 0.25;
    engine.visualState.navigation.targetRotation.y = -0.3;

    engine.setBackground({
        type: 'linear',
        angle: 180,
        stops: [
            { color: '#1976d2', pos: 0 },
            { color: '#64b5f6', pos: 50 },
            { color: '#fff9c4', pos: 100 }
        ]
    });

    engine.setFOV(65);
    engine.visualState.navigation.targetZoom = 350;
    engine.setDensity(160000, false);
    engine.setParticleSize(1.3);

    const pCount = engine.config.activeCount;
    let currentIdx = 0;

    function addShape(count, mat, colorHex, generatorFn) {
        const start = currentIdx;
        const col = new THREE.Color(colorHex);
        for(let i = 0; i < count; i++) {
            if (currentIdx >= pCount) break;
            const i3 = currentIdx * 3;
            engine.roles[currentIdx] = 2;
            const pos = generatorFn();
            
            engine.basePositions[i3] = pos.x;
            engine.basePositions[i3+1] = pos.y;
            engine.basePositions[i3+2] = pos.z;
            
            engine.targetPositions[i3] = pos.x;
            engine.targetPositions[i3+1] = pos.y;
            engine.targetPositions[i3+2] = pos.z;
            
            let r = col.r, g = col.g, b = col.b;
            if (pos.c) { r = pos.c.r; g = pos.c.g; b = pos.c.b; }
            else if (pos.lum) { r *= pos.lum; g *= pos.lum; b *= pos.lum; }

            engine.targetColors[i3] = r;
            engine.targetColors[i3+1] = g;
            engine.targetColors[i3+2] = b;

            currentIdx++;
        }
        engine.setParticleRangeMaterial(start, currentIdx, mat);
        return { start, end: currentIdx };
    }

    // 1. Terrain Base (Matte 3)
    addShape(25000, 3, '#2e7d32', () => {
        const r = Math.random() * 250;
        const angle = Math.random() * Math.PI * 2;
        return {
            x: r * Math.cos(angle),
            y: -42 + (Math.random() - 0.5) * 4,
            z: r * Math.sin(angle),
            lum: 0.5 + Math.random() * 0.5
        };
    });
    addShape(5000, 1, '#81c784', () => {
        const r = Math.random() * 200;
        const angle = Math.random() * Math.PI * 2;
        return {
            x: r * Math.cos(angle),
            y: -40 + Math.random() * 2,
            z: r * Math.sin(angle),
            lum: 0.8 + Math.random() * 0.4
        };
    });

    // 2. Mountains (Matte 3)
    function createMountain(cx, cz, h, radius, pCount) {
        addShape(pCount, 3, '#607d8b', () => {
            const y = Math.random() * h;
            const r = radius * (1 - y/h);
            const angle = Math.random() * Math.PI * 2;
            const dist = Math.random() * r;
            const isSnow = y > h * 0.65;
            const c = isSnow ? new THREE.Color('#ffffff') : null;
            return {
                x: cx + dist * Math.cos(angle),
                y: -42 + y,
                z: cz + dist * Math.sin(angle),
                c: c,
                lum: 0.6 + Math.random() * 0.5
            };
        });
    }
    createMountain(-120, -180, 140, 100, 15000);
    createMountain(140, -200, 170, 120, 20000);

    // 3. Forest Trees (Solid 1 for leaves, Matte 3 for trunks)
    for(let t = 0; t < 22; t++) {
        const tx = (Math.random() - 0.5) * 240;
        const tz = (Math.random() - 0.5) * 240;
        if (tx > -70 && tx < 70 && tz > -80 && tz < 80) continue; // Clear area for cabin & river
        
        addShape(300, 3, '#5d4037', () => ({
            x: tx + (Math.random() - 0.5) * 4,
            y: -42 + Math.random() * 20,
            z: tz + (Math.random() - 0.5) * 4,
            lum: 0.6 + Math.random() * 0.4
        }));
        addShape(900, 1, '#1b5e20', () => {
            const dy = Math.random() * 35;
            const r = 16 * (1 - dy/35);
            const angle = Math.random() * Math.PI * 2;
            return {
                x: tx + r * Math.cos(angle) * Math.random(),
                y: -22 + dy,
                z: tz + r * Math.sin(angle) * Math.random(),
                lum: 0.5 + Math.random() * 0.7
            };
        });
    }

    // 4. Cabin Body (Matte 3 - Logs)
    addShape(20000, 3, '#6d4c41', () => {
        const yPos = Math.floor((Math.random() * 40) / 2) * 2; // Log texture
        return {
            x: -25 + (Math.random() - 0.5) * 50,
            y: -40 + yPos,
            z: (Math.random() - 0.5) * 40,
            lum: 0.7 + Math.random() * 0.4
        };
    });

    // 5. Cabin Roof (Solid 1)
    addShape(12000, 1, '#8d6e63', () => {
        const y = Math.random() * 25;
        const w = 55 * (1 - y/25);
        return {
            x: -25 + (Math.random() - 0.5) * w * 1.05,
            y: 0 + y,
            z: (Math.random() - 0.5) * 46,
            lum: 0.8 + Math.random() * 0.3
        };
    });

    // 6. Chimney (Matte 3)
    addShape(2000, 3, '#757575', () => ({
        x: -40 + (Math.random() - 0.5) * 8,
        y: 5 + Math.random() * 25,
        z: -10 + (Math.random() - 0.5) * 8,
        lum: 0.6 + Math.random() * 0.6
    }));

    // 7. Water Wheel (Animated, Matte 3)
    const wheel = addShape(8000, 3, '#3e2723', () => {
        const angle = Math.random() * Math.PI * 2;
        const isSpoke = Math.random() > 0.85;
        const r = isSpoke ? Math.random() * 16 : 14 + Math.random() * 2;
        return {
            x: 4 + Math.random() * 8, // Wheel width relative to center X=0
            y: r * Math.cos(angle), // Relative Y
            z: r * Math.sin(angle), // Relative Z
            lum: 0.6 + Math.random() * 0.5
        };
    });

    // 8. River (Animated, Glow 0)
    const river = addShape(18000, 0, '#00acc1', () => ({
        x: (Math.random() - 0.5) * 22, // Relative width
        y: -43 + Math.random() * 3, // Depth
        z: (Math.random() - 0.5) * 300, // Length (-150 to 150)
        lum: 0.8 + Math.random() * 0.4
    }));

    // 9. Smoke (Animated, Glow 0)
    const smoke = addShape(5000, 0, '#e0e0e0', () => ({
        x: (Math.random() - 0.5) * 3,
        y: Math.random() * 70,
        z: (Math.random() - 0.5) * 3,
        lum: 0.5 + Math.random() * 0.5
    }));

    // 10. Sun (Glow 0)
    addShape(3500, 0, '#ffee58', () => {
        const u = Math.random(), v = Math.random();
        const theta = u * 2.0 * Math.PI, phi = Math.acos(2.0 * v - 1.0);
        const r = Math.random() * 18;
        return {
            x: 100 + r * Math.sin(phi) * Math.cos(theta),
            y: 130 + r * Math.sin(phi) * Math.sin(theta),
            z: -160 + r * Math.cos(phi),
            lum: 0.9 + Math.random() * 0.2
        };
    });

    // 11. Clouds (Animated, Glow 0)
    const clouds = addShape(9000, 0, '#ffffff', () => {
        const clX = (Math.random() - 0.5) * 400;
        const clY = 110 + (Math.random() - 0.5) * 15;
        const clZ = -120 + (Math.random() - 0.5) * 40;
        const r = 8 + Math.random() * 18;
        const angle = Math.random() * Math.PI * 2;
        const dist = Math.random() * r;
        return {
            x: clX + dist * Math.cos(angle),
            y: clY,
            z: clZ + dist * Math.sin(angle),
            lum: 0.8 + Math.random() * 0.2
        };
    });

    // ANIMATION UPDATERS
    engine.visualState.updaters.push((t) => {
        // Wheel Rotation
        const wCy = -25, wCz = 0;
        const wSpeed = -t * 1.5;
        for(let i = wheel.start; i < wheel.end; i++) {
            const i3 = i * 3;
            const dy = engine.basePositions[i3+1];
            const dz = engine.basePositions[i3+2];
            engine.targetPositions[i3+1] = wCy + dy * Math.cos(wSpeed) - dz * Math.sin(wSpeed);
            engine.targetPositions[i3+2] = wCz + dy * Math.sin(wSpeed) + dz * Math.cos(wSpeed);
            engine.targetPositions[i3] = engine.basePositions[i3];
        }

        // River Flow
        const rCx = 20;
        const flowSpeed = t * 25;
        for(let i = river.start; i < river.end; i++) {
            const i3 = i * 3;
            let z = engine.basePositions[i3+2] + flowSpeed;
            z = ((z + 150) % 300) - 150;
            engine.targetPositions[i3+2] = z;
            
            const meander = Math.sin(z * 0.02) * 15;
            engine.targetPositions[i3] = rCx + engine.basePositions[i3] + meander;
            
            const isNearWheel = z > -12 && z < 12 && engine.basePositions[i3] < 0;
            const splash = isNearWheel ? Math.random() * 4 : 0;
            engine.targetPositions[i3+1] = engine.basePositions[i3+1] + Math.sin(z * 0.2 - t * 5) * 1.2 + splash;
        }

        // Smoke Dispersion
        const sCx = -40, sCy = 30, sCz = -10;
        for(let i = smoke.start; i < smoke.end; i++) {
            const i3 = i * 3;
            let yOff = engine.basePositions[i3+1] + t * 15;
            yOff = yOff % 80;
            const spread = 1 + yOff * 0.18;
            engine.targetPositions[i3] = sCx + engine.basePositions[i3] * spread + yOff * 0.2 + Math.sin(t * 2 + i * 0.01) * yOff * 0.08;
            engine.targetPositions[i3+1] = sCy + yOff;
            engine.targetPositions[i3+2] = sCz + engine.basePositions[i3+2] * spread + Math.cos(t * 2 + i * 0.01) * yOff * 0.08;
        }

        // Clouds Drift
        const driftSpeed = t * 4;
        for(let i = clouds.start; i < clouds.end; i++) {
            const i3 = i * 3;
            let x = engine.basePositions[i3] + driftSpeed;
            x = ((x + 250) % 500) - 250;
            engine.targetPositions[i3] = x;
        }
    });

    engine.visualState.onUpdate = (t) => {
        engine.visualState.updaters.forEach(fn => fn(t));
    };
};
