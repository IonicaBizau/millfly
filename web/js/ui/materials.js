// Make or change a material of your own.
import { S, settings, saveMaterial, deleteMaterial, setMaterial, matById } from '../state.js';
import { MATERIALS } from '../core/library.js';
import { h, pick, dialog, toast } from './dom.js';

const hex = (rgb) => '#' + rgb.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
/** id: the material to change, or nothing for a new one. done(id) runs after saving. */
export function materialDialog(id, done = () => {}) {
  const now = settings.materials.find((m) => m.id === id), base = matById(S.doc.stock.mat), v = now ? { ...now } : { name: '', like: base.like || base.id, color: hex(base.rgb[0]) };
  let picked = !!now;
  const name = h('input', { type: 'text', value: v.name, maxLength: 40, id: 'matname', autocomplete: 'off', placeholder: 'Beech, 18 mm birch, Corian…', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); if (save() !== false) d.close(); } } });
  const color = h('input', { type: 'color', value: v.color, id: 'matcolor', oninput: () => { v.color = color.value; picked = true; } });
  const save = () => {
    v.name = name.value.trim(); if (!v.name) { toast('Give the material a name', 'bad'); name.focus(); return false; }
    if ([...MATERIALS, ...settings.materials].some((m) => m.id !== v.id && m.name.toLowerCase() === v.name.toLowerCase())) { toast(`You already have a material named ${v.name}`, 'bad'); name.focus(); return false; }
    done(saveMaterial(v)); return true;
  };
  const drop = () => { const n = settings.tools.filter((t) => (t.cuts || {})[now.id]).length; dialog('Delete this material?', h('p', null, `${now.name} is removed from the list${n ? `, with the speeds saved for ${n} bit${n === 1 ? '' : 's'}` : ''}. ${S.doc.stock.mat === now.id ? `This project changes to ${matById(now.like).name.toLowerCase()}.` : ''}`), [['Cancel', null], ['Delete', () => { deleteMaterial(now.id); d.close(); }, 'primary']]); return false; };
  const d = dialog(now ? 'Change material' : 'New material', h('div.matform', null, h('div.txt', null, h('label', { htmlFor: 'matname' }, 'Name'), name),
    pick('Cuts like', MATERIALS.map((m) => [m.id, m.name]), v.like, (q) => { v.like = q; if (!picked) { v.color = hex(matById(q).rgb[0]); color.value = v.color; } }), h('div.txt', null, h('label', { htmlFor: 'matcolor' }, 'Colour'), color),
    h('p.note', null, 'Millfly starts with the speeds of the material it cuts like. What you change in a toolpath is then remembered for each bit.')),
  [now && ['Delete', drop], ['Cancel', null], [now ? 'Save' : 'Add material', save, 'primary']].filter(Boolean));
  name.focus(); return d;
}
export const NEW = ' new';
/** Choose a material for the open project. */
export function useMaterial(id) { const own = setMaterial(id); if (own) toast(`Speeds changed to those for ${matById(id).name}`); }
