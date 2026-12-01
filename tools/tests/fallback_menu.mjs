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
