// --- UI регистрации нового игрока ---
// Форму вызывает registration/system.js

import { tellText, run, menuFeedback, loc_colors } from '../utils.js';
import { modal } from '../menu/common/forms.js';
import { PASSWORD_MIN, PASSWORD_MAX, setPassword } from './password.js';
import { unlockPlayer } from './system.js';

/**
 * Показывает форму регистрации игроку.
 * @param {Player} player
 * @returns {Promise<void>} завершается, когда игрок закрыл форму
 */
export function RegisterUI(player) {
	const register = modal('%account.register.title')
		// В форме у ключей нет параметров: ник — в начале («Ник, приветствую…»), так порядок слов верен во всех языках
		.textField(`\n${loc_colors.white}${player.name}${loc_colors.reset}${loc_colors.material_iron}, %account.login.intro`, '%account.login.placeholder')
		.toggle('%account.register.agree', { defaultValue: false });
	return register.show(player).then(r => {
		// Форма закрыта — через ~2 с она покажется снова
		if (!r.formValues) return;
		const password = String(r.formValues[0] ?? '').trim();
		// Если игрок не подтвердил правила
		if (r.formValues[1] !== true) {
			tellText(player, '\n%chat.account.error.no_cheats\n ');
			menuFeedback(player, true);
			return;
		}
		// Пустой или слишком длинный пароль не принимаем
		if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
			tellText(player, '\n%chat.account.error.password_length\n ');
			menuFeedback(player, true);
			return;
		}
		// Теги ставим синхронно и в правильном порядке: сначала пароль (соль + хеш), потом auth:done —
		// иначе при ошибке (например, кавычка в пароле) игрок стал бы «зарегистрированным» без пароля
		setPassword(player, password);
		player.addTag('auth:done');
		player.removeTag('auth:register');
		unlockPlayer(player);
		// Приветствие: пароль остаётся только в форме и сохранённом хеше.
		tellText(player, '\n%account.register.greeting\n%account.register.welcome\n%account.register.feature.1\n%account.register.feature.2\n%account.register.feature.3\n%account.register.feature.4\n%account.register.menu\n\n%account.register.remember\n ',
			{ 'account.register.greeting': [player.name] });
		if (!player.hasTag('player:menu_success_off')) run(player, 'playsound random.levelup @s');
	});
}