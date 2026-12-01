import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../../../behavior_packs/main-addon-shop_for_ore/scripts/utils.js', import.meta.url), 'utf8');
const block = source.match(/export const loc_colors = Object\.freeze\(\{([\s\S]*?)\n\}\);/)[1];

export const loc_colors = Object.freeze(Object.fromEntries(
	[...block.matchAll(/^\s*([a-z_]+): "([^"]+)"/gm)].map(([, name, value]) => [name, value])
));
const colorsByCode = Object.freeze(Object.fromEntries(Object.values(loc_colors).map(color => [color.slice(1), color])));
export const locColor = code => Object.prototype.hasOwnProperty.call(colorsByCode, code) ? colorsByCode[code] : undefined;

export function withColors(context) {
	context.loc_colors = loc_colors;
	context.locColor = locColor;
	return context;
}

export function readCommands() {
	const source = fs.readFileSync(new URL('../../../behavior_packs/main-addon-shop_for_ore/scripts/utils.js', import.meta.url), 'utf8');
	const start = source.indexOf('export const commandsList =');
	const end = source.indexOf('\n];', start) + 3;
	if (start < 0 || end < 3) throw new Error('Unable to locate commandsList');
	const context = withColors({});
	vm.runInNewContext(source.slice(start, end).replace('export const commandsList =', 'globalThis.commandsList ='), context);
	return context.commandsList;
}
