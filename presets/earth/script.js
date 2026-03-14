window.AtlasPresets = window.AtlasPresets || {};
window.AtlasPresets.generateEarth = function(orb) {
    const pCount = orb.config.activeCount;
    // Budget: 15% Stars, 35% Oceans, 30% Continents, 20% Atmosphere (Increased for haze)
    const starfieldCount = Math.floor(pCount * 0.15);
    const oceanCount = Math.floor(pCount * 0.35);
    const atmosphereCount = Math.floor(pCount * 0.20);
    const continentCount = pCount - starfieldCount - oceanCount - atmosphereCount;
    
    let currentIdx = 0;

    // 1. Starfield Background (Material 4: Star)
    const starStart = currentIdx;
    for (let i = 0; i < starfieldCount; i++) {
        const i3 = i * 3;
        orb.roles[i] = 0; 
        const radius = 600 + Math.random() * 1400;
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

    // 2. Load World Map and Process Layers
    const mapImg = new Image();
    mapImg.src = '/assets/world_map.png';
    mapImg.onload = () => {
        console.log("Realistic Earth: Processing Volumetric Layers...");
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        canvas.width = 1024; canvas.height = 512;
        ctx.drawImage(mapImg, 0, 0, 1024, 512);
        const data = ctx.getImageData(0, 0, 1024, 512).data;
        
        const continentPoints = [];
        const oceanPoints = [];

        for (let y = 0; y < 512; y += 2) {
            for (let x = 0; x < 1024; x += 2) {
                const idx = (y * 1024 + x) * 4;
                const lon = (x / 1024) * Math.PI * 2 - Math.PI;
                const lat = (1 - y / 512) * Math.PI - Math.PI / 2;
                if (data[idx] > 128) continentPoints.push({ lon, lat });
                else oceanPoints.push({ lon, lat });
            }
        }

        // 2a. Ocean Layer (Material 1: Solid)
        const oceanStart = currentIdx;
        for (let i = 0; i < oceanCount; i++) {
            if (currentIdx >= pCount) break;
            const i3 = currentIdx * 3;
            orb.roles[currentIdx] = 1; 
            const p = oceanPoints[Math.floor(Math.random() * oceanPoints.length)];
            const r = radius;
            orb.basePositions[i3] = r * Math.cos(p.lat) * Math.cos(p.lon);
            orb.basePositions[i3+1] = r * Math.sin(p.lat);
            orb.basePositions[i3+2] = r * Math.cos(p.lat) * Math.sin(p.lon);
            orb.targetPositions[i3] = orb.basePositions[i3];
            orb.targetPositions[i3+1] = orb.basePositions[i3+1];
            orb.targetPositions[i3+2] = orb.basePositions[i3+2];
            orb.targetColors[i3] = 0.05; orb.targetColors[i3+1] = 0.15; orb.targetColors[i3+2] = 0.6;
            currentIdx++;
        }
        orb.setParticleRangeMaterial(oceanStart, currentIdx, 1);

        // 3. Continent Layer (Material 1: Solid)
        const contStart = currentIdx;
        const contRadius = radius + 0.6; 
        for (let i = 0; i < continentCount; i++) {
            if (currentIdx >= pCount) break;
            const i3 = currentIdx * 3;
            orb.roles[currentIdx] = 1;
            const p = continentPoints[Math.floor(Math.random() * continentPoints.length)];
            const r = contRadius + (Math.random() - 0.5) * 0.2;
            orb.basePositions[i3] = r * Math.cos(p.lat) * Math.cos(p.lon);
            orb.basePositions[i3+1] = r * Math.sin(p.lat);
            orb.basePositions[i3+2] = r * Math.cos(p.lat) * Math.sin(p.lon);
            orb.targetPositions[i3] = orb.basePositions[i3];
            orb.targetPositions[i3+1] = orb.basePositions[i3+1];
            orb.targetPositions[i3+2] = orb.basePositions[i3+2];
            const rand = Math.random();
            if (rand > 0.85) { // Mountain
                orb.targetColors[i3] = 0.65; orb.targetColors[i3+1] = 0.55; orb.targetColors[i3+2] = 0.4;
            } else { // Land
                orb.targetColors[i3] = 0.15; orb.targetColors[i3+1] = 0.5 + Math.random()*0.2; orb.targetColors[i3+2] = 0.2;
            }
            currentIdx++;
        }
        orb.setParticleRangeMaterial(contStart, currentIdx, 1);

        // 4. Atmosphere (Material 0: Glow) - VOLUMETRIC HAZE
        const atmStart = currentIdx;
        const minAtmRadius = radius + 0.5; // Start just above ground
        const maxAtmRadius = radius + 1.8; // Reduced from 4.5
        for (let i = 0; i < atmosphereCount; i++) {
            if (currentIdx >= pCount) break;
            const i3 = currentIdx * 3;
            orb.roles[currentIdx] = 1;
            const u = Math.random(), v = Math.random(), theta = 2*Math.PI*u, phi = Math.acos(2*v-1);
            
            // Volumetric Distribution: higher density closer to surface
            const r = minAtmRadius + Math.pow(Math.random(), 2.0) * (maxAtmRadius - minAtmRadius);
            
            orb.basePositions[i3] = r * Math.sin(phi) * Math.cos(theta);
            orb.basePositions[i3+1] = r * Math.sin(phi) * Math.sin(theta);
            orb.basePositions[i3+2] = r * Math.cos(phi);
            orb.targetPositions[i3] = orb.basePositions[i3];
            orb.targetPositions[i3+1] = orb.basePositions[i3+1];
            orb.targetPositions[i3+2] = orb.basePositions[i3+2];
            
            // Subtle, light transparent blue
            const lum = 0.4 + Math.random() * 0.4;
            orb.targetColors[i3] = 0.05 * lum; 
            orb.targetColors[i3+1] = 0.4 * lum; 
            orb.targetColors[i3+2] = 1.0 * lum;
            currentIdx++;
        }
        orb.setParticleRangeMaterial(atmStart, currentIdx, 0);
        console.log("Realistic Earth: Volumetric Haze Implemented");
    };

    orb.setFOV(60);
    orb.visualState.navigation.targetZoom = 140;
    orb.visualState.navigation.targetRotation.x = 0.2;
};
