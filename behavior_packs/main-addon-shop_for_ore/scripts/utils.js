// --- Общие данные и помощники: их импортирует почти каждый скрипт ---
// Разделы:
//   1.  Константы игры
//   2.  Счёт в табло и числа
//   3.  Команды и сообщения игроку
//   4.  Игроки и формы
//   5.  Деньги
//   6.  Роли
//   7.  Цвета ника и текста в чате
//   8.  Защита от выдачи себя за персонал
//   9.  Наказания
//   10. Кто выдал ограничение
//   11. Эмодзи в чате
//   12. Точки телепортации для !warp
//   13. Список команд чата
//   14. Массив цветов локализации проекта

import { world, system } from '@minecraft/server';
import { ERROR_KEYS } from './system/ui/error_keys.js';

export const loc_colors = Object.freeze({
  // Базовые цвета
  black: "§0",
  dark_blue: "§1",
  dark_green: "§2",
  dark_aqua: "§3",
  dark_red: "§4",
  dark_purple: "§5",
  gold: "§6",
  gray: "§7",
  dark_gray: "§8",
  blue: "§9",
  green: "§a",
  aqua: "§b",
  red: "§c",
  light_purple: "§d",
  yellow: "§e",
  white: "§f",

  // Эксклюзивные цвета Bedrock (валюта, материалы отделки, интерфейс)
  minecoin_gold: "§g",
  material_quartz: "§h",
  material_iron: "§i",
  material_netherite: "§j",
  material_redstone: "§m",
  material_copper: "§n",
  material_gold: "§p",
  material_emerald: "§q",
  material_diamond: "§s",
  material_lapis: "§t",
  material_amethyst: "§u",
  material_resin: "§v",
  party_blue: "§w",

  // Коды форматирования текста
  obfuscated: "§k",
  bold: "§l",
  italic: "§o",
  reset: "§r"
});
const LOC_COLOR_BY_CODE = Object.freeze(Object.fromEntries(
	Object.values(loc_colors).map(color => [color.slice(1), color])
));
export const locColor = (code) => Object.prototype.hasOwnProperty.call(LOC_COLOR_BY_CODE, code) ? LOC_COLOR_BY_CODE[code] : undefined;

// ======== Константы игры ========

// VIP — тег player:vip (покупка с MAX_LEVEL уровня, functions/upgrade/upgrade_vip). До Пещеры (третьей локации) VIP был уровнем 26
export const VIP_TAG = 'player:vip';
export const MAX_LEVEL = 40;
/** Игрок — VIP. */
export const isVip = (player) => player.hasTag(VIP_TAG);

// Пункты правил: menu.rules.line.1…N в .lang (нарушение • наказание и срок) — меню «Правила» и !rules
export const RULES_COUNT = 11;

// ======== Счёт в табло и числа ========

/**
 * Получить значение очков игрока по определённому objective.
 * @param {Entity} entity - Игрок или сущность.
 * @param {string} objective - Название цели (objective) в scoreboard.
 * @returns {number} - Значение очков или 0, если не найдено/ошибка.
 */
export function getScore(entity, objective) {
	try {
		const value = world.scoreboard.getObjective(objective).getScore(entity);
		return Number.isFinite(value) ? value : 0;
	} catch (error) {
		return 0;
	}
}

/**
 * Преобразует число в сокращённый формат (K, M, B и т.д.).
 * @param {number} value - Исходное число.
 * @returns {string|number} - Сокращённое число с суффиксом или исходное число.
 */
export function metricNumbers(value) {
	const types = ['','K','M','B','T','P','E','Z','Y'];
	let selectType = (Math.log10(value) / 3) | 0;
	if (selectType === 0) return value;
	let scaled = value / Math.pow(10, selectType * 3);
	// 999 999 → «1.0M», а не «1000.0K»
	if (scaled.toFixed(1) === '1000.0' && selectType < types.length - 1) {
		selectType++;
		scaled /= 1000;
	}
	return scaled.toFixed(1) + types[selectType];
}

// ======== Команды и сообщения игроку: run, tell, tellText, rawTranslate ========

// Сколько сообщений (tellraw @s — через tell, tellText и run) получил игрок и сколько из них — ошибки
// (ключ из system/ui/error_keys.js). menu/common/forms.js по ним решает, что делать с окнами после нажатия:
// ошибка — закрыть всю цепочку, успех — оставить открытым последнее окно.
const told = new Map();
const toldErrors = new Map();
const toldSuccess = new Map();
/** @param {Entity} entity */
export const toldCount = (entity) => told.get(entity.name) ?? 0;
/** @param {Entity} entity */
export const toldErrorCount = (entity) => toldErrors.get(entity.name) ?? 0;
/** Сколько сообщений об успехе (ключ …done… или «Настройка изменена») получил игрок — для звука после команды чата. */
export const toldSuccessCount = (entity) => toldSuccess.get(entity.name) ?? 0;
const SUCCESS_KEY = /\.done(\.|$)|^chat\.settings\./;
/** В сообщении tellraw есть ключ успеха. */
export function isSuccessMessage(command) {
	for (const m of command.matchAll(TRANSLATE)) if (SUCCESS_KEY.test(m[1])) return true;
	return false;
}
const TRANSLATE = /"translate":"([^"]+)"/g;
/** В сообщении tellraw есть ключ ошибки. */
export function isErrorMessage(command) {
	for (const m of command.matchAll(TRANSLATE)) if (ERROR_KEYS.has(m[1])) return true;
	return false;
}

/**
 * Выполнить команду и не ронять ошибку в ContentLog, если она не сработала
 * (например, tellraw игроку, который уже вышел). Промис: результат команды или undefined при ошибке.
 * @param {Entity} entity
 * @param {string} command
 */
const pendingCommands = new Map(), menuActions = new Map(), commandTotals = new Map(), soundTotals = new Map(), failedTotals = new Map();
export const menuCommandCount = p => commandTotals.get(p.name) ?? 0;
export const menuSoundCount = p => soundTotals.get(p.name) ?? 0;
export const failedCommandCount = p => failedTotals.get(p.name) ?? 0;
export const beginMenuAction = p => menuActions.set(p.name, toldErrorCount(p));
export const endMenuAction = p => menuActions.delete(p.name);
world.afterEvents.playerLeave.subscribe(e => { for (const map of [pendingCommands, menuActions, commandTotals, soundTotals, failedTotals, told, toldErrors, toldSuccess]) map.delete(e.playerName); });
/** Дождаться команд действия, включая команды из их обработчиков .then. */
export const hasPendingCommands = entity => (pendingCommands.get(entity.name)?.size ?? 0) > 0;
export async function settleCommands(entity) {
	if (entity.isValid === false) return;
	const name = entity.name;
	for (let i = 0; i < 16; i++) {
		const pending = pendingCommands.get(name);
		if (!pending?.size) return;
		await Promise.all([...pending]);
	}
}
/** Звуки результата: действие меню, команда чата (!…), вход и пароль; настройки хранятся у каждого игрока отдельно. */
export function menuFeedback(player, error = false) {
	if (player.hasTag(error ? 'player:menu_error_off' : 'player:menu_success_off')) return;
	return run(player, `playsound ${error ? 'note.bass' : 'random.orb'} @s`);
}

export function run(entity, command, diagnostic) {
	if (entity.isValid === false) return Promise.resolve(undefined);
	// Команда может завершиться уже после playerLeave, когда геттер name недоступен.
	const name = entity.name;
	if (name && menuActions.has(name) && command.startsWith('playsound ')) {
		const error = toldErrorCount(entity) > menuActions.get(name);
		if (entity.hasTag(error ? 'player:menu_error_off' : 'player:menu_success_off')) return Promise.resolve({});
		soundTotals.set(name, menuSoundCount(entity) + 1);
	}
	if (name && !/^(function |playsound |tellraw )/.test(command)) commandTotals.set(name, menuCommandCount(entity) + 1);
	if (command.startsWith('tellraw @s ')) {
		told.set(name, toldCount(entity) + 1);
		if (isErrorMessage(command)) toldErrors.set(name, toldErrorCount(entity) + 1);
		else if (isSuccessMessage(command)) toldSuccess.set(name, toldSuccessCount(entity) + 1);
	}
	const task = Promise.resolve().then(() => entity.runCommand(command) ?? {}).catch(error => {
		if (name && entity.isValid !== false) failedTotals.set(name, (failedTotals.get(name) ?? 0) + 1);
		diagnostic?.(error);
		return undefined;
	});
	if (name) {
		let pending = pendingCommands.get(name);
		if (!pending) pendingCommands.set(name, pending = new Set());
		pending.add(task);
		task.then(() => { pending.delete(task); if (!pending.size && pendingCommands.get(name) === pending) pendingCommands.delete(name); });
	}
	return task;
}

/**
 * Собирает JSON для tellraw с переводимым ключом и параметрами.
 * Параметры подставляются в %1$s, %2$s… строки .lang — так каждый язык сам
 * выбирает порядок слов, а кавычки в нике/тексте не ломают JSON.
 * @param {string} key - Ключ из .lang (без %).
 * @param {...(string|number)} args - Значения для %1$s, %2$s…
 * @returns {string}
 */
export function rawTranslate(key, ...args) {
	return JSON.stringify({ rawtext: [{ translate: key, with: args.map(String) }] });
}

/**
 * Как rawTranslate, но аргументом может быть и ключ перевода: { translate: 'role.admin' }.
 * Нужен, когда в сообщение подставляется переводимое слово (название роли).
 * @param {string} key
 * @param {...(string|number|{translate: string})} args
 * @returns {string}
 */
export function rawTranslateRich(key, ...args) {
	const parts = args.map(a => (a !== null && typeof a === 'object') ? a : { text: String(a) });
	return JSON.stringify({ rawtext: [{ translate: key, with: { rawtext: parts } }] });
}

/**
 * Сообщение игроку ключом перевода: tell(player, 'chat.cmd.tp.done', ник).
 * Аргументы — строки и числа или переводимые части ({ translate: 'role.admin' }, { rawtext: […] }).
 * @param {Player} player
 * @param {string} key
 * @param {...(string|number|object)} args
 */
export function tell(player, key, ...args) {
	const json = !args.length ? JSON.stringify({ rawtext: [{ translate: key }] })
		: args.some(a => a !== null && typeof a === 'object') ? rawTranslateRich(key, ...args) : rawTranslate(key, ...args);
	return run(player, `tellraw @s ${json}`);
}

/**
 * Отправить игроку строку, где ключи перевода записаны как %ключ (например '\n%chat.account.logged_in\n ').
 * Раньше это делал player.tell(): после переименования ключей (#24) такие сообщения перестали
 * появляться в игре, а tellraw с translate для тех же ключей работает (проверено на 1.19.51).
 * Поэтому строка разбирается на куски {text} и {translate} и уходит через tellraw.
 * Параметры ключей (%1$s в .lang) — в args: { 'account.register.greeting': [ник] }, тогда порядок слов
 * задаёт перевод, а не скрипт.
 * @param {Player} player
 * @param {string} message
 * @param {Record<string, (string|number)[]>} [args]
 */
export function tellText(player, message, args = {}) {
	const rawtext = [];
	const re = /%([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+)/g;
	let last = 0, m;
	while ((m = re.exec(message)) !== null) {
		if (m.index > last) rawtext.push({ text: message.slice(last, m.index) });
		rawtext.push(args[m[1]] ? { translate: m[1], with: args[m[1]].map(String) } : { translate: m[1] });
		last = re.lastIndex;
	}
	if (last < message.length) rawtext.push({ text: message.slice(last) });
	return run(player, `tellraw @s ${JSON.stringify({ rawtext })}`);
}

// ======== Игроки и формы ========

/**
 * Найти игрока онлайн по имени (без учёта регистра).
 * @param {string} name
 * @returns {Player|undefined}
 */
export function findPlayer(name) {
	if (!name) return undefined;
	const lower = name.toLowerCase();
	for (const p of world.getPlayers()) {
		if (p.name.toLowerCase() === lower) return p;
	}
	return undefined;
}

/**
 * Игрок ещё не вошёл в аккаунт (ждёт логина или регистрации).
 * @param {Player} player
 * @returns {boolean}
 */
export const isBot = player => player.hasTag('sys:bot') || player.hasTag('role:bot');

export function isPending(player) {
	if (isBot(player)) return false;
	return player.hasTag('auth:login') || player.hasTag('auth:register');
}

/**
 * Форму закрыл сам игрок (крестик или «Назад» на телефоне), а не движок: при userBusy
 * (открыт чат или другое окно) форма тоже отменяется, но возвращать в меню нельзя — получится цикл.
 * @param {{ canceled?: boolean, cancelationReason?: string }} response
 * @returns {boolean}
 */
export function closedByPlayer(response) {
	return !!response.canceled && response.cancelationReason !== 'UserBusy';
}

/**
 * Показать форму, когда игрок сможет её увидеть. Из чата (!password) форма сразу не откроется:
 * пока открыт чат, show() отменяется с userBusy — повторяем раз в 10 тиков, до 30 секунд.
 */
export async function showWhenFree(player, form, tries = 60) {
	while (player.isValid) {
		let response;
		try {
			response = await form.show(player);
		} catch (error) {
			if (error.reason === 'PlayerQuit' || error.reason === 'ServerShutdown') return null;
			throw error;
		}
		if (!response.canceled || response.cancelationReason !== 'UserBusy' || tries <= 0) return response;
		tries--;
		await new Promise(resolve => system.runTimeout(resolve, 10));
	}
	return null;
}

// ======== Деньги: перевод игроку (!pay, Банк) ========

/** Общая блокировка денежных операций банка и ребитха для всех участников. */
const activeMoneyOperations = new Set();
export function lockMoneyOperation(...players) {
	const names = players.map(player => player.name);
	if (names.some(name => activeMoneyOperations.has(name))) return;
	for (const name of names) activeMoneyOperations.add(name);
	return () => { for (const name of names) activeMoneyOperations.delete(name); };
}

/** Проверка границ и изменение баланса одной командой, между ними нет другого списания. */
export async function changeMoney(player, amount) {
	const range = amount > 0 ? '..' + (2147483647 - amount) : -amount + '..';
	const op = amount > 0 ? 'add' : 'remove';
	try {
		const result = await run(player, 'execute if score @s money matches ' + range
			+ ' run scoreboard players ' + op + ' @s money ' + Math.abs(amount));
		return (result?.successCount ?? 0) > 0;
	} catch { return false; }
}

/**
 * Перевод денег (табло money) другому игроку в сети — общий для меню банка и !pay.
 * Сумма — целое положительное число (строка из формы или чата). Сначала списание у отправителя,
 * зачисление — только если списание прошло. Ошибки сообщает отправителю.
 * @param {Player} player — отправитель
 * @param {string} targetName — ник получателя
 * @param {string} rawAmount — сумма как ввёл игрок
 * @returns {boolean} — перевод начат
 */
export function transferMoney(player, targetName, rawAmount) {
	const raw = String(rawAmount ?? '').trim();
	const amount = Number(raw);
	// Целое положительное в пределах табло (дробная или огромная сумма «уходила» только в сообщении)
	if (!/^\d+$/.test(raw) || !Number.isSafeInteger(amount) || amount <= 0 || amount > 2147483647) {
		tell(player, 'chat.cmd.error.number', raw || '—', 1, 2147483647);
		return false;
	}
	if (String(targetName).toLowerCase() === player.name.toLowerCase()) {
		tell(player, 'chat.cmd.error.self');
		return false;
	}
	// Получатель должен быть в сети: иначе деньги ушли бы «фейковому игроку» с его ником
	const target = findPlayer(targetName);
	if (!target) {
		run(player, `tellraw @s ${rawTranslate('chat.cmd.error.offline', targetName)}`);
		return false;
	}
	if (getScore(player, 'money') < amount) {
		tell(player, 'chat.error.no_money');
		return false;
	}
	if (getScore(target, 'money') > 2147483647 - amount) {
		tell(player, 'chat.bank.error.recipient_limit');
		return false;
	}
	const unlock = lockMoneyOperation(player, target);
	if (!unlock) {
		tell(player, 'chat.bank.error.busy');
		return false;
	}
	changeMoney(player, -amount).then(async debited => {
		if (!debited) return tell(player, 'chat.error.no_money');
		if (!await changeMoney(target, amount)) {
			if (!await changeMoney(player, amount)) console.warn('[Shop for Ore] Bank could not refund ' + amount + ' coins to ' + player.name);
			return tell(player, 'chat.bank.error.exchange');
		}
		player.addTag('stat:paid');   // достижение «Щедрая душа» (system/player/achievements.js)
		tell(player, 'chat.bank.sent', target.name, amount);
		tell(target, 'chat.bank.received', player.name, amount);
		run(player, 'playsound note.bell @s');
	}).catch(error => console.warn('[Shop for Ore] Bank transfer: ' + error)).finally(unlock);
	return true;
}

// ======== Роли: уровни доступа к командам и меню ========

// Владелец — хост мира (тег role:owner, до 0.3.0 — host), он один. Хелпера (наблюдение и тюрьма: !tp, !invis, !jail,
// !gm6, !cps, !ac, жалобы, предупреждения CPS и сигналы античита), модератора и администратора назначает
// владелец командой !role, роль хранится тегом role:<id>. Префикс в чате (тег rank:,
// команда !prefix) — отдельное украшение и прав не даёт.
export const ROLES = ['player', 'helper', 'moder', 'admin', 'owner'];

// Цвет ника по роли (в чате и над головой), если у игрока нет своего тега name:
export const ROLE_COLORS = { player: loc_colors.white, helper: loc_colors.dark_aqua, moder: loc_colors.blue, admin: loc_colors.red, owner: loc_colors.dark_red };

// Цвет ника и префикса бота карты
export const BOT_COLOR = loc_colors.white;

/**
 * Роль игрока: 'player' | 'helper' | 'moder' | 'admin' | 'owner'.
 * @param {Player} player
 * @returns {string}
 */
export function getRole(player) {
	// Бот карты (тег bot) — всегда без роли: прав у него нет, в чате у него свой префикс «Бот»
	if (isBot(player)) return 'player';
	if (player.hasTag('role:owner')) return 'owner';
	if (player.hasTag('role:admin')) return 'admin';
	if (player.hasTag('role:moder')) return 'moder';
	if (player.hasTag('role:helper')) return 'helper';
	return 'player';
}

/**
 * Есть ли у игрока роль не ниже указанной (администратор может всё, что модератор, и т. д.).
 * @param {Player} player
 * @param {string} role
 * @returns {boolean}
 */
export function hasRole(player, role) {
	return ROLES.indexOf(getRole(player)) >= ROLES.indexOf(role);
}

// ======== Цвета ника и текста в чате (!color, меню администратора → Игроки → Цвет) ========

// Хранятся тегами chat:name_color:<код> и chat:text_color:<код>, код — символ после «§» (без самого «§»).
// Только цвета, которые есть в 1.19.50 (0–9, a–g); оформление (§l, §o…) не допускается
export const CHAT_COLORS = {
	black: loc_colors.black.slice(1), dark_blue: loc_colors.dark_blue.slice(1), dark_green: loc_colors.dark_green.slice(1), dark_aqua: loc_colors.dark_aqua.slice(1), dark_red: loc_colors.dark_red.slice(1), dark_purple: loc_colors.dark_purple.slice(1), gold: loc_colors.gold.slice(1), gray: loc_colors.gray.slice(1),
	dark_gray: loc_colors.dark_gray.slice(1), blue: loc_colors.blue.slice(1), green: loc_colors.green.slice(1), aqua: loc_colors.aqua.slice(1), red: loc_colors.red.slice(1), light_purple: loc_colors.light_purple.slice(1), yellow: loc_colors.yellow.slice(1), white: loc_colors.white.slice(1), minecoin_gold: loc_colors.minecoin_gold.slice(1)
};
const COLOR_TAG = { name: 'chat:name_color:', text: 'chat:text_color:' };
const CHAT_COLOR_CODES = new Set(Object.values(CHAT_COLORS));

function removeTagsWithPrefix(player, prefix) {
	for (const tag of player.getTags()) if (tag.startsWith(prefix)) player.removeTag(tag);
}

/**
 * Цвет игрока ('§b') для kind = 'name' | 'text' или undefined, если не задан.
 * Цвет роли, которой у игрока нет (например, роль сняли), не применяется.
 */
export function getChatColor(player, kind) {
	const tag = player.getTags().find(t => t.startsWith(COLOR_TAG[kind]));
	const code = tag?.slice(COLOR_TAG[kind].length);
	return code && CHAT_COLOR_CODES.has(code) && colorAllowed(player, code) ? locColor(code) : undefined;
}

/** Задать цвет (код '0'–'g') или снять (undefined). */
export function setChatColor(player, kind, code) {
	removeTagsWithPrefix(player, COLOR_TAG[kind]);
	if (code) player.addTag(COLOR_TAG[kind] + code);
}

// ======== Защита от выдачи себя за персонал (цвет ника, префикс, теги) ========

// Цвета ролей: тёмно-красный — владелец, красный — администратор, синий — модератор. Ник этого цвета
// и префикс с этим цветом или названием роли может быть только у того, у кого роль не ниже.
// Цвет хелпера (тёмно-бирюзовый, §3) не закреплён: его продают в Косметике, а купленное не отбираем — защищено только название
const RESERVED_COLORS = {
	[loc_colors.dark_red.slice(1)]: 'owner',
	[loc_colors.red.slice(1)]: 'admin',
	[loc_colors.blue.slice(1)]: 'moder'
};
// Названия ролей на 4 языках карты (основы слов); «бот» — только целым словом
const ROLE_WORDS = [
	[/владел|власник|owner|propietari|dueñ/i, 'owner'],
	[/админ|адмін|admin/i, 'admin'],
	[/модер|moder/i, 'moder'],
	[/хелпер|helper|ayudante|помічник/i, 'helper'],
	[/(^|[^a-zа-яёіїє])(бот|bot)($|[^a-zа-яёіїє])/i, 'bot']
];

/** Можно ли игроку цвет с кодом code ('0'–'g'). */
export function colorAllowed(player, code) {
	const role = RESERVED_COLORS[code];
	return !role || hasRole(player, role);
}

/**
 * Роль, за которую текст (префикс) выдаёт игрока, если у него этой роли нет: по цвету роли или её названию.
 * @returns {'owner'|'admin'|'moder'|'helper'|'bot'|undefined}
 */
export function impersonatedRole(player, text) {
	for (const [, code] of String(text).matchAll(/§(.)/g)) {
		if (!colorAllowed(player, code.toLowerCase())) return RESERVED_COLORS[code.toLowerCase()];
	}
	const plain = String(text).replace(/§./g, '');
	for (const [re, role] of ROLE_WORDS) {
		if (!re.test(plain)) continue;
		if (role === 'bot' ? !player.hasTag('role:bot') : !hasRole(player, role)) return role;
	}
	return undefined;
}

// ======== Наказания: мут, предупреждения, заморозка, тюрьма (хранятся тегами — переживают перезаход) ========
// state:mute:<время окончания в мс | permanent>, state:warn:<1|2>, state:frozen, state:jail:<… | permanent> (system/security/jail.js)

// Самый длинный срок числом — 30 дней (мут, тюрьма, бан); дольше — permanent
export const MAX_TERM_MINUTES = 30 * 24 * 60;
/**
 * Срок наказания из аргумента команды: «30» или «30m» — минуты, «2h» — часы, «1d» — дни; «permanent» — навсегда.
 * @param {string} arg
 * @returns {number|undefined} минуты, Infinity — навсегда, undefined — не срок
 */
export function parseTerm(arg) {
	const a = String(arg ?? '').toLowerCase();
	if (a === 'permanent' || a === 'perm') return Infinity;
	const m = /^(\d+)([mhd]?)$/.exec(a);
	if (!m) return undefined;
	const minutes = Number(m[1]) * ({ '': 1, m: 1, h: 60, d: 1440 })[m[2]];
	return minutes >= 1 && minutes <= MAX_TERM_MINUTES ? minutes : undefined;
}
/** Срок для сообщения: «90 мин» или «навсегда» — часть rawtext. */
export const termText = (minutes) => minutes === Infinity ? { translate: 'chat.term.permanent' }
	: { rawtext: [{ text: `${minutes} ` }, { translate: 'chat.term.minutes' }] };
const MUTE_TAG = 'state:mute:';
const WARN_TAG = 'state:warn:';

/**
 * Сколько ещё минут игрок в муте (0 — не в муте, Infinity — навсегда). Истёкший мут снимается.
 * @param {Player} player
 * @returns {number}
 */
export function muteMinutesLeft(player) {
	const tag = player.getTags().find(t => t.startsWith(MUTE_TAG));
	if (!tag) return 0;
	// Мут навсегда — до !unmute
	if (tag === MUTE_TAG + 'permanent') return Infinity;
	const left = Number(tag.slice(MUTE_TAG.length)) - Date.now();
	if (!(left > 0)) {
		// Мут истёк сам — тег снимается здесь (проверка в чате и раз в секунду в chat/chat.js) и игроку пишем
		player.removeTag(tag);
		clearIssuer(player, 'mute');
		tell(player, 'chat.cmd.mute.expired');
		return 0;
	}
	return Math.ceil(left / 60000);
}

/**
 * Число предупреждений игрока (тег state:warn:N).
 * @param {Player} player
 * @returns {number}
 */
export function getWarns(player) {
	const tag = player.getTags().find(t => t.startsWith(WARN_TAG));
	return tag ? Number(tag.slice(WARN_TAG.length)) || 0 : 0;
}

// ======== Кто выдал ограничение (мут, заморозку, предупреждения) ========
// Тег state:<вид>_by:<роль> (вид — mute, warn, frozen).
// Снять ограничение может только тот, чья роль не ниже роли выдавшего (владелец — любое).
const issuerTag = (kind) => `state:${kind}_by:`;

/** Роль, выдавшая ограничение, или undefined (старые ограничения — без записи). */
export function getIssuer(target, kind) {
	const prefix = issuerTag(kind);
	return target.getTags().find(t => t.startsWith(prefix))?.slice(prefix.length);
}

export function clearIssuer(target, kind) {
	removeTagsWithPrefix(target, issuerTag(kind));
}

/** Запомнить роль выдавшего. keepHigher — оставить прежнюю, если она старше (предупреждения копятся). */
export function setIssuer(target, kind, role, keepHigher = false) {
	const old = getIssuer(target, kind);
	if (keepHigher && old && ROLES.indexOf(old) > ROLES.indexOf(role)) return;
	clearIssuer(target, kind);
	target.addTag(issuerTag(kind) + role);
}

/** Может ли player снять ограничение kind с target; при отказе сообщает, кто его выдал. */
export function canLift(player, target, kind) {
	const issuer = getIssuer(target, kind);
	if (!issuer || hasRole(player, issuer)) return true;
	run(player, `tellraw @s ${rawTranslateRich('chat.cmd.error.issuer', { translate: `role.${issuer}` })}`);
	return false;
}

// ======== Эмодзи в чате (:имя: → значок шрифта) ========

// Список эмодзи для чата и интерфейса
export const emotes = {
	':smile:': '\ue1f0',
	':rock:': '\ue1f2',
	':sad:': '\ue1f3',
	':angry:': '\ue1f4',
	':happy:': '\ue1f5',
	':trash:': '\ue1f6',
	':clown:': '\ue1f1',
	':cat:': '\ue1f9',
	':hi:': '\ue1e2',
	':ok:': '\ue1e3',
	':feck:': '\ue1e4',
	':like:': '\ue1e0',
	':dislike:': '\ue1e1',
	':skull:': '\ue10e',
	':rskull:': '\ue10f',
	':coin:': '\ue152',
	':lvl:': '\ue153',
	':xp:': '\ue154',
	':rebirth:': '\ue151'
};

// Список эмодзи в виде массива объектов для вывода в интерфейсе
export const emotesList = Object.entries(emotes).map(([name, symbol]) => ({ name, symbol }));

// ======== Точки телепортации для !warp ========

// role — с какой роли точка доступна себе; отправить другого игрока — модератор и выше
// (и не ниже роли точки). Меню сервера → Телепортации показывает все точки роли «игрок».
// Спавн — всегда 0 5 0; шахта — по уровню: 1–15 — основная (у спавна), 16–25 — адская, 26–40 — Пещера.
// vip: true — точка только для VIP (и персонала): VIP-остров с VIP-шахтой и лавкой торговца
// minLevel — с какого уровня точка доступна игроку (персоналу — всегда)
export const WARPS = [
	{ id: 'spawn', role: 'player', pos: [0, 5, 0] },
	{ id: 'mine', role: 'player', pos: (p) => {
		const lvl = getScore(p, 'lvl');
		if (lvl >= 26) return [0, 5, -69];
		if (lvl >= 16) return [0, 5, -33];
		return [0, 5, 0];
	} },
	{ id: 'minigames', role: 'player', pos: [-109, 5, -60] },
	// Арена: случайная точка площадки (system/combat/pvp.js), чтобы игроки не появлялись друг у друга
	{ id: 'pvp', role: 'player', arena: true },
	{ id: 'spleef', role: 'player', pos: [500, 3, 500] },
	{ id: 'tir', role: 'player', pos: [435, -45, 338] },
	// Арена Хранителя (system/boss/boss.js): тоннель за решёткой, с 26 уровня; во время боя закрыта для не-участников
	{ id: 'boss', role: 'player', minLevel: 26, pos: [528, -55, -5] },
	{ id: 'vip', role: 'player', vip: true, pos: [-60, 5, -60] },
	{ id: 'cmd', role: 'admin', pos: [50, 5, 50] }
];

/** Может ли игрок пользоваться точкой: роль не ниже точки, точка VIP — только VIP и персоналу. */
export const warpAllowed = (player, warp) => hasRole(player, warp.role) && (!warp.vip || isVip(player) || hasRole(player, 'helper'))
	&& (!warp.minLevel || getScore(player, 'lvl') >= warp.minLevel || hasRole(player, 'helper'));

/** Описание магазина с текущим балансом обычных монет. */
export const shopBalance = (player, description) => `${description}\n\n%menu.shop.balance ${getScore(player, 'money')} \ue152`;

// ======== Список команд чата: имя, описание (ключ .lang), роль — !help, chat/commands/commands.js ========

// Список команд: описание для !help и минимальная роль (см. ROLES). Обработчик — метод в объекте своей роли
// в chat/commands/: player.js, moderation.js (хелпер, модератор), admin.js; команды владельца — в chat/commands/commands.js.
// Порядок = порядок в !help: по ролям (игрок → владелец), внутри роли — по смыслу
export const commandsList = [
	// ===== Игрок: справка и общение =====
	{
		command: ('!help ' + loc_colors.material_iron + '[' + loc_colors.white + 'command' + loc_colors.material_iron + ']'),
		description: '%chat.help.help',
		role: 'player'
	},
	{
		command: '!rules',
		description: '%chat.help.rules',
		role: 'player'
	},
	{
		command: '!password',
		description: '%chat.help.password',
		role: 'player'
	},
	{
		command: '!emotes',
		description: '%chat.help.emotes',
		role: 'player'
	},
	{
		command: ('!msg ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '> <' + loc_colors.white + 'message' + loc_colors.material_iron + '>'),
		description: '%chat.help.msg',
		role: 'player'
	},
	{
		command: ('!reply ' + loc_colors.material_iron + '<' + loc_colors.white + 'message' + loc_colors.material_iron + '>'),
		description: '%chat.help.reply',
		role: 'player'
	},
	{
		command: ('!clearchat ' + loc_colors.material_iron + '[' + loc_colors.white + 'all' + loc_colors.material_iron + ']'),
		description: '%chat.help.clearchat',
		role: 'player'
	},

	// ===== Игрок: деньги и статистика =====
	{
		command: '!balance',
		description: '%chat.help.balance',
		role: 'player'
	},
	{
		command: ('!pay ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '> <' + loc_colors.white + 'amount' + loc_colors.material_iron + '>'),
		description: '%chat.help.pay',
		role: 'player'
	},
	{
		command: ('!stats ' + loc_colors.material_iron + '[' + loc_colors.white + 'player' + loc_colors.material_iron + ']'),
		description: '%chat.help.stats',
		role: 'player'
	},
	{
		command: ('!top ' + loc_colors.material_iron + '<' + loc_colors.white + 'money' + loc_colors.dark_gray + '/' + loc_colors.white + 'lvl' + loc_colors.dark_gray + '/' + loc_colors.white + 'rebirth' + loc_colors.dark_gray + '/' + loc_colors.white + 'vip_coins' + loc_colors.dark_gray + '/' + loc_colors.white + 'kd' + loc_colors.dark_gray + '/' + loc_colors.white + 'pvp' + loc_colors.dark_gray + '/' + loc_colors.white + 'spleef' + loc_colors.dark_gray + '/' + loc_colors.white + 'boss' + loc_colors.dark_gray + '/' + loc_colors.white + 'boss_time' + loc_colors.material_iron + '>'),
		description: '%chat.help.top',
		role: 'player'
	},
	{
		command: '!online',
		description: '%chat.help.online',
		role: 'player'
	},

	// ===== Игрок: прочее =====
	{
		command: ('!warp ' + loc_colors.material_iron + '[' + loc_colors.white + 'point' + loc_colors.material_iron + '] [' + loc_colors.white + 'player' + loc_colors.material_iron + ']'),
		description: '%chat.help.warp',
		role: 'player'
	},
	{
		command: ('!game ' + loc_colors.material_iron + '[' + loc_colors.white + 'join' + loc_colors.dark_gray + '/' + loc_colors.white + 'leave' + loc_colors.material_iron + '] [' + loc_colors.white + 'game' + loc_colors.material_iron + ']'),
		description: '%chat.help.game',
		role: 'player'
	},
	{
		command: ('!report ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '> <' + loc_colors.white + 'reason' + loc_colors.material_iron + '>'),
		description: '%chat.help.report',
		role: 'player'
	},

	// ===== Хелпер: наблюдение (модератор и выше — тоже) =====
	{
		command: ('!cps ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '>'),
		description: '%chat.help.cps',
		role: 'helper'
	},
	{
		command: ('!ac ' + loc_colors.material_iron + '[' + loc_colors.white + 'player' + loc_colors.material_iron + ']'),
		description: '%chat.help.ac',
		role: 'helper'
	},
	{
		command: ('!jail ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '> <' + loc_colors.white + 'time' + loc_colors.dark_gray + '/' + loc_colors.white + 'permanent' + loc_colors.material_iron + '> [' + loc_colors.white + 'reason' + loc_colors.material_iron + ']'),
		description: '%chat.help.jail',
		role: 'helper'
	},
	{
		command: ('!unjail ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '>'),
		description: '%chat.help.unjail',
		role: 'helper'
	},
	{
		command: ('!tp ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.dark_gray + '/' + loc_colors.white + 'player player' + loc_colors.dark_gray + '/' + loc_colors.white + 'x y z [dim]' + loc_colors.material_iron + '>'),
		description: '%chat.help.tp',
		role: 'helper'
	},
	{
		command: ('!invis ' + loc_colors.material_iron + '[' + loc_colors.white + 'on' + loc_colors.dark_gray + '/' + loc_colors.white + 'off' + loc_colors.material_iron + ']'),
		description: '%chat.help.invis',
		role: 'helper'
	},
	{
		command: ('!gm6 ' + loc_colors.material_iron + '[' + loc_colors.white + 'player' + loc_colors.material_iron + ']'),
		description: '%chat.help.gm6',
		role: 'helper'
	},

	// ===== Модератор: наказания =====
	{
		command: ('!kick ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '> [' + loc_colors.white + 'reason' + loc_colors.material_iron + ']'),
		description: '%chat.help.kick',
		role: 'moder'
	},
	{
		command: ('!mute ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '> <' + loc_colors.white + 'time' + loc_colors.dark_gray + '/' + loc_colors.white + 'permanent' + loc_colors.material_iron + '> [' + loc_colors.white + 'reason' + loc_colors.material_iron + ']'),
		description: '%chat.help.mute',
		role: 'moder'
	},
	{
		command: ('!unmute ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '>'),
		description: '%chat.help.unmute',
		role: 'moder'
	},
	{
		command: ('!warn ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '> <' + loc_colors.white + 'reason' + loc_colors.material_iron + '>'),
		description: '%chat.help.warn',
		role: 'moder'
	},
	{
		command: ('!unwarn ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '> [' + loc_colors.white + 'amount' + loc_colors.dark_gray + '/' + loc_colors.white + 'all' + loc_colors.material_iron + ']'),
		description: '%chat.help.unwarn',
		role: 'moder'
	},
	{
		command: ('!freeze ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '>'),
		description: '%chat.help.freeze',
		role: 'moder'
	},
	{
		command: ('!unfreeze ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '>'),
		description: '%chat.help.unfreeze',
		role: 'moder'
	},

	// ===== Модератор: перемещение и наблюдение =====
	{
		command: ('!tphere ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '>'),
		description: '%chat.help.tphere',
		role: 'moder'
	},

	// ===== Администратор: режимы =====
	{
		command: ('!gm1 ' + loc_colors.material_iron + '[' + loc_colors.white + 'player' + loc_colors.material_iron + ']'),
		description: '%chat.help.gm1',
		role: 'admin'
	},
	{
		command: ('!gm2 ' + loc_colors.material_iron + '[' + loc_colors.white + 'player' + loc_colors.material_iron + ']'),
		description: '%chat.help.gm2',
		role: 'admin'
	},
	{
		command: ('!fly ' + loc_colors.material_iron + '[' + loc_colors.white + 'on' + loc_colors.dark_gray + '/' + loc_colors.white + 'off' + loc_colors.material_iron + '] [' + loc_colors.white + 'player' + loc_colors.material_iron + ']'),
		description: '%chat.help.fly',
		role: 'admin'
	},

	// ===== Администратор: мир и сервер =====
	{
		command: ('!timeset ' + loc_colors.material_iron + '<' + loc_colors.white + 'time' + loc_colors.dark_gray + '/' + loc_colors.white + '0-24000' + loc_colors.material_iron + '>'),
		description: '%chat.help.timeset',
		role: 'admin'
	},
	{
		command: ('!event ' + loc_colors.material_iron + '<' + loc_colors.white + 'haste' + loc_colors.dark_gray + '/' + loc_colors.white + 'rain' + loc_colors.dark_gray + '/' + loc_colors.white + 'gift' + loc_colors.dark_gray + '/' + loc_colors.white + 'mythic' + loc_colors.material_iron + '>'),
		description: '%chat.help.event',
		role: 'admin'
	},
	{
		command: ('!boost ' + loc_colors.material_iron + '<' + loc_colors.white + 'x2' + loc_colors.dark_gray + '/' + loc_colors.white + 'x4' + loc_colors.material_iron + '> [' + loc_colors.white + 'minutes' + loc_colors.material_iron + '] ' + loc_colors.dark_gray + '| ' + loc_colors.white + 'magnet ' + loc_colors.material_iron + '[' + loc_colors.white + 'player' + loc_colors.material_iron + '] [' + loc_colors.white + 'minutes' + loc_colors.material_iron + '] ' + loc_colors.dark_gray + '| ' + loc_colors.white + 'stop'),
		description: '%chat.help.boost',
		role: 'admin'
	},
	{
		command: ('!say ' + loc_colors.material_iron + '<' + loc_colors.white + 'message' + loc_colors.material_iron + '>'),
		description: '%chat.help.say',
		role: 'admin'
	},
	{
		command: ('!ban ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '> [' + loc_colors.white + 'time' + loc_colors.dark_gray + '/' + loc_colors.white + 'permanent' + loc_colors.material_iron + '] [' + loc_colors.white + 'reason' + loc_colors.material_iron + ']'),
		description: '%chat.help.ban',
		role: 'admin'
	},
	{
		command: ('!unban ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.dark_gray + '/' + loc_colors.white + 'number' + loc_colors.material_iron + '>'),
		description: '%chat.help.unban',
		role: 'admin'
	},
	{
		command: '!banlist',
		description: '%chat.help.banlist',
		role: 'admin'
	},

	// ===== Администратор: игроки и данные =====
	{
		command: ('!scoreboard ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '> <' + loc_colors.white + 'add' + loc_colors.dark_gray + '/' + loc_colors.white + 'remove' + loc_colors.dark_gray + '/' + loc_colors.white + 'set' + loc_colors.dark_gray + '/' + loc_colors.white + 'get' + loc_colors.dark_gray + '/' + loc_colors.white + 'list' + loc_colors.dark_gray + '/' + loc_colors.white + 'reset' + loc_colors.material_iron + '> [' + loc_colors.white + 'objective' + loc_colors.material_iron + '] [' + loc_colors.white + 'amount' + loc_colors.material_iron + '] ' + loc_colors.dark_gray + '| ' + loc_colors.white + 'objectives'),
		description: '%chat.help.scoreboard',
		role: 'admin'
	},
	{
		command: ('!tag ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '> <' + loc_colors.white + 'add' + loc_colors.dark_gray + '/' + loc_colors.white + 'remove' + loc_colors.dark_gray + '/' + loc_colors.white + 'list' + loc_colors.material_iron + '> [' + loc_colors.white + 'tag' + loc_colors.material_iron + ']'),
		description: '%chat.help.tag',
		role: 'admin'
	},
	{
		command: ('!achievement ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '> <' + loc_colors.white + 'list' + loc_colors.dark_gray + '/' + loc_colors.white + 'grant' + loc_colors.dark_gray + '/' + loc_colors.white + 'revoke' + loc_colors.material_iron + '> [' + loc_colors.white + 'id' + loc_colors.material_iron + ']'),
		description: '%chat.help.achievement',
		role: 'admin'
	},
	{
		command: ('!color ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '> <' + loc_colors.white + 'name' + loc_colors.dark_gray + '/' + loc_colors.white + 'text' + loc_colors.material_iron + '> <' + loc_colors.white + 'color' + loc_colors.dark_gray + '/' + loc_colors.white + 'reset' + loc_colors.material_iron + '>'),
		description: '%chat.help.color',
		role: 'admin'
	},
	{
		command: ('!prefix ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '> <' + loc_colors.white + 'set' + loc_colors.dark_gray + '/' + loc_colors.white + 'take' + loc_colors.dark_gray + '/' + loc_colors.white + 'list' + loc_colors.dark_gray + '/' + loc_colors.white + 'clear' + loc_colors.material_iron + '> [' + loc_colors.white + 'prefix' + loc_colors.material_iron + ']'),
		description: '%chat.help.prefix',
		role: 'admin'
	},

	// ===== Администратор: предметы и бот =====
	{
		command: ('!stick ' + loc_colors.material_iron + '[' + loc_colors.white + 'player' + loc_colors.material_iron + ']'),
		description: '%chat.help.stick',
		role: 'admin'
	},
	{
		command: ('!bot ' + loc_colors.material_iron + '[' + loc_colors.white + 'spawn' + loc_colors.material_iron + '|' + loc_colors.white + 'despawn' + loc_colors.material_iron + '|' + loc_colors.white + 'settings' + loc_colors.material_iron + ']'),
		description: '%chat.help.bot',
		role: 'admin'
	},
	{
		command: ('!debug ' + loc_colors.material_iron + '[' + loc_colors.white + 'player' + loc_colors.material_iron + ']'),
		description: '%chat.help.debug',
		role: 'admin'
	},

	// ===== Владелец =====
	{
		command: ('!worldedit ' + loc_colors.material_iron + '[' + loc_colors.white + 'action' + loc_colors.material_iron + ']'),
		description: '%chat.help.worldedit',
		role: 'owner'
	},
	{
		command: ('!role ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '> <' + loc_colors.white + 'player' + loc_colors.dark_gray + '/' + loc_colors.white + 'helper' + loc_colors.dark_gray + '/' + loc_colors.white + 'moder' + loc_colors.dark_gray + '/' + loc_colors.white + 'admin' + loc_colors.material_iron + '>'),
		description: '%chat.help.role',
		role: 'owner'
	},
	{
		command: '!roles',
		description: '%chat.help.roles',
		role: 'owner'
	},
	{
		command: ('!resetpass ' + loc_colors.material_iron + '<' + loc_colors.white + 'player' + loc_colors.material_iron + '>'),
		description: '%chat.help.resetpass',
		role: 'owner'
	},
	{
		command: ('!wipe ' + loc_colors.material_iron + '[' + loc_colors.white + 'confirm' + loc_colors.material_iron + ']'),
		description: '%chat.help.wipe',
		role: 'owner'
	},
	{
		command: ('!resetoffline ' + loc_colors.material_iron + '[' + loc_colors.white + 'confirm' + loc_colors.material_iron + ']'),
		description: '%chat.help.resetoffline',
		role: 'owner'
	}
];
