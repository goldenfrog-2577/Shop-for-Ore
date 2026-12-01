import assert from 'node:assert/strict';
import fs from 'node:fs';

const bp = new URL('../../behavior_packs/main-addon-shop_for_ore/', import.meta.url);
const npcMenu = fs.readFileSync(new URL('functions/fallback/npc_menu.mcfunction', bp), 'utf8');
const activeReturns = [...npcMenu.matchAll(/^execute if score fallback system matches 1 as @e\[type=npc,tag=(npc:[a-z0-9_]+)\] at @s unless entity @a\[r=6,hasitem=\{item=minecraft:compass,location=slot.weapon.mainhand\}\] run tp @s .+$/gm)]
	.map(([, tag]) => tag);
const shutdownReturns = [...npcMenu.matchAll(/^execute if score fallback system matches 0 as @e\[type=npc,tag=(npc:[a-z0-9_]+)\] at @s run tp @s .+$/gm)]
	.map(([, tag]) => tag);

assert.ok(activeReturns.length > 0, 'fallback NPCs must stay near compass holders while fallback is active');
assert.deepEqual(shutdownReturns, activeReturns, 'every NPC must return home unconditionally when fallback ends');

// Звуки как в меню сервера: клик на каждую кнопку, подтверждение у настроек и телепортов
const dialogue = JSON.parse(fs.readFileSync(new URL('dialogue/fallback_menu.json', bp), 'utf8'));
const buttons = dialogue['minecraft:npc_dialogue'].scenes.flatMap(s => s.buttons);
assert.ok(buttons.length > 20);
for (const b of buttons) assert.equal(b.commands[0], '/execute as @initiator at @s run function ui/menu_click');
const settings = dialogue['minecraft:npc_dialogue'].scenes.find(s => s.scene_tag === 'fb_particles').buttons;
assert.ok(settings.slice(0, 2).every(b => b.commands.includes('/execute as @initiator at @s run function ui/menu_success')));
assert.match(fs.readFileSync(new URL('functions/ui/menu_click.mcfunction', bp), 'utf8'), /playsound random\.pop @s\[tag=!player:menu_click_off\]/);