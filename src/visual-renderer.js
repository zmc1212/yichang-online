import { WebGLRenderer as ThreeRenderer } from './three.module.min.js';

export * from './three.module.min.js';

function scenePixelRatio(requested, width, height, touch) {
  // Respect devices and browser tests that request fewer than one device pixel.
  if (requested < 1) return requested;
  const budget = touch ? 900_000 : 4_100_000;
  const affordable = Math.sqrt(budget / Math.max(1, width * height));
  return Math.max(requested, Math.min(touch ? 1.45 : 2, affordable));
}

export class WebGLRenderer extends ThreeRenderer {
  constructor(options = {}) {
    const canvas = options.canvas;
    const game = canvas?.id === 'scene';
    const touch = game && matchMedia('(pointer: coarse), (max-width: 580px)').matches;
    const antialias = options.antialias || (touch && devicePixelRatio >= 1 && (navigator.deviceMemory ?? 4) >= 4);
    super({ ...options, antialias });
    if (!game) return;

    const setRatio = this.setPixelRatio.bind(this);
    const dispose = this.dispose.bind(this);
    let requested = 1;
    const fit = () => {
      const ratio = scenePixelRatio(requested, canvas.clientWidth, canvas.clientHeight, touch);
      if (this.getPixelRatio() !== ratio) setRatio(ratio);
    };

    this.setPixelRatio = value => {
      if (value === undefined) return;
      requested = value;
      fit();
    };
    window.addEventListener('resize', fit);
    this.dispose = () => {
      window.removeEventListener('resize', fit);
      dispose();
    };
  }
}
