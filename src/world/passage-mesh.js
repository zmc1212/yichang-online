import { BufferGeometry, Float32BufferAttribute } from 'three';
import { passageFaces } from './bank-crossing.js';

export function passageMesh(topAt) {
  const positions = [], uv = [], colors = [], indices = [];
  passageFaces(topAt, (a,b,c,d) => {
    const first = positions.length / 3;
    const riser = a[2] === b[2] && a[0] === b[0];
    const shade = riser ? [.48,.43,.43,.48] : [.79,1,1,.79];
    for (const [i,[x,y,z]] of [a,b,c,d].entries()) {
      colors.push(shade[i],shade[i],shade[i]);
      positions.push(x,y,z);
      uv.push(x*.36,(z+y)*.36);
    }
    indices.push(first,first+1,first+2,first,first+2,first+3);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new Float32BufferAttribute(colors,3));
  geometry.setAttribute('uv',new Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
