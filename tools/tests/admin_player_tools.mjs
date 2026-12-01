// Меню админа → Игроки: эффекты, снятие эффектов, зачарования, слоты (с инвентарём) и очистка инвентаря — только администратору
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
import { withColors } from './helpers/color_palette.mjs';
const bp = new URL('../../behavior_packs/main-addon-shop_for_ore/', import.meta.url);
const source = fs.readFileSync(new URL('scripts/menu/admin/admin_menu.js', bp), 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/\bexport (?=(?:async )?function|const)/g, '');
const mk = (name, role, extra = []) => { const tags = new Set(extra); return { name, role, tags, hasTag: t => tags.has(t), addTag: t => tags.add(t), removeTag: t => tags.delete(t) }; };
const admin = mk('Admin', 'admin'), moder = mk('Moder', 'moder'), alice = mk('Alice', 'player', ['state:invis']);
let online = [admin, moder, alice], menu, form, submit, confirmed, enchantTarget;
const told = [], commands = [];
const ROLES = ['player', 'helper', 'moder', 'admin', 'owner'];
const ctx = withColors({
	world: { beforeEvents: { itemUse: { subscribe() {} } }, getPlayers: () => online.values() },
	getRole: p => p.role, hasRole: (p, r) => ROLES.indexOf(p.role) >= ROLES.indexOf(r), findPlayer: n => online.find(p => p.name === n),
	isVip: () => false, getScore: () => 0, getWarns: () => 0, muteMinutesLeft: () => 0, playtimeText: () => '', isJailed: () => false,
	backButton: run => ({ text: 'back', run }), showMenu: (p, t, b, items) => { menu = items; },
	modal: title => { form = { title, fields: [] }; const f = { dropdown: (l, o) => (form.fields.push(o), f), slider: () => f, textField: () => f, toggle: () => f }; return f; },
	showModal: (p, f, s) => { submit = s; },
	confirm: (p, t, body, yes) => { confirmed = { body, yes }; },
	run: (who, cmd) => { commands.push([who.name, cmd]); return Promise.resolve({}); },
	tell: (p, key, ...args) => told.push([key, ...args]),
	adminEnchantMenu: (p, back, target) => { enchantTarget = target; },
	parseItemFields: (id, count, data) => ({ id, count: Number(count), data: Number(data) }),
	rememberBotItem() { throw new Error('players are not remembered as bot items'); },
	getBot: () => undefined, getBotName: () => 'Bot', WARN_TITLE: 'warn'
});
vm.runInNewContext(source + '\nglobalThis.api = { playerActions };', ctx);
const press = label => { const item = menu.find(i => i.text === label); assert.ok(item, 'missing ' + label); item.run(); };
const ADMIN_ONLY = ['%admin.main.button.effects', '%admin.bot.button.clear_effects', '%admin.tools.button.enchant', '%admin.bot.button.slots', '%admin.players.button.clear_inventory'];

ctx.api.playerActions(moder, alice);
for (const label of ADMIN_ONLY) assert.ok(!menu.some(i => i.text === label), 'moderator must not see ' + label);

ctx.api.playerActions(admin, alice);
press('%admin.main.button.effects');
assert.equal(form.title, '%admin.players.effects.title');
submit([0, 1, 1, true]);
assert.match(commands.at(-1)[1], /^effect @s \w+ 60 1 true$/); assert.equal(commands.at(-1)[0], 'Alice');
assert.equal(told.at(-1)[0], 'chat.admin.player.effect.added');

press('%admin.bot.button.clear_effects');
assert.deepEqual(commands.at(-1), ['Alice', 'effect @s clear']); assert.ok(!alice.hasTag('state:invis'));
assert.deepEqual(told.at(-1), ['chat.admin.player.effect.cleared', 'Alice']);

press('%admin.tools.button.enchant');
assert.equal(enchantTarget, alice);

press('%admin.bot.button.slots');
assert.equal(form.title, '%admin.players.slots.title');
const labels = form.fields[0];
assert.equal(labels.length, 14 + 27);
const inv = labels.indexOf('%admin.slots.inventory 1');
submit([inv, 'minecraft:apple', '3', '0', false]);
assert.deepEqual(commands.at(-1), ['Admin', 'replaceitem entity "Alice" slot.inventory 0 minecraft:apple 3 0']);
await Promise.resolve();
assert.deepEqual(told.at(-1), ['chat.admin.player.slots.set', 'Alice', 'minecraft:apple']);

press('%admin.players.button.clear_inventory');
assert.equal(confirmed.body, '%admin.players.clear_inventory.body');
confirmed.yes();
assert.deepEqual(commands.at(-1), ['Admin', 'clear "Alice"']);
assert.deepEqual(told.at(-1), ['chat.admin.player.inventory.cleared', 'Alice']);

// Игрок вышел, пока была открыта форма — ничего не выполняется
const before = commands.length;
press('%admin.main.button.effects'); online = [admin, moder]; submit([0, 1, 1, true]);
assert.equal(commands.length, before); assert.deepEqual(told.at(-1), ['chat.cmd.error.offline', 'Alice']);
console.log('PASS: admin player tools — effects, clear effects, enchant target, inventory slots, clear inventory; moderators do not see them.');