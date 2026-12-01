// --- Меню сервера (предмет server:menu в 9-м слоте) ---
// Главное меню и разделы: О карте, Магазин, Настройки, Банк, Правила, Промокоды, Телепортации,
// Прокачка, Достижения, Мини-игры. Формы строит menu/common/forms.js: крестик закрывает окно, возврат — кнопкой «Назад».

import { world, system, ItemStack, ItemLockMode } from '@minecraft/server';
import { isJailed, tellJailed } from '../system/security/jail.js';
import { isPending, hasRole, tellText, tell, run, findPlayer, getScore, isBot, transferMoney, WARPS, MAX_LEVEL, RULES_COUNT, warpAllowed, shopBalance, loc_colors } from '../utils.js';
import { showMenu, showModal, modal, backButton, confirm, toggleMenu } from './common/forms.js';
import { enchantsMenu } from './enchant_shop.js';
import { cosmeticsMenu } from './cosmetics_shop.js';
import { achievementsMenu } from './achievements_menu.js';
import { listGames, gameOf, joinGame, leaveGame } from '../system/minigames/minigames.js';
import { runChatCommand } from '../chat/commands/commands.js';
import { MUSIC_OFF, DISC_MODE, getVolume, setVolume, setMusicOff, unlockedDiscs, nowPlaying, playNow, playlistOf, playback, setPaused, seek } from '../system/ui/music.js';
import { TRACK, DISCS, trackTitle, trackArtist } from '../system/ui/music_tracks.js';
import { BOSS_DISCS } from '../system/player/discs.js';
import { ChangePasswordUI } from '../registration/change.js';
import { redeemPromo } from '../system/economy/promo.js';
import { bankAmount, exchangeCoins, inventoryCoins, rebirth } from '../system/economy/bank.js';

const OPEN = '\n%menu.common.tap_to_open';
const COIN = '', LVL = '';
// Номер сборки в «Версия карты»
const BUILD = '0.4.1_20261121_dev';

/** Строки описания из ключей prefix.1 … prefix.N через перенос. */
const lines = (prefix, n, from = 1) => Array.from({ length: n - from + 1 }, (_, i) => `%${prefix}.${from + i}`).join('\n');

// --- Открытие предметом ---
export function openServerMenu(player) {
	// До входа в аккаунт меню недоступно
	if (isPending(player)) {
		tell(player, 'chat.account.error.login_required');
		return;
	}
	// Замороженный игрок не может уйти варпом из меню
	if (player.hasTag('state:frozen')) {
		tell(player, 'chat.cmd.freeze.active');
		return;
	}
	// В тюрьме (!jail) — тоже: меню телепортаций вывело бы из камеры
	if (isJailed(player)) {
		tellJailed(player);
		return;
	}
	menu(player);
}

// Предмет из старого сохранения может лежать в другом слоте или быть без замка.
function equipMenu(inventory, typeId, slot) {
	let item = inventory.getItem(slot);
	if (item?.typeId !== typeId) {
		let previous, free;
		for (let i = 0; i < inventory.size; i++) {
			const other = inventory.getItem(i);
			if (other?.typeId === typeId) { previous = i; break; }
			if (!other && free === undefined) free = i;
		}
		if (previous !== undefined) {
			inventory.swapItems(previous, slot, inventory);
			item = inventory.getItem(slot);
		} else {
			if (item && free === undefined) return false;
			if (item) inventory.moveItem(slot, free, inventory);
			item = new ItemStack(typeId);
		}
	}
	if (!item.keepOnDeath || item.lockMode !== ItemLockMode.slot) {
		item.keepOnDeath = true;
		item.lockMode = ItemLockMode.slot;
		inventory.setItem(slot, item);
	}
	return true;
}

// Запоминаем проверенных игроков без доступа, чтобы не перебирать рюкзак каждую секунду.
const checkedWithoutAdmin = new Set();
world.afterEvents.playerLeave.subscribe(({ playerId }) => checkedWithoutAdmin.delete(playerId));
world.afterEvents.playerInventoryItemChange.subscribe(({ player, itemStack }) => {
	if (itemStack?.typeId === 'server:admin_menu') checkedWithoutAdmin.delete(player.id);
});

function syncMenuItems(player, notify = false) {
	if (!player.isValid || isBot(player)) return;
	const inventory = player.getComponent('minecraft:inventory')?.container;
	if (!inventory) return;
	const borrowedCompass = player.hasTag('sys:fb_compass');
	if (borrowedCompass && world.scoreboard.getObjective('system')?.getScore('fallback') === 0) {
		for (let slot = 0; slot < 9; slot++) {
			const marker = 'sys:fb_slot_' + slot;
			if (!player.hasTag(marker)) continue;
			const item = inventory.getItem(slot);
			if (item?.typeId === 'minecraft:compass' && item.keepOnDeath && item.lockMode === ItemLockMode.slot) {
				inventory.setItem(slot);
			}
			player.removeTag(marker);
		}
		player.removeTag('sys:fb_compass');
	}
	const serverReady = (borrowedCompass && player.hasTag('sys:fb_slot_8')) || equipMenu(inventory, 'server:menu', 8);
	let adminReady = true;
	if (hasRole(player, 'admin')) {
		checkedWithoutAdmin.delete(player.id);
		// Пока слот 7 занимает запасной компас, админ-меню временно остаётся в другом слоте.
		let adminSlot = 7;
		if (borrowedCompass && player.hasTag('sys:fb_slot_7')) {
			adminSlot = undefined;
			for (let i = 0; i < inventory.size; i++) {
				if (inventory.getItem(i)?.typeId === 'server:admin_menu') { adminSlot = i; break; }
			}
			if (adminSlot === undefined) {
				for (let i = 0; i < inventory.size; i++) {
					if (i !== 7 && !inventory.getItem(i)) { adminSlot = i; break; }
				}
			}
		}
		adminReady = adminSlot !== undefined && equipMenu(inventory, 'server:admin_menu', adminSlot);
	} else if (notify || !checkedWithoutAdmin.has(player.id)) {
		for (let i = 0; i < inventory.size; i++) {
			if (inventory.getItem(i)?.typeId === 'server:admin_menu') inventory.setItem(i);
		}
		checkedWithoutAdmin.add(player.id);
	}
	if (notify && (!serverReady || !adminReady)) tell(player, 'chat.server.inventory_full');
}

world.afterEvents.playerSpawn.subscribe(({ player }) => syncMenuItems(player, true));
// Подхватывает смену роли, /clear и освобождение слота, пока игрок в мире.
system.runInterval(() => {
	for (const player of world.getAllPlayers()) syncMenuItems(player);
}, 20);

// --- Главное меню ---
export function menu(player) {
	showMenu(player, '%menu.main.title', '%menu.main.body', [
		{ text: '%menu.main.button.about' + OPEN, run: () => mapInfo(player) },
		{ text: '%menu.main.button.shop' + OPEN, run: () => shop(player) },
		{ text: '%menu.main.button.settings' + OPEN, run: () => settings(player) },
		{ text: '%menu.main.button.bank' + OPEN, run: () => bank(player) },
		{ text: '%menu.main.button.rules' + OPEN, run: () => rules(player) },
		{ text: '%menu.main.button.promo' + OPEN, run: () => promocodes(player) },
		{ text: '%menu.main.button.warps' + OPEN, run: () => warps(player) },
		{ text: '%menu.main.button.upgrades' + OPEN, run: () => upgrading(player) },
		{ text: '%menu.main.button.achievements' + OPEN, run: () => achievementsMenu(player, () => menu(player)) },
		{ text: '%menu.main.button.games' + OPEN, run: () => minigamesMenu(player, () => menu(player)) }
	]);
}

// ===== О карте =====

function mapInfo(player) {
	const back = () => menu(player);
	showMenu(player, '%menu.about.title', '%menu.about.body', [
		{ text: '%menu.about.button.levels', run: () => textPage(player, '%menu.levels.title', lines('menu.levels.line', MAX_LEVEL), () => mapInfo(player)) },
		{ text: '%menu.about.button.howtoplay', run: () => textPage(player, '%menu.howtoplay.title', HOWTOPLAY, () => mapInfo(player)) },
		{ text: '%menu.about.button.creators', run: () => creators(player) },
		{ text: '%menu.about.button.version', run: () => textPage(player, '%menu.version.title', VERSION, () => mapInfo(player)) },
		backButton(back)
	], back);
}

// «Как играть?»: абзацы разделены пустой строкой, у первых трёх — отступ
// Значки разделов — escape-последовательностями: так их не потеряет ни один редактор
const HOWTOPLAY = ['\ue101 ' + lines('menu.howtoplay.line', 5), '\ue152 ' + lines('menu.howtoplay.line', 9, 6), '\ue151 ' + lines('menu.howtoplay.line', 13, 10),
	...Array.from({ length: 8 }, (_, i) => `%menu.howtoplay.line.${14 + i}`)].join('\n\n');

// Строк «что нового» в .lang: menu.version.line.2…VERSION_LINES
const VERSION_LINES = 4;
const VERSION = `%menu.version.line.1\n\n${loc_colors.reset}%menu.version.label ${loc_colors.green}${BUILD}${loc_colors.reset}\n\n${lines('menu.version.line', VERSION_LINES, 2)}`;

/** Страница текста с одной кнопкой «Назад». */
function textPage(player, title, body, back) {
	showMenu(player, title, body, [backButton(back)], back);
}

const CREATOR_ICONS = 'textures/server_icons/';
const CREATOR_BACK = 'textures/ui/icon_import';
const CREATORS = [
	{ id: 'goldenfrog', name: 'kapycta1231484', icon: 'steve', links: [
		['github', 'https://github.com/goldenfrog-2577'],
		['telegram', 'https://t.me/goldenfrog_2577'],
		['discord', '@goldenfrog_2577'],
		['twitter', 'https://twitter.com/goldenfrog_2577'],
		['youtube', 'https://youtube.com/@goldenfrog_'],
		['planet_minecraft', 'https://www.planetminecraft.com/member/goldenfrog/']
	] },
	{ id: 'nastya', name: 'NastyaXs00', icon: 'alex' },
	{ id: 'claude', name: 'Claude', model: 'Opus 5.5', company: 'Anthropic', icon: 'creator_claude', links: [['site', 'https://claude.ai/']] },
	{ id: 'codex', name: 'Codex', model: 'GPT-6.2 Astra', company: 'OpenAI', icon: 'creator_codex', links: [['site', 'https://openai.com/codex/']] }
];

function creators(player) {
	const back = () => mapInfo(player);
	const reopen = () => creators(player);
	const items = CREATORS.map(creator => ({
		text: loc_colors.dark_gray + creator.name + '\n' + (creator.model ? loc_colors.dark_gray + creator.model : '%menu.creators.' + creator.id + '.role'),
		icon: CREATOR_ICONS + creator.icon,
		run: () => creatorCard(player, creator, reopen)
	}));
	return showMenu(player, '%menu.creators.title', '%menu.creators.body', [
		...items, backButton(back, '%admin.common.back', CREATOR_BACK)
	]);
}

function creatorCard(player, creator, back) {
	const title = (loc_colors.bold + loc_colors.dark_gray) + creator.name;
	const heading = creator.company ? loc_colors.white + creator.company + (' ' + loc_colors.dark_gray + '· ' + loc_colors.white) + creator.model + loc_colors.reset
		: '%menu.creators.' + creator.id + '.heading';
	const body = heading + '\n\n%menu.creators.' + creator.id + '.bio';
	const reopen = () => creatorCard(player, creator, back);
	return showMenu(player, title, body, [
		creator.links && { text: '%menu.creators.links', icon: 'textures/items/book_writable', run: () => creatorLinks(player, creator, reopen) },
		backButton(back, '%admin.common.back', CREATOR_BACK)
	]);
}

function creatorLinks(player, creator, back) {
	const form = modal(('%menu.creators.links.title ' + loc_colors.dark_gray + '» ') + creator.name);
	for (const [index, [key, url]] of creator.links.entries()) {
		const label = '%menu.creators.link.' + key;
		form.textField(index === 0 ? '%menu.creators.copy_hint\n\n' + label : label, url, { defaultValue: url });
	}
	return showModal(player, form, back, back);
}

// ===== Магазин =====

function shop(player) {
	const back = () => menu(player);
	showMenu(player, '%menu.shop.title', () => shopBalance(player, '%menu.shop.body'), [
		{ text: '%menu.shop.button.enchants', icon: 'textures/items/book_enchanted', run: () => enchantsMenu(player, () => shop(player)) },
		{ text: '%menu.shop.button.kits', icon: 'textures/items/diamond_chestplate', run: () => pvpKits(player) },
		{ text: '%menu.shop.button.boosts', icon: 'textures/items/experience_bottle', run: () => boosts(player) },
		{ text: '%menu.shop.button.cosmetics', icon: 'textures/items/dye_powder_pink', run: () => cosmeticsMenu(player, () => shop(player)) },
		backButton(back)
	], back);
}

/** Товар магазина: покупку и проверку денег делает функция .mcfunction от имени игрока. */
const product = (player, text, price, glyph, fn, icon) => ({ text: `${text}\n${loc_colors.dark_gray}${price} ${glyph}`, icon, run: () => run(player, `function ${fn}`) });

function pvpKits(player) {
	const back = () => shop(player);
	showMenu(player, '%menu.shop.kits.title', () => shopBalance(player, '%menu.shop.kits.body'), [
		product(player, '%menu.shop.kits.button.iron', '15.0K', COIN, 'shop/pvp_kits/iron', 'textures/items/iron_chestplate'),
		product(player, '%menu.shop.kits.button.diamond', '35.0K', COIN, 'shop/pvp_kits/diamond', 'textures/items/diamond_chestplate'),
		product(player, '%menu.shop.kits.button.netherite', '50.0K', COIN, 'shop/pvp_kits/netherite', 'textures/items/netherite_chestplate'),
		backButton(back)
	], back);
}

function boosts(player) {
	const back = () => shop(player);
	showMenu(player, '%menu.shop.boosts.title', () => shopBalance(player, '%menu.shop.boosts.body\n\n%menu.shop.boosts.x2\n%menu.shop.boosts.x4\n%menu.shop.boosts.magnet'), [
		product(player, '%menu.shop.boosts.button.x2', '10.0K', COIN, 'boost/x2_boost'),
		product(player, '%menu.shop.boosts.button.x4', '30.0K', COIN, 'boost/x4_boost'),
		// «Магнит руды» — личный, на 5 минут
		product(player, '%menu.shop.boosts.button.ore_magnet', '12.0K', COIN, 'shop/ore_magnet/ore_magnet'),
		backButton(back)
	], back);
}

// ===== Настройки =====
// В описании каждой настройки — что она делает и как стоит сейчас

function settings(player) {
	const back = () => menu(player);
	const again = () => settings(player);
	showMenu(player, '%menu.settings.title', '%menu.settings.body', [
		{ text: '%menu.settings.button.board', icon: 'textures/items/sign', run: () => boardSetting(player, again) },
		{ text: '%menu.settings.button.particles', icon: 'textures/items/emerald', run: () => tagSetting(player, 'particles', 'player:particle', again) },
		{ text: '%menu.settings.button.sounds', icon: 'textures/server_icons/note_block', run: () => tagSetting(player, 'sounds', 'player:sound', again) },
		{ text: '%menu.settings.button.menu_sounds', icon: 'textures/server_icons/note_block', run: () => menuSounds(player, again) },
		{ text: '%menu.settings.button.music', icon: 'textures/items/record_cat', run: () => musicSetting(player, again) },
		{ text: '%menu.settings.button.password', icon: 'textures/ui/icon_lock', run: () => ChangePasswordUI(player, again) },
		backButton(back)
	], back);
}

const changed = (player, on) => tellText(player, on ? '%chat.settings.enabled' : '%chat.settings.disabled');

// Частицы и звуки при продаже: включено, пока есть тег (по умолчанию выключено)
function tagSetting(player, kind, tag, back) {
	toggleMenu(player, `%menu.settings.${kind}.title`, `%menu.settings.${kind}.body`, player.hasTag(tag), (on) => {
		if (on) player.addTag(tag); else player.removeTag(tag);
		changed(player, on);
	}, back);
}

// Настройки музыки. Позиция и instanceId относятся к треку, для которого открыли эту форму.
function musicTime(seconds) {
	const minutes = Math.floor(seconds / 60);
	const remainder = String(Math.floor(seconds % 60)).padStart(2, '0');
	return `${minutes}:${remainder}`;
}

function musicSetting(player, back) {
	const reopen = () => musicSetting(player, back);
	const off = player.hasTag(MUSIC_OFF);
	const discMode = player.hasTag(DISC_MODE);
	const discs = unlockedDiscs(player);
	const current = playback(player);

	const body = () => {
		const now = current ? `${loc_colors.white} ${trackTitle(current.track)} ${loc_colors.dark_gray}— ${loc_colors.white} ${trackArtist(current.track)}` : (loc_colors.dark_gray + '—');
		const lines = [
			'%menu.settings.music.body',
			'',
			`%menu.settings.state ${off ? '%menu.settings.state.off' : '%menu.settings.state.on'}`,
			`%menu.music.now ${now}`
		];
		if (Number.isFinite(current?.position)) {
			lines.push(`%menu.music.position ${loc_colors.white}${musicTime(current.position)} ${loc_colors.material_iron}/ ${loc_colors.white}${musicTime(current.duration)}`);
		}
		lines.push(
			`%menu.music.source ${discMode ? '%menu.music.source.discs' : '%menu.music.source.server'}`,
			`%menu.music.volume ${loc_colors.white}${getVolume(player)}${loc_colors.material_iron} / 100`,
			`%menu.music.discs ${loc_colors.white}${discs.length}${loc_colors.material_iron} / ${DISCS.length}`
		);
		return lines.join('\n');
	};

	showMenu(player, '%menu.settings.music.title', body, [
		{
			text: off ? '\ue139 %menu.settings.button.enable' : '\ue130 %menu.settings.button.disable',
			run: () => {
				setMusicOff(player, !off);
				changed(player, off);
				reopen();
			}
		},
		// showMenu пропускает пустые пункты. Между треками пауза и перемотка скрыты.
		current && {
			text: current.paused ? '%menu.music.button.resume' : '%menu.music.button.pause',
			icon: 'textures/server_icons/note_block',
			run: () => {
				setPaused(player, current.instanceId, !current.paused);
				reopen();
			}
		},
		current?.duration >= 1 && {
			text: '%menu.music.button.seek',
			icon: 'textures/server_icons/note_block',
			run: () => musicSeek(player, current, reopen)
		},
		{
			text: '%menu.music.button.volume',
			icon: 'textures/server_icons/note_block',
			run: () => musicVolume(player, reopen)
		},
		{
			text: discMode ? '%menu.music.button.to_server' : '%menu.music.button.to_discs',
			icon: 'textures/items/record_cat',
			run: () => {
				if (!discMode && !discs.length) return tell(player, 'chat.music.error.no_discs');
				if (discMode) player.removeTag(DISC_MODE);
				else player.addTag(DISC_MODE);
				tell(player, discMode ? 'chat.music.source.server' : 'chat.music.source.discs');
				reopen();
			}
		},
		{
			text: '%menu.music.button.choose',
			icon: 'textures/server_icons/note_block',
			run: () => musicChoose(player, reopen)
		},
		{
			text: '%menu.music.button.collection',
			icon: 'textures/items/record_13',
			run: () => musicCollection(player, reopen)
		},
		backButton(back)
	], back);
}

function musicSeek(player, current, back) {
	const max = Math.floor(current.duration);
	const form = modal('%menu.music.seek.title').slider('%menu.music.seek.label', 0, max, {
		valueStep: 1,
		defaultValue: Math.min(max, Math.floor(current.position))
	});
	showModal(player, form, ([seconds]) => {
		seek(player, current.instanceId, seconds);
		back();
	}, back);
}

function musicVolume(player, back) {
	const form = modal('%menu.music.volume.title').slider('%menu.music.volume.label', 0, 100, {
		valueStep: 10,
		defaultValue: getVolume(player)
	});
	showModal(player, form, ([volume]) => {
		setVolume(player, volume);
		tell(player, 'chat.music.volume', String(getVolume(player)));
		back();
	}, back);
}

// Коллекция показывает и найденные, и закрытые пластинки. Для закрытой выдаём подсказку по месту добычи.
function musicCollection(player, back) {
	const owned = unlockedDiscs(player);
	const items = DISCS.map(disc => {
		if (!owned.includes(disc.id)) {
			const source = BOSS_DISCS.includes(disc.id) ? 'boss' : 'mine';
			return {
				text: `${loc_colors.dark_gray}???\n%menu.music.hint.${source}`,
				icon: 'textures/ui/lock',
				run: () => tell(player, 'chat.music.error.locked')
			};
		}
		return {
			text: `${loc_colors.dark_gray} ${trackTitle(disc)}\n${loc_colors.reset} ${trackArtist(disc)}`,
			icon: disc.icon,
			run: () => {
				if (player.hasTag(MUSIC_OFF) || getVolume(player) === 0) return tell(player, 'chat.music.error.off');
				// Проверяем арену до переключения источника, чтобы отказ сохранил выбор игрока.
				const { key, list } = playlistOf(player);
				if (key === 'boss' && !list.includes(disc.id)) return tell(player, 'chat.music.error.arena');
				player.addTag(DISC_MODE);
				if (!playNow(player, disc.id)) return tell(player, 'chat.music.error.arena');
				back();
			}
		};
	});
	const body = `%menu.music.collection.body\n\n%menu.music.discs ${loc_colors.white}${owned.length}${loc_colors.material_iron} / ${DISCS.length}`;
	showMenu(player, '%menu.music.collection.title', body, [...items, backButton(back)], back);
}

// «Выбрать трек» следует активному плейлисту. Зелёным отмечаем текущую запись.
function musicChoose(player, back) {
	if (player.hasTag(MUSIC_OFF) || getVolume(player) === 0) return tell(player, 'chat.music.error.off');
	const { key, list } = playlistOf(player);
	const currentId = nowPlaying(player)?.id;
	const items = list.map(id => {
		const track = TRACK[id];
		const color = id === currentId ? loc_colors.dark_green : loc_colors.dark_gray;
		return {
			text: `${color} ${trackTitle(track)}\n${loc_colors.reset} ${trackArtist(track)}`,
			icon: track.icon ?? 'textures/server_icons/note_block',
			run: () => {
				if (!playNow(player, id)) return tell(player, 'chat.music.error.off');
				back();
			}
		};
	});
	const body = `%menu.music.choose.body\n\n%menu.music.choose.${key}`;
	showMenu(player, '%menu.music.choose.title', body, [...items, backButton(back)], back);
}

// Панель слева: три состояния (теги player:board_icons, player:board_no — functions/settings/*)
function boardSetting(player, back) {
	const state = player.hasTag('player:board_no') ? 'off' : player.hasTag('player:board_icons') ? 'icons' : 'on';
	const pick = (fn, msg) => () => { run(player, `function settings/${fn}`); tellText(player, msg); };
	showMenu(player, '%menu.settings.board.title', `%menu.settings.board.body\n\n%menu.settings.state %menu.settings.state.${state}`, [
		{ text: ' %menu.settings.button.enable', run: pick('scoreboard_on', '%chat.settings.enabled') },
		{ text: ' %menu.settings.button.icons_only', run: pick('scoreboard_icons', '%chat.settings.icons_only') },
		{ text: ' %menu.settings.button.disable', run: pick('scoreboard_off', '%chat.settings.disabled') },
		backButton(back)
	], back);
}

function menuSounds(player, back) {
	const toggle = (kind) => toggleMenu(player, '%menu.settings.menu_sounds.' + kind + '.title',
		'%menu.settings.menu_sounds.body', !player.hasTag('player:menu_' + kind + '_off'), on => {
			if (on) player.removeTag('player:menu_' + kind + '_off'); else player.addTag('player:menu_' + kind + '_off');
			tell(player, on ? 'chat.settings.enabled' : 'chat.settings.disabled');
			menuSounds(player, back);
		}, () => menuSounds(player, back));
	// Галочка и крест используют ванильные текстуры, у кнопки «Клик» своя иконка.
	showMenu(player, '%menu.settings.menu_sounds.title', '%menu.settings.menu_sounds.body', [
		{ text: '%menu.settings.menu_sounds.success', icon: 'textures/ui/confirm', run: () => toggle('success') },
		{ text: '%menu.settings.menu_sounds.error', icon: 'textures/ui/cancel', run: () => toggle('error') },
		{ text: '%menu.settings.menu_sounds.click', icon: 'textures/server_icons/menu_click', run: () => toggle('click') },
		backButton(back)
	], back);
}

// ===== Банк и мини-игры =====

function bank(player) {
	const reopen = () => bank(player);
	const body = () => ('%menu.bank.welcome\n\n%menu.bank.description\n\n%menu.bank.balance ' + loc_colors.yellow) + getScore(player, 'money') + (' ' + loc_colors.reset) + COIN
		+ ('\n%menu.bank.inventory ' + loc_colors.yellow) + inventoryCoins(player) + (' ' + loc_colors.reset) + COIN;
	return showMenu(player, '%menu.bank.title', body, [
		{ text: '%menu.bank.deposit', icon: 'textures/items/gold_ingot', run: () => bankExchange(player, true, reopen) },
		{ text: '%menu.bank.withdraw', icon: 'textures/items/gold_ingot', run: () => bankExchange(player, false, reopen) },
		{ text: '%menu.bank.transfer', icon: 'textures/ui/FriendsIcon', run: () => bankTransfer(player, reopen) },
		backButton(() => menu(player))
	]);
}

function bankExchange(player, deposit, back) {
	const key = deposit ? 'deposit' : 'withdraw';
	const title = '%menu.bank.' + key + '.title';
	const form = modal(title).textField('%menu.bank.' + key + '.amount', '%menu.bank.amount_placeholder');
	return showModal(player, form, ([raw]) => {
		const amount = bankAmount(raw);
		if (!amount) return exchangeCoins(player, raw, deposit);
		const summary = '%menu.bank.' + key + ('.confirm ' + loc_colors.yellow) + amount + (' ' + loc_colors.reset) + COIN + (loc_colors.material_iron + '?');
		return confirm(player, title, summary, () => exchangeCoins(player, amount, deposit), back);
	}, back);
}

function bankTransfer(player, back) {
	const eligible = target => target && target.name !== player.name && !isBot(target) && !isPending(target);
	const names = [...world.getPlayers()].filter(eligible).map(target => target.name);
	if (!names.length) return tell(player, 'chat.bank.error.no_players');
	const form = modal('%menu.bank.transfer.title')
		.dropdown(('\n%menu.bank.balance ' + loc_colors.yellow) + getScore(player, 'money') + (' ' + loc_colors.reset) + COIN + '\n%menu.bank.player', names, { defaultValueIndex: 0 })
		.textField('%menu.bank.amount', '%menu.bank.amount_placeholder');
	return showModal(player, form, ([index, amount]) => {
		const name = names[index];
		if (!eligible(findPlayer(name))) return tell(player, 'chat.cmd.error.offline', name ?? '—');
		return transferMoney(player, name, amount);
	}, back);
}

const gameStateLine = (g) => `${loc_colors.dark_gray} %menu.games.phase.${g.phase} ${loc_colors.reset}(${g.players.size}/${g.def.maxPlayers})`;

export function minigamesMenu(player, back) {
	const mine = gameOf(player);
	showMenu(player, '%menu.games.title', mine ? '%menu.games.body.in_game' : '%menu.games.body', [
		...listGames().map(g => g === mine
			? { text: `${loc_colors.dark_green} %minigame.${g.def.id}.name\n${loc_colors.dark_green} %menu.games.leave`, run: () => leaveGame(player) }
			: { text: `${loc_colors.dark_gray} %minigame.${g.def.id}.name\n${gameStateLine(g)}`, run: () => joinGame(player, g.def.id) }),
		backButton(back)
	], back);
}

// ===== Правила, промокоды, телепортации, прокачка =====

// Пункты правил: menu.rules.line.1…RULES_COUNT в .lang (число — в utils.js, его же берёт !rules)
export { RULES_COUNT };
function rules(player) {
	textPage(player, '%menu.rules.title', `%menu.rules.header\n\n${lines('menu.rules.line', RULES_COUNT)}\n\n%menu.rules.footer`, () => menu(player));
}

// Промокоды: список, условия и награды — system/economy/promo.js
function promocodes(player) {
	const form = modal('%menu.promo.title').textField('%menu.promo.body\n\n%menu.promo.hint', '%menu.promo.placeholder');
	showModal(player, form, ([code]) => redeemPromo(player, code), () => menu(player));
}

// Телепортации: те же точки, что у !warp (WARPS в utils.js), кроме точек персонала; VIP-остров — только VIP.
// Телепорт — командой !warp: те же проверки (заморозка, режим боя, мини-игры) и сообщения
function warps(player) {
	const back = () => menu(player);
	const list = WARPS.filter(w => w.role === 'player' && warpAllowed(player, w));
	const vipIndex = list.findIndex(w => w.id === 'vip');
	if (vipIndex !== -1) {
		const [vip] = list.splice(vipIndex, 1);
		list.splice(list.findIndex(w => w.id === 'mine') + 1, 0, vip);
	}
	showMenu(player, '%menu.warps.title', '%menu.warps.body', [
		...list.map(w => ({ text: `\ue179 %menu.warps.button.${w.id}`, run: () => runChatCommand(player, 'warp', [w.id]) })),
		backButton(back)
	], back);
}

function upgrading(player) {
	const back = () => menu(player);
	showMenu(player, '%menu.upgrades.title', '%menu.upgrades.body', [
		product(player, '%menu.upgrades.button.vip', '300.0K', COIN, 'upgrade/upgrade_vip'),
		{ text: `%menu.upgrades.button.rebirth\n${loc_colors.dark_gray} 25 - ${MAX_LEVEL} ${LVL}`, run: () => confirmRebirth(player, () => upgrading(player)) },
		backButton(back)
	], back);
}

function confirmRebirth(player, back) {
	if (getScore(player, 'lvl') < 25) return tell(player, 'chat.rebirth.error.level');
	if (getScore(player, 'rebirth') >= 5) return tell(player, 'chat.rebirth.error.max');
	const balance = getScore(player, 'money');
	const coins = inventoryCoins(player);
	const body = ('%menu.upgrades.rebirth.confirm\n\n%menu.bank.balance ' + loc_colors.yellow) + balance + (' ' + loc_colors.reset) + COIN
		+ ('\n%menu.bank.inventory ' + loc_colors.yellow) + coins + (' ' + loc_colors.reset) + COIN;
	return confirm(player, '%menu.upgrades.rebirth.title', body, () => {
		if (getScore(player, 'money') !== balance || inventoryCoins(player) !== coins) return confirmRebirth(player, back);
		return rebirth(player);
	}, back);
}