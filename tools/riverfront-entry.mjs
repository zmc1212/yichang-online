import * as THREE from 'three';
import { addRiver } from '@river/river';
import { loadCity } from './riverfront-packet.mjs';

export async function prepareRiverfront(scene, renderer, camera, touch, bankClip, work) {
  const { city, sky, setLighting } = await loadCity(work, bankClip);
  performance.mark('yichang:riverfront-built');
  const noEffect = { value: 0 };
  city.traverse(object => object.layers.enable(1));
  for (const object of scene.children) if (object.isLight || object.name === '街区天空') object.layers.enable(1);
  const water = addRiver(scene, renderer, noEffect, noEffect, noEffect);
  const surface = scene.children.at(-1);
  surface.name = '长江夜航原站水面';
  let lastWidth = renderer.domElement.clientWidth, lastHeight = renderer.domElement.clientHeight;
  const reflectionScale = touch ? .38 : .49;
  water.resize(lastWidth, lastHeight, reflectionScale);
  surface.visible = false;
  try {
    // Prepare the same sized colour, depth and mip chain the first street-side
    // water capture will use. A 1x1 target leaves their allocation to that frame.
    await work.prepare(city, camera, scene, { extraTextures: [sky], targetVariants: [water.reflectionTarget] });
    await work.prepare(surface, camera, scene);
  } catch (error) {
    surface.removeFromParent();
    surface.geometry.dispose();
    surface.material.dispose();
    water.reflectionTarget.dispose();
    throw error;
  }
  city.visible = false;
  scene.add(city);
  const reflectedCamera = new THREE.PerspectiveCamera();
  const direction = new THREE.Vector3();
  let reflectedAt = -Infinity;

  function update(time, night, nearby, showWater) {
    city.visible = nearby;
    surface.visible = showWater;
    if (!nearby) return;
    setLighting(time, night);
    if (!surface.visible) return;
    const { clientWidth, clientHeight } = renderer.domElement;
    if (clientWidth !== lastWidth || clientHeight !== lastHeight) {
      lastWidth = clientWidth;
      lastHeight = clientHeight;
      water.resize(lastWidth, lastHeight, reflectionScale);
      reflectedAt = -Infinity;
    }
    water.driver.clock.value = time;
    water.driver.dusk.value = 1 - night;
    if (time - reflectedAt < work.reflectionInterval()) return;
    reflectedAt = time;
    camera.getWorldPosition(reflectedCamera.position);
    camera.getWorldQuaternion(reflectedCamera.quaternion);
    reflectedCamera.getWorldDirection(direction);
    if (direction.z < -.40) return;
    reflectedCamera.projectionMatrix.copy(camera.projectionMatrix);
    water.reflect(reflectedCamera, false, 1);
  }

  return { update, sky };
}
