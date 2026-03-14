window.AtlasPresets = window.AtlasPresets || {};
window.AtlasPresets.generateSolarSystem = function(orb) {
    const pCount = orb.config.activeCount;
    const starfieldCount = Math.floor(pCount * 0.15);
    const pathsCount = Math.floor(pCount * 0.10);
    const solarCount = pCount - starfieldCount - pathsCount;
    
    let currentIdx = 0;

    // 1. Background Starfield (Material 4: Star)
    const starStart = currentIdx;
    for (let i = 0; i < starfieldCount; i++) {
        const i3 = i * 3;
        orb.roles[i] = 0; 
        const radius = 600 + Math.random() * 1600;
        const theta = Math.random() * Math.PI * 2, phi = Math.acos(2 * Math.random() - 1);
        orb.basePositions[i3] = radius * Math.sin(phi) * Math.cos(theta);
        orb.basePositions[i3+1] = radius * Math.sin(phi) * Math.sin(theta);
        orb.basePositions[i3+2] = radius * Math.cos(phi);
        orb.targetPositions[i3] = orb.basePositions[i3];
        orb.targetPositions[i3+1] = orb.basePositions[i3+1];
        orb.targetPositions[i3+2] = orb.basePositions[i3+2];
        orb.targetColors[i3] = 0.8; orb.targetColors[i3+1] = 0.8; orb.targetColors[i3+2] = 1.0;
        currentIdx++;
    }
    orb.setParticleRangeMaterial(starStart, currentIdx, 4);

    const radius = 45;

    const addVolumetricSphere = (count, radius, pos, baseColor, jitter = 1, mat = 1, type = null) => {
        const start = currentIdx;
        const colObj = new THREE.Color(baseColor);
        for (let i = 0; i < count; i++) {
            if (currentIdx >= pCount) return;
            const i3 = currentIdx * 3;
            orb.roles[currentIdx] = 2; 
            const r = radius * Math.pow(Math.random(), 0.5);
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.acos(2 * Math.random() - 1);
            
            orb.basePositions[i3] = pos.x + r * Math.sin(phi) * Math.cos(theta) + (Math.random()-0.5)*jitter;
            orb.basePositions[i3+1] = pos.y + r * Math.sin(phi) * Math.sin(theta) + (Math.random()-0.5)*jitter;
            orb.basePositions[i3+2] = pos.z + r * Math.cos(phi) + (Math.random()-0.5)*jitter;
            
            orb.targetPositions[i3] = orb.basePositions[i3];
            orb.targetPositions[i3+1] = orb.basePositions[i3+1];
            orb.targetPositions[i3+2] = orb.basePositions[i3+2];

            // Color Variation Logic
            let c = colObj;
            if (type === 'Sun') {
                const rand = Math.random();
                if (rand > 0.8) c = new THREE.Color(0xff3300); // Red-Hot
                else if (rand > 0.4) c = new THREE.Color(0xffaa00); // Orange
                else c = new THREE.Color(0xffcc33); // Yellow
            } else if (type === 'Earth') {
                c = Math.random() > 0.6 ? new THREE.Color(0x22aa33) : colObj; // Green vs Blue
            } else if (type === 'Mars') {
                c = Math.random() > 0.7 ? new THREE.Color(0x884422) : colObj; // Brown vs Red
            } else if (type === 'Jupiter') {
                c = Math.random() > 0.5 ? new THREE.Color(0xd99144) : new THREE.Color(0xffeedd); // Banding colors
            }
            
            orb.targetColors[i3] = c.r; orb.targetColors[i3+1] = c.g; orb.targetColors[i3+2] = c.b;
            currentIdx++;
        }
        orb.setParticleRangeMaterial(start, currentIdx, mat);
    };

    const addAtmosphericShell = (count, radius, pos, color) => {
        const start = currentIdx;
        const colObj = new THREE.Color(color);
        for (let i = 0; i < count; i++) {
            if (currentIdx >= pCount) return;
            const i3 = currentIdx * 3;
            orb.roles[currentIdx] = 2;
            const u = Math.random(), v = Math.random(), theta = 2*Math.PI*u, phi = Math.acos(2*v-1);
            const r = radius + Math.pow(Math.random(), 2.0) * 1.8;
            orb.basePositions[i3] = pos.x + r * Math.sin(phi) * Math.cos(theta);
            orb.basePositions[i3+1] = pos.y + r * Math.sin(phi) * Math.sin(theta);
            orb.basePositions[i3+2] = pos.z + r * Math.cos(phi);
            orb.targetPositions[i3] = orb.basePositions[i3];
            orb.targetPositions[i3+1] = orb.basePositions[i3+1];
            orb.targetPositions[i3+2] = orb.basePositions[i3+2];
            const lum = 0.3 + Math.random() * 0.4;
            orb.targetColors[i3] = colObj.r * lum; orb.targetColors[i3+1] = colObj.g * lum; orb.targetColors[i3+2] = colObj.b * lum;
            currentIdx++;
        }
        orb.setParticleRangeMaterial(start, currentIdx, 0); // GLOW
    };

    const addOrbitPath = (count, radius, color) => {
        const start = currentIdx;
        const colObj = new THREE.Color(color);
        for (let i = 0; i < count; i++) {
            if (currentIdx >= pCount) return;
            const i3 = currentIdx * 3;
            orb.roles[currentIdx] = 2;
            const theta = Math.random() * Math.PI * 2;
            const r = radius + (Math.random() - 0.5) * 1.5;
            orb.basePositions[i3] = r * Math.cos(theta);
            orb.basePositions[i3+1] = (Math.random() - 0.5) * 0.5;
            orb.basePositions[i3+2] = r * Math.sin(theta);
            orb.targetPositions[i3] = orb.basePositions[i3];
            orb.targetPositions[i3+1] = orb.basePositions[i3+1];
            orb.targetPositions[i3+2] = orb.basePositions[i3+2];
            const lum = 0.1 + Math.random() * 0.2;
            orb.targetColors[i3] = colObj.r * lum; orb.targetColors[i3+1] = colObj.g * lum; orb.targetColors[i3+2] = colObj.b * lum;
            currentIdx++;
        }
        orb.setParticleRangeMaterial(start, currentIdx, 0); // GLOW
    };

    const planets = [
        { name: "Sun", dist: 0, size: 45, color: 0xffcc33, budget: 0.30, isSun: true },
        { name: "Mercury", dist: 80, size: 3, color: 0xaaaaaa, budget: 0.03, speed: 1.6 },
        { name: "Venus", dist: 115, size: 6, color: 0xffddaa, budget: 0.06, speed: 1.2, atm: true },
        { name: "Earth", dist: 160, size: 7, color: 0x2288ff, budget: 0.08, speed: 1.0, atm: true },
        { name: "Mars", dist: 210, size: 5, color: 0xff6633, budget: 0.05, speed: 0.8, atm: true },
        { name: "Jupiter", dist: 330, size: 18, color: 0xeebb99, budget: 0.12, speed: 0.5, atm: true },
        { name: "Saturn", dist: 460, size: 16, color: 0xeeddaa, budget: 0.10, speed: 0.35, rings: true },
        { name: "Uranus", dist: 590, size: 10, color: 0x99ffff, budget: 0.07, speed: 0.25 },
        { name: "Neptune", dist: 710, size: 10, color: 0x4466ff, budget: 0.07, speed: 0.2 }
    ];

    const updaters = [];
    const pathBudgetPerPlanet = pathsCount / (planets.length - 1);

    planets.forEach(p => {
        if (p.name === "Sun") {
            const sunStart = currentIdx;
            addVolumetricSphere(solarCount * p.budget * 0.6, p.size, {x:0,y:0,z:0}, p.color, 4, 1, 'Sun');
            addAtmosphericShell(solarCount * p.budget * 0.4, p.size + 2, {x:0,y:0,z:0}, p.color);
            const sunEnd = currentIdx;
            updaters.push((time) => {
                const b = 1.0 + Math.sin(time * 1.5) * 0.05;
                for (let i = sunStart; i < sunEnd; i++) {
                    const i3 = i * 3;
                    orb.targetPositions[i3] = orb.basePositions[i3] * b;
                    orb.targetPositions[i3+1] = orb.basePositions[i3+1] * b;
                    orb.targetPositions[i3+2] = orb.basePositions[i3+2] * b;
                }
            });
        } else {
            addOrbitPath(pathBudgetPerPlanet, p.dist, p.color);
            const pStart = currentIdx;
            const angleOffset = Math.random() * Math.PI * 2;
            addVolumetricSphere(solarCount * p.budget * (p.atm ? 0.7 : 1.0), p.size, {x: p.dist, y: 0, z: 0}, p.color, 1, 1, p.name);
            if (p.atm) addAtmosphericShell(solarCount * p.budget * 0.3, p.size, {x: p.dist, y: 0, z: 0}, p.color);
            
            if (p.rings) {
                const rStart = currentIdx;
                const tilt = 0.4;
                const ringCol = new THREE.Color(p.color);
                for (let i = 0; i < solarCount * 0.12; i++) {
                    const i3 = currentIdx * 3;
                    orb.roles[currentIdx] = 2;
                    const r = p.size + 8 + Math.random() * 20;
                    const theta = Math.random() * Math.PI * 2;
                    const x = r * Math.cos(theta), z = r * Math.sin(theta);
                    orb.basePositions[i3] = p.dist + x;
                    orb.basePositions[i3+1] = z * Math.sin(tilt) + (Math.random()-0.5);
                    orb.basePositions[i3+2] = z * Math.cos(tilt);
                    orb.targetPositions[i3] = orb.basePositions[i3]; orb.targetPositions[i3+1] = orb.basePositions[i3+1]; orb.targetPositions[i3+2] = orb.basePositions[i3+2];
                    orb.targetColors[i3] = ringCol.r * 0.8; orb.targetColors[i3+1] = ringCol.g * 0.8; orb.targetColors[i3+2] = ringCol.b * 0.8;
                    currentIdx++;
                }
                orb.setParticleRangeMaterial(rStart, currentIdx, 3);
            }
            const pEnd = currentIdx;

            updaters.push((time) => {
                const angle = time * (p.speed || 1.0) * 0.4 + angleOffset;
                const cos = Math.cos(angle), sin = Math.sin(angle);
                for (let i = pStart; i < pEnd; i++) {
                    const i3 = i * 3;
                    const relX = orb.basePositions[i3] - p.dist; const relY = orb.basePositions[i3+1]; const relZ = orb.basePositions[i3+2];
                    orb.targetPositions[i3] = p.dist * cos + relX; orb.targetPositions[i3+1] = relY; orb.targetPositions[i3+2] = p.dist * sin + relZ;
                }
            });
        }
    });

    orb.visualState.updaters = updaters;
    orb.visualState.onUpdate = (t) => updaters.forEach(f => f(t));
    orb.setFOV(70);
    orb.visualState.navigation.targetZoom = 380;
};
