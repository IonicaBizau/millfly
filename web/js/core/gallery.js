import { TEMPLATES, GROUPS, register, defaults, design, boxParts } from './templates.js';
import { MORE } from './templates2.js';
import { THREE } from './templates3.js';
import { PICTURED } from './templates4.js';

if (!TEMPLATES.length) register(MORE.concat(PICTURED, THREE));
export { TEMPLATES, GROUPS, defaults, design, boxParts };
