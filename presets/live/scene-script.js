function sceneScript(scene) {
  scene.background({
    type: 'radial',
    stops: [
      { color: '#4a4a5a', pos: 0 },
      { color: '#111118', pos: 100 }
    ]
  });

  scene.camera({ zoom: 120, rotation: { x: 0.2, y: -0.6 } });
  scene.optics({ fov: 65 });
  scene.particles({ density: 20000, size: 1.0, material: 1 });

  // Main body
  scene.sphere({ budget: 0.25, radius: 9, color: '#0044cc', offset: { x: 0, y: 0, z: 0 }, material: 2 });
  
  // Front body
  scene.sphere({ budget: 0.15, radius: 7, color: '#0055ff', offset: { x: -8, y: 2, z: 0 }, material: 2 });
  
  // Rear body
  scene.sphere({ budget: 0.15, radius: 8, color: '#0033aa', offset: { x: 9, y: 1, z: 0 }, material: 2 });

  // Cabin / Windows
  scene.sphere({ budget: 0.10, radius: 6, color: '#88bbff', offset: { x: 2, y: -6, z: 0 }, material: 5 });

  // Wheels (Black)
  scene.sphere({ budget: 0.06, radius: 4.5, color: '#111111', offset: { x: -7, y: 8, z: 6 }, material: 3 });
  scene.sphere({ budget: 0.06, radius: 4.5, color: '#111111', offset: { x: -7, y: 8, z: -6 }, material: 3 });
  scene.sphere({ budget: 0.06, radius: 4.5, color: '#111111', offset: { x: 8, y: 8, z: 6 }, material: 3 });
  scene.sphere({ budget: 0.06, radius: 4.5, color: '#111111', offset: { x: 8, y: 8, z: -6 }, material: 3 });

  // Headlights
  scene.sphere({ budget: 0.02, radius: 2, color: '#ffffff', offset: { x: -13, y: 2, z: 4 }, material: 0 });
  scene.sphere({ budget: 0.02, radius: 2, color: '#ffffff', offset: { x: -13, y: 2, z: -4 }, material: 0 });

  // Taillights
  scene.sphere({ budget: 0.02, radius: 2, color: '#ff1111', offset: { x: 15, y: 1, z: 4 }, material: 0 });
  scene.sphere({ budget: 0.02, radius: 2, color: '#ff1111', offset: { x: 15, y: 1, z: -4 }, material: 0 });
}

sceneScript.meta = {
  scriptVersion: '1.0.0',
  engineVersion: '4.2.0',
  sceneScriptApiVersion: '1.0.0',
  label: 'Live preset'
};

module.exports = sceneScript;
