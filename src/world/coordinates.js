import { railStart, railEnd, railZ, insidePassage } from './bank-crossing.js';
import { Matrix4, Plane, Vector3 } from 'three';

// The two site exports use the same longitude and latitude but different
// local metre grids. See prepare-district.py and bake-map.py in the source sites.
const eastScale = 95680 / (111320 * Math.cos(30.6957 * Math.PI / 180));
const southScale = 110860 / 110852;
const eastOrigin = (111.2814 - 111.27095) * 95680;
const northOrigin = (30.6957 - 30.70334) * 110860;
const c = .66, s = .7513;
const rx0 = c * eastOrigin - s * northOrigin;
const rz0 = -s * eastOrigin - c * northOrigin;
export const riverDatum = -11.31;
export const seamZ = riverX => 25.81 - .095 * (riverX - 1213);

export function insidePlayArea(rx, rz, margin = 0) {
  if (insidePassage(rx,rz,margin)) return true;
  if (rx >= railStart - margin && rx <= railEnd + margin && rz >= railZ(rx) - 8 - margin &&
      rz <= railZ(rx) + margin) return true;
  return rx >= 1171 - margin && rx <= 1281 + margin && rz >= -153 - margin;
}

// River-facing ends of the flanking detailed facades in Erma's -2_0-2 and
// -2_0-3 exports, measured in river metres. The avenue retains its ground mesh.
export function riverEntranceZ(x) {
  const betweenFacades = Math.min(1, Math.max(0, (x - 1201.32) / (1227.73 - 1201.32)));
  return -16.19 + betweenFacades * (-19.05 + 16.19);
}

export const streetToRiver = new Matrix4().set(
  c * eastScale, 0, s * southScale, rx0,
  0, 1, 0, -riverDatum,
  -s * eastScale, 0, c * southScale, rz0,
  0, 0, 0, 1,
);
export const riverToWorld = streetToRiver.clone().invert();

export function riverPoint(x, z) {
  return [c * eastScale * x + s * southScale * z + rx0, -s * eastScale * x + c * southScale * z + rz0];
}

export function worldPoint(rx, rz) {
  const { x, z } = new Vector3(rx, 0, rz).applyMatrix4(riverToWorld);
  return [x, z];
}

export const streetClip = new Plane(new Vector3(-.095, 0, -1), seamZ(0)).normalize();
