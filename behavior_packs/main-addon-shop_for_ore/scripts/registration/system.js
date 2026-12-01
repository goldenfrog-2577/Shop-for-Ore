// --- Система регистрации и логина игроков ---
// Добавляет нужные теги при входе и блокирует действия до прохождения логина/регистрации

import { tellText, run, isBot, isPending } from '../utils.js';
import { saveRegistryProfile } from '../system/player/registry.js';
import { world, system, InputPermissionCategory } from '@minecraft/server';
import { LoginUI, loginLockSeconds } from './login.js';
import { RegisterUI } from './register.js';
import { hasPassword } from './password.js';
import { migratePlayer } from '../system/core/migrate.js';
import { applyOfflineReset } from '../system/core/offline_reset.js';

// Через сколько тиков после входа показывать форму (и повторять, пока игрок не вошёл)
const FORM_DELAY_TICKS = 40;
// Эффекты блокировки: длинные (60 с) и обновляются раз в 10 с — слепота в Bedrock начинает рассеиваться
// в конце действия, и с короткими эффектами экран на мгновение «проглядывал».
// После входа эффекты снимает unlockPlayer()
const AUTH_MOVEMENT = 'sfo:auth_movement';
const EFFECT_SECONDS = 60;
const EFFECT_REFRESH_TICKS = 200;

// Тики ожидания по имени игрока
const waitTicks = new Map();
// Игроки, у которых сейчас открыта форма, — чтобы не открывать её поверх
const formOpen = new Set();

/**
 * Снять эффекты блокировки после входа или регистрации. Замедление у замороженного (!freeze) не трогаем:
 * это его наказание, а не блокировка входа.
 */
export function unlockPlayer(player) {
	releaseMovement(player, true);
	saveRegistryProfile(player);
	run(player, 'effect @s blindness 0');
	if (!player.hasTag('state:frozen')) run(player, 'effect @s slowness 0');
}

// Снять блокировку движения, если она была поставлена (тег auth_movement) — иначе игроки могли бы застрять в замедлении
function releaseMovement(player, afterAuth = false) {
	if (player.hasTag('state:frozen')) {
		if (afterAuth && !player.inputPermissions.isPermissionCategoryEnabled(InputPermissionCategory.Movement)) {
			player.addTag(AUTH_MOVEMENT);
		}
		return;
	}
	if (!afterAuth && !player.hasTag(AUTH_MOVEMENT)) return;
	player.inputPermissions.setPermissionCategory(InputPermissionCategory.Movement, true);
	player.removeTag(AUTH_MOVEMENT);
}

/** Может ли игрок войти по паролю (иначе ему нужна регистрация) */
function canLogin(player) {
	return player.hasTag('auth:done') && hasPassword(player);
}

// При входе игрока: определяем, что ему показывать — логин или регистрацию.
// Ставим ровно один из тегов auth:login/auth:register: в мире встречались игроки
// с обоими сразу — старый код показывал им две формы одновременно
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
	if (!initialSpawn || !player.isValid) return;
	if (isBot(player)) return;
	// Не был в сети во время !resetoffline — все теги снимаются (до проверки пароля: регистрация заново)
	applyOfflineReset(player);
	// Старые названия тегов (до 0.3.0) — сразу на новые, иначе зарегистрированный игрок попал бы на регистрацию
	migratePlayer(player);
	// Кик админ-палкой (событие server:kick в player.json) ставит тег state:kick, из-за которого
	// игрок исчезает с сервера. Тег снимаем при входе — иначе кик действовал бы как вечный бан
	player.removeTag('state:kick');
	// Старые аккаунты (эпоха Omlet Arcade): auth:done есть, а пароля нет —
	// войти невозможно, поэтому просим задать пароль заново. Прогресс не трогаем
	if (player.hasTag('auth:done') && !hasPassword(player)) {
		player.removeTag('auth:done');
		tellText(player, '\n%chat.account.legacy\n ');
	}
	if (canLogin(player)) {
		player.removeTag('auth:register');
		player.addTag('auth:login');
	} else {
		player.removeTag('auth:login');
		player.addTag('auth:register');
	}
});

// Игроки, которые ещё не вошли, не могут ломать блоки, использовать предметы и взаимодействовать с сущностями.
const needsLogin = player => player?.typeId === 'minecraft:player' && isPending(player);
function blockBeforeLogin(event) {
	if (needsLogin(event.player)) event.cancel = true;
}
world.beforeEvents.playerBreakBlock.subscribe(blockBeforeLogin);
world.beforeEvents.playerInteractWithBlock.subscribe(blockBeforeLogin);
world.beforeEvents.playerInteractWithEntity.subscribe(blockBeforeLogin);
world.beforeEvents.itemUse.subscribe(event => {
	if (needsLogin(event.source)) event.cancel = true;
});
world.beforeEvents.entityHurt.subscribe(event => {
	if (needsLogin(event.hurtEntity) || needsLogin(event.damageSource.damagingEntity)) event.cancel = true;
});

// При выходе игрока забываем его состояние (иначе «открытая форма» могла бы зависнуть до перезапуска)
world.afterEvents.playerLeave.subscribe((data) => {
	waitTicks.delete(data.playerName);
	formOpen.delete(data.playerName);
});

/**
 * Показывает форму и запоминает, что она открыта, пока игрок её не закроет.
 * @param {Player} player
 * @param {(player: Player) => Promise<any>} showForm
 */
function openForm(player, showForm) {
	formOpen.add(player.name);
	const name = player.name;
	Promise.resolve().then(() => showForm(player)).catch(error => {
		if (player.isValid) console.warn('[Shop for Ore] Account form failed: ' + error);
	}).finally(() => formOpen.delete(name));
}

// Каждый тик работаем только с игроками, которые ещё не вошли.
let tickCounter = 0;
system.runInterval(() => {
	tickCounter++;
	for (const player of world.getPlayers()) {
		if (isBot(player)) {
			waitTicks.delete(player.name);
			// Бот в свой первый тик мог получить тег входа от functions/system/session (тег бота ставится позже) — снять
			if (player.hasTag('auth:login')) player.removeTag('auth:login');
			if (player.hasTag('auth:register')) player.removeTag('auth:register');
			continue;
		}
		const needLogin = player.hasTag('auth:login');
		const needRegister = player.hasTag('auth:register');
		if (!needLogin && !needRegister) {
			waitTicks.delete(player.name);
			releaseMovement(player);
			continue;
		}

		const firstSeen = !waitTicks.has(player.name);
		const waited = (waitTicks.get(player.name) ?? 0) + 1;

		// Эффекты блокировки управления: сразу и затем раз в EFFECT_REFRESH_TICKS тиков (10 с)
		if (firstSeen || tickCounter % EFFECT_REFRESH_TICKS === 0) {
			if (player.inputPermissions.isPermissionCategoryEnabled(InputPermissionCategory.Movement)) {
				player.addTag(AUTH_MOVEMENT);
				player.inputPermissions.setPermissionCategory(InputPermissionCategory.Movement, false);
			}
			run(player, `effect @s slowness ${EFFECT_SECONDS} 255 true`);
			run(player, `effect @s blindness ${EFFECT_SECONDS} 255 true`);
		}

		// Через 40 тиков показываем форму; если игрок не вошёл — покажем снова ещё через 40
		if (waited >= FORM_DELAY_TICKS) {
			waitTicks.set(player.name, 0);
			// После 5 неверных паролей подряд — минута паузы (registration/login.js): форма входа не показывается
			if (!formOpen.has(player.name) && !(canLogin(player) && loginLockSeconds(player) > 0)) {
				// Форма выбирается по состоянию аккаунта, а не по тегу: даже если остались оба тега,
				// показывается одна форма
				openForm(player, canLogin(player) ? LoginUI : RegisterUI);
			}
		} else {
			waitTicks.set(player.name, waited);
		}
	}
});