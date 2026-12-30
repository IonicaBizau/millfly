// Machines, bits, materials, and starting speeds.
export const MACHINES = [
  // Published values for the standard 500 W spindle. All of them are replaced by what the controller reports once connected.
  { id: 'ttc6050', name: 'TwoTrees TTC6050', w: 600, h: 500, z: 100, maxX: 5000, maxY: 5000, maxZ: 1000, accel: 500, accelZ: 100, rpmMin: 4000, rpmMax: 12000, rigid: 0.85 },
  { id: 'ttc450', name: 'TwoTrees TTC450 / Pro', w: 460, h: 460, z: 80, maxX: 3000, maxY: 3000, maxZ: 1000, accel: 200, accelZ: 100, rpmMin: 4000, rpmMax: 12000, rigid: 0.75 },
  { id: '3018', name: '3018 (desktop)', w: 300, h: 180, z: 45, maxX: 1500, maxY: 1500, maxZ: 600, accel: 100, accelZ: 50, rpmMin: 1000, rpmMax: 10000, rigid: 0.45 },
  { id: 'big', name: 'Large belt or screw router', w: 750, h: 750, z: 75, maxX: 6000, maxY: 6000, maxZ: 1500, accel: 400, accelZ: 200, rpmMin: 10000, rpmMax: 24000, rigid: 1 },
];
export const TOOLS = [
  { id: 's25', name: '25 mm surfacing bit', kind: 'end', d: 25, flutes: 3, flute: 10 },
  { id: 't6', name: '6 mm end mill', kind: 'end', d: 6, flutes: 2, flute: 22 },
  { id: 't3175', name: '1/8" end mill', kind: 'end', d: 3.175, flutes: 2, flute: 17 },
  { id: 't2', name: '2 mm end mill', kind: 'end', d: 2, flutes: 2, flute: 8 },
  { id: 't1', name: '1 mm end mill', kind: 'end', d: 1, flutes: 2, flute: 4 },
  { id: 'b6', name: '6 mm ball nose', kind: 'ball', d: 6, flutes: 2, flute: 22 },
  { id: 'b3', name: '1/8" ball nose', kind: 'ball', d: 3.175, flutes: 2, flute: 15 },
  { id: 'v90', name: '90° V-bit', kind: 'v', d: 12.7, angle: 90, tip: 0, flutes: 2, flute: 6 },
  { id: 'v60', name: '60° V-bit', kind: 'v', d: 6.35, angle: 60, tip: 0, flutes: 2, flute: 5.5 },
  { id: 'v30', name: '30° engraver', kind: 'v', d: 3.175, angle: 30, tip: 0.1, flutes: 1, flute: 5 },
  { id: 'd3', name: '3 mm drill', kind: 'drill', d: 3, flutes: 2, flute: 25 },
];
// chip: tooth load relative to softwood; doc: depth per pass in bit diameters; rgb: preview colours (face, grain)
export const MATERIALS = [
  { id: 'pine', name: 'Softwood', chip: 1, doc: 0.55, plunge: 0.35, grain: 1, rgb: [[0.89, 0.73, 0.5], [0.74, 0.53, 0.3]] },
  { id: 'oak', name: 'Hardwood', chip: 0.75, doc: 0.4, plunge: 0.3, grain: 1, rgb: [[0.68, 0.47, 0.29], [0.45, 0.28, 0.16]] },
  { id: 'walnut', name: 'Walnut', chip: 0.75, doc: 0.4, plunge: 0.3, grain: 1, rgb: [[0.56, 0.39, 0.28], [0.36, 0.235, 0.165]] },
  { id: 'ply', name: 'Plywood', chip: 0.8, doc: 0.45, plunge: 0.3, grain: 2, rgb: [[0.87, 0.74, 0.55], [0.66, 0.47, 0.3]] },
  { id: 'mdf', name: 'MDF', chip: 1, doc: 0.5, plunge: 0.35, grain: 0, rgb: [[0.72, 0.58, 0.43], [0.66, 0.52, 0.38]] },
  { id: 'acrylic', name: 'Acrylic', chip: 0.9, doc: 0.3, plunge: 0.25, rpm: 0.75, grain: 0, rgb: [[0.55, 0.78, 0.87], [0.5, 0.74, 0.84]] },
  { id: 'hdpe', name: 'HDPE', chip: 1.2, doc: 0.5, plunge: 0.4, grain: 0, rgb: [[0.9, 0.91, 0.92], [0.87, 0.88, 0.9]] },
  { id: 'foam', name: 'Foam', chip: 1.8, doc: 1.5, plunge: 0.6, grain: 0, rgb: [[0.94, 0.72, 0.73], [0.92, 0.69, 0.7]] },
  { id: 'alu', name: 'Aluminium', chip: 0.3, doc: 0.07, plunge: 0.15, grain: 3, rgb: [[0.77, 0.79, 0.81], [0.71, 0.73, 0.75]] },
  { id: 'brass', name: 'Brass', chip: 0.25, doc: 0.05, plunge: 0.15, grain: 3, rgb: [[0.83, 0.69, 0.38], [0.77, 0.62, 0.32]] },
];
/** A material someone made: it cuts like one of the built-in ones until its own speeds are saved. */
export function fullMaterial(m) {
  const like = MATERIALS.find((q) => q.id === m.like) || MATERIALS[0], c = [1, 3, 5].map((i) => parseInt(m.color.slice(i, i + 2), 16) / 255);
  return { ...like, id: m.id, name: m.name, like: like.id, color: m.color, own: true, rgb: [c, c.map((v) => v * (like.grain ? 0.72 : 0.94))] };
}
/** A safe copy of a material from a file, or null when it is not usable. */
export function cleanMaterial(m) {
  if (!m || typeof m !== 'object' || typeof m.id !== 'string' || !/^[a-z0-9]{1,20}$/.test(m.id) || MATERIALS.some((q) => q.id === m.id) || typeof m.name !== 'string' || !m.name.trim()) return null;
  return { id: m.id, name: m.name.trim().slice(0, 40), like: MATERIALS.some((q) => q.id === m.like) ? m.like : 'pine', color: /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : '#c9a26b' };
}
export const KIND_NAMES = { end: 'End mill', ball: 'Ball nose', v: 'V-bit', drill: 'Drill' };

const nice = (v, s) => Math.max(s, Math.round(v / s) * s);
/** Starting speeds from tooth load; conservative for hobby machines. */
export function recommend(tool, mat, mc, type) {
  const soft = mat.doc >= 0.3, d = Math.min(tool.d, tool.kind === 'v' ? 5 : 8); // wide bits do not take thicker chips or deeper cuts
  let rpm = Math.min(mc.rpmMax, Math.max(mc.rpmMin, mc.rpmMax * (mat.rpm || 1)));
  if (tool.d > 16) rpm = Math.max(mc.rpmMin, Math.min(rpm, 16000)); // rim speed
  const tooth = (0.008 + 0.017 * d) * mat.chip * (0.5 + 0.5 * mc.rigid) * (type === 'finish3d' ? 1.2 : 1);
  let feed = rpm * (tool.flutes || 2) * tooth;
  const cap = Math.min(mc.maxX, mc.maxY) * 0.9;
  if (feed > cap) { rpm = Math.max(mc.rpmMin, rpm * (cap / feed)); feed = cap; } // slower spindle keeps real chips, avoids burning
  const doc = tool.kind === 'drill' ? d : d * mat.doc * mc.rigid * (tool.kind === 'v' && soft ? 1.3 : 1);
  if (type === 'surface') return { rpm: nice(rpm, 100), feed: nice(Math.min(feed, 3000), 10), plunge: nice(Math.min(feed * mat.plunge, mc.maxZ * 0.8), 10), doc: Math.min(doc, soft ? 0.5 : 0.1) };
  return { rpm: nice(rpm, 100), feed: nice(feed, 10), plunge: nice(Math.min(feed * mat.plunge, mc.maxZ * 0.8), 10), doc: Math.max(0.05, Math.round(doc * 20) / 20) };
}
