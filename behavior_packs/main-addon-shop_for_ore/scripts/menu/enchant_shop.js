// --- Магазин → Зачарования ---
// Один экран выбора: кирка уровня и каждый подходящий предмет инвентаря (меч, лук, броня).
// Меню открывается предметом server:menu, поэтому «в руке» всегда само меню: предмет выбирается из инвентаря.
// Надетая броня в 1.19.50 скриптам недоступна — её надо снять в инвентарь.
// Предметы: покупка повышает уровень одного зачарования на 1 (до ванильного максимума — чтобы античит
// не посчитал предмет читерским). Цена уровня = базовая цена × новый уровень.
// Кирка уровня: «Эффективность» и «Удача» хранятся в табло и накладываются в timers/ticks_20; покупка —
// функции shop/enchants/*, цены и максимумы — там же (здесь только для показа).

import { EnchantmentTypes } from '@minecraft/server';
import { getScore, shopBalance, metricNumbers, run, tell, loc_colors } from '../utils.js';
import { showMenu, backButton } from './common/forms.js';

// id — идентификатор зачарования, name — ванильный ключ перевода (переводится на языке игрока)
export const ITEM_ENCHANTS = [
	{ id: 'sharpness', name: 'enchantment.damage.all', max: 5, price: 5000 },
	{ id: 'fire_aspect', name: 'enchantment.fire', max: 2, price: 8000 },
	{ id: 'knockback', name: 'enchantment.knockback', max: 2, price: 4000 },
	{ id: 'protection', name: 'enchantment.protect.all', max: 4, price: 5000 },
	{ id: 'thorns', name: 'enchantment.thorns', max: 3, price: 6000 },
	{ id: 'feather_falling', name: 'enchantment.protect.fall', max: 4, price: 3000 },
	{ id: 'power', name: 'enchantment.arrowDamage', max: 5, price: 4000 },
	{ id: 'punch', name: 'enchantment.arrowKnockback', max: 2, price: 4000 },
	{ id: 'infinity', name: 'enchantment.arrowInfinite', max: 1, price: 30000 },
	// Трезубец (с «Громовержцем» попадание в игрока бьёт молнией — system/combat/trident.js) и арбалет.
	// Несовместимые (тягун с верностью и громовержцем, тройной выстрел с пронзанием) отсекает canAddEnchantment
	{ id: 'loyalty', name: 'enchantment.tridentLoyalty', max: 3, price: 6000 },
	{ id: 'impaling', name: 'enchantment.tridentImpaling', max: 5, price: 5000 },
	{ id: 'riptide', name: 'enchantment.tridentRiptide', max: 3, price: 6000 },
	{ id: 'channeling', name: 'enchantment.tridentChanneling', max: 1, price: 50000 },
	{ id: 'multishot', name: 'enchantment.crossbowMultishot', max: 1, price: 20000 },
	{ id: 'piercing', name: 'enchantment.crossbowPiercing', max: 4, price: 5000 },
	{ id: 'quick_charge', name: 'enchantment.crossbowQuickCharge', max: 3, price: 6000 },
	// Булава (1.21+)
	{ id: 'breach', name: 'enchantment.breach', max: 4, price: 8000 },
	{ id: 'density', name: 'enchantment.density', max: 5, price: 10000 },
	{ id: 'wind_burst', name: 'enchantment.wind_burst', max: 3, price: 15000 },
	// Копьё (1.26+)
	{ id: 'lunge', name: 'enchantment.lunge', max: 3, price: 10000 },
	// Общие: щит берёт только эти два
	{ id: 'unbreaking', name: 'enchantment.durability', max: 3, price: 4000 },
	{ id: 'mending', name: 'enchantment.mending', max: 1, price: 40000 }
];

export const priceFor = (e, level) => e.price * level;

/** Предмет в слоте инвентаря: { container, item } или undefined. */
function itemAt(player, slot) {
	const container = player.getComponent('inventory').container;
	const item = container.getItem(slot);
	return item ? { container, item } : undefined;
}

/** Предметы инвентаря, которые можно зачаровать здесь: [{ slot, item }]. */
export function enchantableItems(player) {
	const container = player.getComponent('inventory').container;
	const out = [];
	for (let slot = 0; slot < container.size; slot++) {
		const item = container.getItem(slot);
		if (item && optionsFor(item).length) out.push({ slot, item });
	}
	return out;
}

const shortId = (typeId) => typeId.replace('minecraft:', '');
// Ключ названия предмета: item.<id>.name, кроме ванильных исключений (удочка с морковью — item.carrotOnAStick.name)
const NAME_KEYS = { carrot_on_a_stick: 'carrotOnAStick' };
export const nameKey = (typeId) => `item.${NAME_KEYS[shortId(typeId)] ?? shortId(typeId)}.name`;
// Иконка предмета: textures/items/<id>, у золотых, деревянных, лука, арбалета и удочки в ванили другие имена файлов.
// У щита иконки в textures/items нет (предмет рисуется моделью) — берём ванильный силуэт щита из слота брони
const itemIcon = (typeId) => shortId(typeId) === 'shield' ? 'textures/ui/empty_armor_slot_shield'
	: `textures/items/${shortId(typeId).replace(/^golden_/, 'gold_').replace(/^wooden_/, 'wood_').replace(/^bow$/, 'bow_standby').replace(/^fishing_rod$/, 'fishing_rod_uncast').replace(/^crossbow$/, 'crossbow_standby')}`;

// Коллекционные головы уже зачарованы у VIP-торговца и не входят в ассортимент чар.
const MOB_HEADS = new Set(['skull', 'skeleton_skull', 'wither_skull', 'wither_skeleton_skull', 'zombie_head', 'player_head', 'creeper_head', 'dragon_head', 'piglin_head']);
const failedEnchantmentChecks = new Set();

/**
 * Что можно купить для предмета: [{ e, level (текущий), next (или undefined, если максимум) }].
 * Пустой список — предмет не зачаровывается (или это кирка уровня).
 */
export function optionsFor(item) {
	// Кирка уровня зачаровывается отдельно; лопаты не продаём (в сплифе лопата игры — её зачаровать нельзя)
	if (!item || item.typeId.endsWith('_pickaxe') || item.typeId.endsWith('_shovel') || MOB_HEADS.has(shortId(item.typeId))) return [];
	const comp = item.getComponent('minecraft:enchantable');
	if (!comp) return [];
	const list = comp;
	const out = [];
	for (const e of ITEM_ENCHANTS) {
		const type = EnchantmentTypes.get('minecraft:' + e.id);
		if (!type) continue;
		const level = list.getEnchantment(type)?.level ?? 0;
		if (level > 0) out.push({ e, level, next: level >= e.max ? undefined : level + 1 });
		else {
			try {
				if (list.canAddEnchantment({ type, level: 1 })) out.push({ e, level: 0, next: 1 });
			} catch (error) {
				const key = `${item.typeId}:${e.id}`;
				if (!failedEnchantmentChecks.has(key)) {
					failedEnchantmentChecks.add(key);
					console.warn(`[Shop for Ore] Cannot check ${e.id} on ${item.typeId}: ${error}`);
				}
			}
		}
	}
	return out;
}

/** Купить следующий уровень. @returns {boolean} куплено */
export function buyEnchant(player, slot, typeId, enchantId) {
	const held = itemAt(player, slot);
	// Пока окно было открыто, предмет в этом слоте сменили или переложили — ничего не делаем
	if (!held || held.item.typeId !== typeId) {
		tell(player, 'chat.shop.item_enchant.error.changed');
		return false;
	}
	const opt = optionsFor(held.item).find(o => o.e.id === enchantId);
	if (!opt) return false;
	if (opt.next === undefined) {
		tell(player, 'chat.shop.error.enchant_max');
		return false;
	}
	const price = priceFor(opt.e, opt.next);
	if (getScore(player, 'money') < price) {
		tell(player, 'chat.error.no_money');
		return false;
	}
	const comp = held.item.getComponent('minecraft:enchantable');
	const list = comp;
	const type = EnchantmentTypes.get('minecraft:' + opt.e.id);
	if (!type) return false;
	try {
		if (opt.level > 0) list.removeEnchantment(type);
		list.addEnchantment({ type, level: opt.next });
	} catch { return false; }
	held.container.setItem(slot, held.item);
	run(player, `scoreboard players remove @s money ${price}`);
	tell(player, 'chat.shop.item_enchant.done', { translate: opt.e.name }, { translate: `enchantment.level.${opt.next}` }, String(price));
	return true;
}

// Кирка уровня: табло, функция покупки, максимум и цена (как в functions/shop/enchants/*), ванильное название
export const PICKAXE_ENCHANTS = [
	{ id: 'efficiency', name: 'enchantment.digging', max: 5, price: 18000 },
	{ id: 'fortune', name: 'enchantment.lootBonusDigger', max: 3, price: 8000 }
];

const coin = (n) => `${loc_colors.dark_gray}${metricNumbers(n)} \ue152`;
const levelText = (name, level) => `%${name} %enchantment.level.${level}`;
const buyButton = (name, current, max, price) => current >= max
	? `${levelText(name, current)}\n%menu.shop.item_enchants.max`
	: `${levelText(name, current + 1)}\n${coin(price)}`;

/** Магазин → Зачарования: что зачаровать. back — в Магазин. */
export function enchantsMenu(player, back) {
	const again = () => enchantsMenu(player, back);
	const pick = PICKAXE_ENCHANTS.map(e => `%${e.name} ${loc_colors.dark_gray}${Math.min(getScore(player, e.id), e.max)}/${e.max}`).join((' ' + loc_colors.dark_gray + '· '));
	showMenu(player, '%menu.shop.enchants.title', () => shopBalance(player, '%menu.shop.enchants.body\n%menu.shop.enchants.body2'), [
		{ text: `%menu.shop.enchants.button.pickaxe\n${pick}`, icon: 'textures/items/diamond_pickaxe', run: () => pickaxeMenu(player, again) },
		...enchantableItems(player).map(({ slot, item }) => ({
			text: `%${nameKey(item.typeId)}\n${currentEnchantsText(item, 2)}`, icon: itemIcon(item.typeId), run: () => itemEnchantMenu(player, slot, again)
		})),
		backButton(back)
	], back);
}

/** Текущие зачарования предмета из каталога: «Острота II, Прочность I» (не больше limit, дальше «…»). */
function currentEnchantsText(item, limit = 99) {
	const list = item.getComponent('minecraft:enchantable');
	if (!list) return '%menu.shop.item_enchants.none';
	const have = ITEM_ENCHANTS.map(e => [e, list.getEnchantment('minecraft:' + e.id)?.level ?? 0]).filter(([, l]) => l > 0);
	if (!have.length) return '%menu.shop.item_enchants.none';
	// Без §-кода прямо перед %ключом: так ключ точно переводится (цвет — из строки вокруг)
	const parts = have.slice(0, limit).map(([e, l]) => levelText(e.name, l));
	return parts.join(', ') + (have.length > limit ? ' …' : '');
}

/** Экран кирки уровня. back — к выбору. На уровне 1 вместо кирки палка — зачаровать её нельзя. */
function pickaxeMenu(player, back) {
	const stick = getScore(player, 'lvl') < 2;
	showMenu(player, '%menu.shop.enchants.pickaxe.title', () => shopBalance(player, `%menu.shop.enchants.pickaxe.body${stick ? '\n\n%menu.shop.enchants.pickaxe.stick' : ''}`), [
		...PICKAXE_ENCHANTS.map(e => ({
			text: buyButton(e.name, getScore(player, e.id), e.max, e.price), icon: 'textures/items/book_enchanted',
			// Покупка — функцией shop/enchants/* (проверки палки, денег и максимума, сообщение в чат); меню закрывается
			run: () => run(player, `function shop/enchants/${e.id}`)
		})),
		backButton(back)
	], back);
}

/** Зачарования для предмета в слоте. back — к выбору. */
function itemEnchantMenu(player, slot, back) {
	const held = itemAt(player, slot);
	const options = held ? optionsFor(held.item) : [];
	if (!options.length) return back();
	const typeId = held.item.typeId;
	const body = `%menu.shop.item_enchants.item %${nameKey(typeId)}\n%menu.shop.item_enchants.current ${currentEnchantsText(held.item)}\n\n%menu.shop.item_enchants.body`;
	showMenu(player, '%menu.shop.enchants.title', () => shopBalance(player, body), [
		...options.map(o => ({
			text: buyButton(o.e.name, o.level, o.e.max, priceFor(o.e, Math.min(o.level + 1, o.e.max))), icon: 'textures/items/book_enchanted',
			// Покупка или ошибка — сообщение в чат, меню закрывается (menu/common/forms.js)
			run: () => buyEnchant(player, slot, typeId, o.e.id)
		})),
		backButton(back)
	], back);
}