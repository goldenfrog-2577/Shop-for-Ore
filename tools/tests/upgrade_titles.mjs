// Плашки перехода: VIP — после покупки; ребитх — «было >> стало» для каждого возможного ребитха (1…5)
import fs from 'node:fs'; import assert from 'node:assert/strict';
const fn = name => fs.readFileSync(new URL(`../../behavior_packs/main-addon-shop_for_ore/functions/upgrade/${name}.mcfunction`, import.meta.url), 'utf8');
const vip = fn('upgrade_vip'), rebirth = fn('upgrade_rebirth');
assert.match(vip, /^execute as @s\[tag=sys:buy_ok\] run title @s title 40 §i>>§a VIP$/m);
const max = Number(rebirth.match(/rebirth=(\d+)\.\.\}\]/)[1]);
const shown = [...rebirth.matchAll(/scores=\{rebirth=(\d+)\}\] run title @s title (\d+) §i>>§d (\d+)$/gm)].map(m => [+m[1], +m[2], +m[3]]);
assert.deepEqual(shown, Array.from({ length: max }, (_, i) => [i + 1, i, i + 1]));
assert.ok(rebirth.indexOf('scoreboard players add @s[tag=sys:rebirth_now] rebirth 1') < rebirth.indexOf('run title @s title 0'), 'title after the counter grows');
console.log('PASS: VIP and rebirth transition titles.');