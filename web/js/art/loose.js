// Drawings that fall into several pieces when they are cut out around their shape. Checked by tests/clipart.test.js.
const BY = {
  'Animals': 'Paw|Dog bone and paw',
  'Sky and seasons': 'Moon and stars|Rain cloud|Autumn leaves',
  'Music, sport and signs': 'Recycling',
  'Fantasy and stories': 'Magic wand',
  'Science and school': 'Microscope',
  'Public signs': 'Baby changing|Wi-Fi|Shower|Wash hands|Stairs',
  'Mandalas': 'Mandala 1',
  'Geometric patterns': 'Overlapping circles|Arrow pattern',
  'Crosses': 'Heart cross',
  'Rosettes': 'Sun and moons|Quilted star',
  'Stars and symbols': 'Star cluster|Triple moon|Cogs',
};
export const LOOSE = new Set(Object.entries(BY).flatMap(([g, l]) => l.split('|').map((n) => `${g}/${n}`)));
