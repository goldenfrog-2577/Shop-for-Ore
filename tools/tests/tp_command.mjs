// !tp: к игроку, игрока к игроку (ники с пробелами), координаты с измерением, отказы для тюрьмы/заморозки
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
import { withColors } from './helpers/color_palette.mjs';
const bp = new URL('../../behavior_packs/main-addon-shop_for_ore/', import.meta.url);
const load = p => fs.readFileSync(new URL(p, bp), 'utf8').replace(/^import [\s\S]*?;\r?\n/gm, '').replace(/\bexport (?=(?:async )?function|const)/g, '');
const mk = (name, tags = []) => { const t = new Set(tags); return { name, hasTag: x => t.has(x), tags: t }; };
const me = mk('Mod'), alice = mk('Alice Smith'), bob = mk('Bob'), frozen = mk('Ice', ['state:frozen']);
const people = [me, alice, bob, frozen], told = [], commands = [];
let locked = new Set();
const ctx = withColors({
	tell: (p, key, ...args) => told.push([key, ...args]), run: (p, c) => commands.push(c),
	findPlayer: n => people.find(p => p.name.toLowerCase() === n.toLowerCase()),
	isJailed: p => p.tags.has('jailed'), tellJailed: () => told.push(['jailed']),
	canTeleport: (who) => !locked.has(who.name) || (told.push(['game']), false),
	world: { getPlayers: () => people.values() }, system: { run: fn => fn(), runTimeout() {}, runInterval() {} }
});
vm.runInNewContext(load('scripts/chat/commands/ranks/moderator.js') + '\nglobalThis.mod = MODERATION_COMMANDS;', ctx);
const tp = (...args) => { told.length = 0; commands.length = 0; ctx.mod.tp(me, args); return [commands.at(-1), told.at(-1)]; };

assert.deepEqual(tp('Bob'), ['tp @s "Bob"', ['chat.cmd.tp.to', 'Bob']]);
assert.deepEqual(tp('Alice', 'Smith'), ['tp @s "Alice Smith"', ['chat.cmd.tp.to', 'Alice Smith']], 'a name with a space is still one player');
assert.deepEqual(tp('Alice', 'Smith', 'Bob'), ['tp "Alice Smith" "Bob"', ['chat.cmd.tp.other', 'Alice Smith', 'Bob']]);
assert.deepEqual(tp('Bob', 'Alice', 'Smith'), ['tp "Bob" "Alice Smith"', ['chat.cmd.tp.other', 'Bob', 'Alice Smith']]);
assert.deepEqual(tp('1', '64', '-5'), ['tp @s 1 64 -5', ['chat.cmd.tp.coords', '1 64 -5']]);
assert.deepEqual(tp('~', '~5', '~', 'Nether'), ['execute in nether run tp @s ~ ~5 ~', ['chat.cmd.tp.coords', '~ ~5 ~ (nether)']]);
assert.equal(tp('0', '70', '0', 'end')[0], 'execute in the_end run tp @s 0 70 0');
assert.deepEqual(tp('0', '70', '0', 'moon'), [undefined, ['chat.cmd.tp.use']]);
assert.deepEqual(tp('Ice', 'Bob'), [undefined, ['chat.cmd.tp.error.locked', 'Ice']]);
assert.deepEqual(tp('Bob', 'Bob'), [undefined, ['chat.cmd.error.self']]);
assert.deepEqual(tp('Nobody'), [undefined, ['chat.cmd.error.offline', 'Nobody']]);
locked = new Set(['Bob']);
assert.deepEqual(tp('Bob', 'Alice', 'Smith'), [undefined, ['game']], 'a player in a minigame is not moved');
console.log('PASS: !tp to a player, player to player (names with spaces), coordinates with a dimension and refusals.');