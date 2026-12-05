// Upper edge of the footway digitised on the 2025-03-26 orthophoto, in river metres.
const railStations = [[1248, 94.8], [1260, 93.4], [1280, 91.5], [1300, 89.1],
  [1320, 86.7], [1340, 84.0], [1360, 81.1], [1370, 79.6], [1390, 75.6], [1410, 72.1],
  [1430, 68.3], [1450, 63.1], [1465, 59.3], [1485, 54.7]];
export const railStart = 1259;
export const railEnd = 1465;
// End posts are separately visible on both sides of the transverse opening.
export const railRuns = [[railStart, 1368.5], [1388.2, railEnd]];
export const railSections = railRuns.map(([start,end]) => {
  const bays = Math.round((end-start)/3.3);
  return Array.from({length:bays+1}, (_,i) => start+(end-start)*i/bays);
});
export const bankEntryX = 1267;
export const passageBookmarkX = 1366;
export const bankEndX = 1459;
export const walkWidth = 3.25;
export const lampStations = [1291.8, 1327, 1362.2, 1397.4, 1432.6, 1467.8]; // 95 + n * 35.2, existing park fixtures.

export function railZ(x) {
  for (let i = 1; i < railStations.length; i++) {
    const [end, z] = railStations[i];
    if (x > end) continue;
    const [from, start] = railStations[i - 1];
    return start + (z - start) * Math.max(0, (x - from) / (end - from));
  }
  return railStations.at(-1)[1];
}

// Fade to the river model's broader shoreline outside the photographed section.
export function registeredPark(x, original) {
  const weight = Math.max(0, Math.min(1, (x - 1228) / 20, (1485 - x) / 20));
  return original + (railZ(x) - 4.25 - original) * weight;
}

export const walkCentre = x => railZ(x) - 1.9;
export const onBankPaving = (x, z) => x >= railStart && x <= railEnd &&
  z >= railZ(x) - walkWidth && z <= railZ(x) + .06;
export const pavingLevel = original => Math.max(9.209, original) + .026;

// Shore-parallel offsets of the photographed intermediate and lower walks.
// Native bank-section elevations supply the vertical datum.
const surveyedOffsets = [.35, 13.1, 13.55, 30.6, 34, 41.4, 45.8, 53.2, 57.6];
export function passageSection(x, index, originalZ) {
  const weight = Math.max(0, Math.min(1, (x-1347)/19, (1425-x)/20));
  return originalZ + (railZ(x)+surveyedOffsets[index]-originalZ)*weight;
}

const midStart = 30.6, midEnd = 34, lowStart = 57.6, lowEnd = 60.8;
const midY = 4.55, lowY = 1.74;
export const passageCentre = d => 1378.35 + d*.199;
const flights = [
  {from:1.85, to:midStart, upper:true, count:32, half:5.75},
  {from:midEnd, to:lowStart, upper:false, count:18, half:2.95},
];

export function insidePassage(x,z,margin=0) {
  if (x<1366-margin || x>1406+margin) return false;
  const d=z-railZ(x), side=Math.abs(x-passageCentre(d));
  if (d < -0.35-margin || d > lowEnd+margin) return false;
  if ((d >= midStart-margin && d <= midEnd+margin) ||
      (d >= lowStart-margin && d <= lowEnd+margin)) return side <= 12+margin;
  return side <= (d < midStart ? flights[0].half : flights[1].half)+margin;
}

export function passageHeight(x,z,top) {
  const d = z-railZ(x);
  if (!insidePassage(x,z)) return null;
  if (d >= lowStart) return lowY;
  if (d >= midStart && d <= midEnd) return midY;
  const f = flights[d < midStart ? 0 : 1];
  const fraction = Math.max(0, Math.floor((d-f.from)/(f.to-f.from)*f.count))/f.count;
  const high = f.upper ? top : midY, low = f.upper ? midY : lowY;
  return high + (low-high)*fraction;
}

// Share every tread, riser and landing between the detailed and cold-start meshes.
export function passageFaces(topAt, emit) {
  const point = (d,side,level) => {
    const x=passageCentre(d)+side;
    return [x,level(x),railZ(x)+d];
  };
  function face(a,b,half,high,low) {
    emit(point(a,-half,high),point(b,-half,low),point(b,half,low),point(a,half,high));
  }
  face(0,flights[0].from,flights[0].half,topAt,topAt);
  for (const f of flights) {
    const heightAt = fraction => x => {
      const high=f.upper ? topAt(x) : midY, low=f.upper ? midY : lowY;
      return high+(low-high)*fraction;
    };
    for (let i=0;i<f.count;i++) {
      const a=f.from+(f.to-f.from)*i/f.count, b=f.from+(f.to-f.from)*(i+1)/f.count;
      const high=heightAt(i/f.count), next=heightAt((i+1)/f.count);
      face(a,b,f.half,high,high);
      face(b,b,f.half,high,next);
    }
  }
  face(midStart,midEnd,12,()=>midY,()=>midY);
  face(lowStart,lowEnd,12,()=>lowY,()=>lowY);
}
