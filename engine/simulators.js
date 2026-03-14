/**
 * Base Simulator Interface for Wegena Engine
 */
class BaseSimulator {
    constructor(engine) {
        this.engine = engine;
    }

    // Called once per frame
    update(time, delta) {}

    // Called when switching to this simulator
    activate() {}

    // Called when switching away from this simulator
    deactivate() {}

    // Synchronize data if needed
    sync(otherSimulator) {}
}

/**
 * CPUSimulator - Legacy CPU-based particle dynamics
 */
class CPUSimulator extends BaseSimulator {
    update(time, delta) {
        const { activeCount: pCount } = this.engine.config;
        const { positions, basePositions, targetPositions, colors, targetColors, roles } = this.engine;
        
        for (let i = 0; i < pCount; i++) {
            const i3 = i * 3, role = roles[i];
            let tx = targetPositions[i3], ty = targetPositions[i3+1], tz = targetPositions[i3+2];
            
            if (role === 0) {
                const bx = basePositions[i3], by = basePositions[i3+1], bz = basePositions[i3+2];
                tx = bx + Math.sin(time*0.2+i)*5;
                ty = by + Math.cos(time*0.15+i*0.5)*5;
                tz = bz + Math.sin(time*0.1+i*2)*5;
            } else if (role === 1) {
                const bx = basePositions[i3], by = basePositions[i3+1], bz = basePositions[i3+2];
                const angle = time * 0.2, cos = Math.cos(angle), sin = Math.sin(angle), rx = bx*cos + bz*sin, rz = -bx*sin + bz*cos, b=1 + Math.sin(time+i*0.1)*0.02;
                tx = rx*b; ty = by*b; tz = rz*b;
            }
            
            positions[i3] += (tx - positions[i3]) * 0.05;
            positions[i3+1] += (ty - positions[i3+1]) * 0.05;
            positions[i3+2] += (tz - positions[i3+2]) * 0.05;
            
            colors[i3] += (targetColors[i3] - colors[i3]) * 0.05;
            colors[i3+1] += (targetColors[i3+1] - colors[i3+1]) * 0.05;
            colors[i3+2] += (targetColors[i3+2] - colors[i3+2]) * 0.05;
        }
    }
}

/**
 * GPUSimulator - GPGPU-based particle simulation (Placeholder)
 * This will be expanded in Phase 3.
 */
class GPUSimulator extends BaseSimulator {
    constructor(engine) {
        super(engine);
        this.isGpuReady = false;
    }

    activate() {
        console.warn("[GPUSimulator] Activated. Running in bridge mode.");
    }

    update(time, delta) {
        // Fallback to CPU calculation for now until Shaders are ready
        // This ensures the toggle works visually without freezing the UI
        this.engine.simulators.cpu.update(time, delta);
    }
}
