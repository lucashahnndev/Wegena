module.exports = function(engine) {
  engine.visualState.updaters = [];
  engine.visualState.onUpdate = null;
  engine.visualState.env.rotationSpeed = 0;
  engine.visualState.env.rotation = 0;

  engine.setBackground({
    type: 'linear',
    angle: 180,
    stops: [
      { color: '#09111f', pos: 0 },
      { color: '#04070d', pos: 100 }
    ]
  });

  engine.setFOV(72);
  engine.visualState.navigation.targetZoom = 150;
  engine.setDensity(26000, false);
  engine.setParticleSize(0.9);
  engine.setParticleMaterial(0);
  engine.composeStarfield();
};
