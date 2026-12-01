// Награды достижения перечисляются через запятую, последняя — через союз ach.reward.and («и» / «&»)
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
import { withColors } from './helpers/color_palette.mjs';
const src = fs.readFileSync(new URL('../../behavior_packs/main-addon-shop_for_ore/scripts/system/player/achievements.js', import.meta.url), 'utf8');
const fn = src.match(/export function rewardText[\s\S]*?\n\}\n/)[0].replace('export ', '');
const ctx = withColors({ COIN: 'C', VIP_COIN: 'V', XP: 'X', itemName: id => id.replace('minecraft:', '') });
vm.runInNewContext(fn + '\nglobalThis.rewardText = rewardText;', ctx);
const flat = r => ctx.rewardText(r).map(p => p.translate ? `<${p.translate}>` : p.text.replace(/§./g, '')).join('');
assert.equal(flat({ money: 100 }), '+100 C');
assert.equal(flat({ money: 100, xp: 5 }), '+100 C <ach.reward.and> +5 X');
assert.equal(flat({ money: 100, vip_coins: 2, items: [['minecraft:golden_apple', 3]] }), '+100 C, +2 V <ach.reward.and> 3× <ach.item.golden_apple>');
for (const [lang, word] of [['ru_RU', 'и'], ['en_US', '&'], ['uk_UA', 'і'], ['es_ES', 'y']]) {
	const text = fs.readFileSync(new URL(`../../resource_packs/main-rp-shop_for_ore/texts/${lang}.lang`, import.meta.url), 'utf8');
	assert.match(text, new RegExp(`^ach\\.reward\\.and=§i${word}\\r?$`, 'm'));
}
console.log('PASS: achievement rewards joined with commas and a localized «and».');