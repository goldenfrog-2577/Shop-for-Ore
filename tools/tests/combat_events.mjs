import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { withColors } from './helpers/color_palette.mjs';

const directory = new URL('../../behavior_packs/main-addon-shop_for_ore/scripts/system/security/', import.meta.url);
const listeners = {};
const afterEvents = Object.fromEntries(['entityHurt', 'entityHitEntity', 'playerBreakBlock', 'playerLeave'].map(name => {
	listeners[name] = [];
	return [name, { subscribe(fn) { listeners[name].push(fn); } }];
}));
const flags = [];
function load(file, expose) {
	const source = fs.readFileSync(new URL(file, directory), 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
	return vm.runInNewContext(source + '\n' + expose, withColors({
		world: { afterEvents }, system: { runInterval() {} },
		flag: (_p, check) => flags.push(check), rollbackEnabled: () => true, isExempt: () => false
	}));
}
load('anticheat_checks.js', 'checkHit');
const opponentHp = load('cps.js', 'opponentHp');
const health = { currentValue: 8, effectiveMax: 12, setCurrentValue(n) { this.currentValue = n; } };
const attacker = { id: '1', name: 'Archer', typeId: 'minecraft:player', hasTag: () => true,
	getHeadLocation: () => ({ x: 0, y: 1.6, z: 0 }), getViewDirection: () => ({ x: 1, y: 0, z: 0 }) };
const victim = { id: '2', name: 'Target', typeId: 'minecraft:player', hasTag: () => true,
	location: { x: 2, y: 0, z: 0 }, getComponent: () => health };
function hit(cause) {
	for (const fn of listeners.entityHurt) fn({ hurtEntity: victim, damage: 8, damageSource: { cause, damagingEntity: attacker } });
}
hit('entityAttack');
assert.deepEqual(flags, []);
const online = new Map([[victim.name, victim]]);
assert.equal(opponentHp(attacker, online), '§a8');
victim.location.x = 12;
hit('projectile');
assert.deepEqual(flags, []);
assert.equal(health.currentValue, 8);
hit('entityAttack');
assert.deepEqual(flags, ['reach']);
assert.equal(health.currentValue, 12, 'rollback honors the actual maximum health');

// «Заговор огня» вне PvP-арены: цель тушится на следующем тике; на арене и без чар — не трогаем
{
	const hurtListeners = [], queued = [];
	const pvpSource = fs.readFileSync(new URL('../combat/pvp.js', directory), 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
	vm.runInNewContext(pvpSource, withColors({
		world: { beforeEvents: { itemUse: { subscribe() {} } }, afterEvents: {
			entityHurt: { subscribe: fn => hurtListeners.push(fn) }, playerLeave: { subscribe() {} } } },
		system: { run: fn => queued.push(fn), runInterval() {} }, run() {}, tell() {}
	}));
	const sword = enchants => ({ getComponent: () => ({ hasEnchantment: id => enchants.includes(id) }) });
	const player = (tags, item) => ({ typeId: 'minecraft:player', hasTag: t => tags.includes(t), selectedSlotIndex: 0,
		getComponent: () => ({ container: { getItem: () => item } }) });
	const target = () => ({ isValid: true, burning: true, extinguishFire() { this.burning = false; return true; } });
	const strike = (attacker, cause = 'entityAttack') => {
		const hurt = target();
		for (const fn of hurtListeners) fn({ hurtEntity: hurt, damageSource: { cause, damagingEntity: attacker } });
		while (queued.length) queued.shift()();
		return hurt.burning;
	};
	assert.equal(strike(player([], sword(['fire_aspect']))), false, 'outside the arena fire is extinguished');
	assert.equal(strike(player(['player:pvp'], sword(['fire_aspect']))), true, 'arena keeps fire aspect');
	assert.equal(strike(player([], sword(['sharpness']))), true);
	assert.equal(strike(player([], sword(['fire_aspect'])), 'projectile'), true, 'only melee hits');
}