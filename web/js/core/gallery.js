import { TEMPLATES, GROUPS, register, defaults, design, boxParts } from './templates.js';
import { MORE } from './templates2.js';

if (!TEMPLATES.length) register(MORE);
export { TEMPLATES, GROUPS, defaults, design, boxParts };
