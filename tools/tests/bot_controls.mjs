import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
import { withColors } from './helpers/color_palette.mjs';
const bp=new URL('../../behavior_packs/main-addon-shop_for_ore/',import.meta.url);
const load=p=>fs.readFileSync(new URL(p,bp),'utf8').replace(/^import .*;\r?\n/gm,'').replace(/\bexport (?=(?:async )?function|const)/g,'');
const event=()=>({handlers:[],subscribe(fn){this.handlers.push(fn);}});
const events=Object.fromEntries(['tick','entityHurt','playerLeave','playerSpawn','worldLoad','beforeChat'].map(k=>[k,event()]));
const dim={id:'overworld'},mk=(name,tags=[])=>{const p={name,id:name,typeId:'minecraft:player',dimension:dim,location:{x:0,y:1,z:0},tags:new Set(tags),hasTag:t=>p.tags.has(t),addTag:t=>p.tags.add(t),removeTag:t=>p.tags.delete(t),getTags:()=>[...p.tags]};return p;};
const bot=mk('Bot',['sys:bot','role:bot']),human=mk('Human',['player:pvp','auth:done','sys:guided']);human.location.x=50;
const calls=[],commands=[],props={},clock={now:()=>1000};
for(const method of ['navigateToEntity','navigateToLocation','lookAtEntity','stopMoving','stopBreakingBlock','attackEntity','jump','setRotation'])bot[method]=(...args)=>calls.push([method,...args]);
bot.getComponent=()=>({currentValue:20,resetToMaxValue(){}});
const ctx={connectBot(){},system:{runInterval:fn=>events.tick.subscribe(fn)},world:{afterEvents:events,getPlayers:()=>[bot,human].values(),getDynamicProperty:k=>props[k],setDynamicProperty:(k,v)=>props[k]=v},Location:class{constructor(x,y,z){Object.assign(this,{x,y,z});}},Vector:class{constructor(x,y,z){Object.assign(this,{x,y,z});}},BlockLocation:class{},DynamicPropertiesDefinition:class{},Date:clock,
	isAir:id=>!id||id==='minecraft:air',isSolid:id=>id==='minecraft:stone',getBot:()=>bot,isBot:p=>p.hasTag('sys:bot')||p.hasTag('role:bot'),isPending:()=>false,getScore:()=>10,findPlayer:n=>n===human.name?human:undefined,
	run:(p,c)=>commands.push(c),onBotSpawned(){},onBotRemoved(){},freezePlayer(){},unfreezePlayer(){},showHudLine(){},getGame(){},gameOf(){},leaveGame(){},joinGame(){return true;},teleportToArena:p=>p.addTag('player:pvp')};
vm.runInNewContext(load('scripts/system/bot/bot.js')+'\nglobalThis.botApi={setBotMode,startBotGuide,canGuidePlayer};',withColors(ctx));
const tick=n=>{for(let i=0;i<n;i++)for(const fn of events.tick.handlers)fn();};
ctx.botApi.setBotMode('follow',{target:'Human'});tick(20);assert.ok(calls.some(c=>c[0]==='navigateToEntity'));assert.ok(!commands.some(c=>c.startsWith('tp ')),'distant target starts with walking');
for(let i=0;i<10;i++){bot.location.x+=0.5;tick(10);}assert.ok(!commands.some(c=>c.startsWith('tp ')),'progress avoids teleport');
tick(220);assert.ok(commands.some(c=>c.startsWith('tp ')),'stuck recovery eventually works');assert.ok(!calls.some(c=>c[0]==='jump'),'flat stuck follow never jumps');
human.location.x=bot.location.x+2;ctx.botApi.setBotMode('spar',{level:4});calls.length=0;tick(40);assert.ok(calls.filter(c=>c[0]==='attackEntity').length>=15);assert.ok(calls.some(c=>c[0]==='jump'));assert.ok(calls.some(c=>c[0]==='navigateToLocation'),'hardest bot circles its target');

// A real bow uses the selected slot, holds the draw for 20 ticks and checks the line again at release.
bot.selectedSlotIndex = 2;
bot.headLocation = { ...bot.location, y: bot.location.y + 1.62 };
human.location.x = bot.location.x + 10;
bot.getHeadLocation = () => bot.headLocation;
human.getHeadLocation = () => human.headLocation;
human.headLocation = { ...human.location, y: human.location.y + 1.62 };
bot.getComponent = type => type === 'inventory'
	? { container: { getItem: slot => slot === 2 ? { typeId: 'minecraft:bow' } : undefined } }
	: { currentValue: 20, resetToMaxValue() {} };
let wall = false, ammo = true;
dim.getBlockFromRay = (from, direction, options) => {
	assert.equal(from, bot.headLocation);
	assert.equal(direction.x, 1);
	assert.ok(options.maxDistance > 9 && options.maxDistance < 10);
	return wall ? { typeId: 'minecraft:stone' } : undefined;
};
bot.useItemInSlot = slot => { calls.push(['draw', slot]); return ammo; };
bot.stopUsingItem = () => calls.push(['release', bot.selectedSlotIndex]);
ctx.botApi.setBotMode('spar', { level: 2 });
calls.length = 0;
tick(1);
assert.deepEqual(calls.filter(c => c[0] === 'draw'), [['draw', 2]]);
tick(19);
assert.ok(!calls.some(c => c[0] === 'release'));
tick(1);
assert.deepEqual(calls.filter(c => c[0] === 'release'), [['release', 2]]);
tick(10);
wall = true;
calls.length = 0;
tick(20);
assert.deepEqual(calls.filter(c => c[0] === 'release'), [['release', 3]], 'release only after changing the bow slot');
assert.equal(bot.selectedSlotIndex, 2, 'the configured slot is restored');
wall = false;
ammo = false;
calls.length = 0;
tick(24);
assert.ok(calls.some(c => c[0] === 'draw'));
assert.ok(calls.some(c => c[0] === 'navigateToEntity'), 'failed draw falls back to approaching');
assert.ok(!calls.some(c => c[0] === 'release'));
assert.equal(ctx.botApi.startBotGuide(human), 'chat.admin.bot.error.guide_busy');

ctx.botApi.setBotMode('idle');
human.location.x = bot.location.x + 2;
assert.ok(human.hasTag('sys:guided'), 'this player has already had the automatic guide');
assert.equal(ctx.botApi.startBotGuide(bot), 'chat.admin.bot.error.guide_target');
assert.equal(ctx.botApi.startBotGuide(human), undefined);
assert.equal(ctx.botApi.startBotGuide(human), 'chat.admin.bot.error.guide_busy');
const delivered = [];
ctx.run = (player, command) => { if (command.startsWith('tellraw ')) delivered.push({ player, command }); };
tick(214);
assert.equal(delivered.length, 4);
assert.ok(delivered.every((m, i) => m.player === human && m.command.includes('bot.guide.' + (i + 1))));
assert.equal(ctx.botApi.startBotGuide(human), undefined, 'an administrator can assign the guide again');
human.dimension = { id: 'nether' };
tick(1);
assert.equal(delivered.length, 4, 'the guide stops if the player changes dimension');
human.dimension = dim;

// Dummy HUD blocks lower-priority arena updates for its lease, then releases them.
let now=1000;const hud={world:{afterEvents:{playerLeave:event()}},Date:{now:()=>now},run:(p,c)=>commands.push(c)};
vm.runInNewContext(load('scripts/system/ui/toast.js')+'\nglobalThis.line=showHudLine;',withColors(hud));
assert.equal(hud.line(human,[],{priority:10,source:'dummy'}),true);assert.equal(hud.line(human,[]),false);now+=2001;assert.equal(hud.line(human,[]),true);
// Join a running game as an additional participant; humans still cannot join late.
const miniEvents=new Proxy({}, {get:(o,k)=>o[k]??(o[k]=event())});let starts=0;
const mini={world:{afterEvents:miniEvents,getPlayers:()=>[bot,human].values()},system:{runInterval(){},run(){}},run(){},tell(){},rawTranslateRich:()=> '{}',isPending:()=>false,isBot:ctx.isBot,findPlayer:n=>n===bot.name?bot:human,
	isJailed:()=>false,jailMinutesLeft:()=>0,combatSecondsLeft:()=>0,teleportToArena:()=>starts++,showTitle(){}};
vm.runInNewContext(load('scripts/system/minigames/minigames.js')+'\nglobalThis.games={getGame,joinGame};',withColors(mini));
const g=mini.games.getGame('pvp_ffa');g.phase='running';g.seconds=40;g.players.add(human.name);g.alive.add(human.name);
assert.equal(mini.games.joinGame(bot,'pvp_ffa',{allowBot:true}),true);assert.ok(g.alive.has(bot.name));assert.equal(g.joinedAt.get(bot.name),40);assert.equal(starts,1);
const third=mk('Third');assert.equal(mini.games.joinGame(third,'pvp_ffa'),false);
assert.ok(calls.filter(c=>c[0].startsWith('navigate')).every(c=>c[2]<=1),'navigation respects API speed bounds');
// Bot prefix survives a separately assigned role and arbitrary custom ranks.
bot.addTag('role:owner');bot.addTag('rank:Fake');const chatCommands=[];
const chat={world:{beforeEvents:{chatSend:events.beforeChat},afterEvents:events,getDimension:()=>({})},system:{runInterval(){}},getScore:()=>7,isBot:ctx.isBot,isPending:()=>false,getRole:()=> 'player',ROLE_COLORS:{owner:'§4',player:'§f'},BOT_COLOR:'§f',getChatColor:()=>undefined,impersonatedRole:()=>undefined,emotes:{},run:(p,c)=>chatCommands.push(c),isVip:()=>false,censor:s=>s,LEVEL_RANK_RE:/^rank:(§r\d+\ue153?|§aVIP)$/};
vm.runInNewContext(load('scripts/chat/chat.js')+'\nglobalThis.chat=sendChatMessage;',withColors(chat));chat.chat(bot,'hello');
const message=chatCommands.at(-1);assert.ok(message.includes('role.tag.bot'));assert.ok(message.includes('§4Bot'));assert.ok(message.includes('7'));assert.ok(!message.includes('Fake'));assert.ok(!message.includes('role.tag.owner'));
// Порядок префиксов (владелец): роль → Меломан → свои префиксы → уровень или VIP последним, как бы ни шли теги
{const tags=['rank:§r12\ue153','rank:§bПро','music:collector','rank:§cАс'];const human={name:'Alex',hasTag:t=>tags.includes(t),getTags:()=>tags};
chat.chat(human,'hi');const m=JSON.parse(chatCommands.at(-1).slice('tellraw @a '.length)).rawtext;const text=JSON.stringify(m);
const at=s=>text.indexOf(s);assert.ok(at('role.tag.player')<at('rank.collector')&&at('rank.collector')<at('§bПро')&&at('§bПро')<at('§cАс')&&at('§cАс')<at('§r12'),text);
tags[0]='rank:§aVIP';chat.chat(human,'hi');const t2=chatCommands.at(-1);assert.ok(t2.indexOf('§cАс')<t2.indexOf('§aVIP'));}
let present=true,menu;const ui={world:{beforeEvents:{itemUse:event()}},getBot:()=>present?bot:undefined,getBotName:()=>bot.name,botState:()=>({mode:'follow',sit:false,totem:true,returnOnLoad:true}),showMenu:(p,t,b,items)=>menu={body:typeof b==='function'?b():b,items},backButton:run=>({text:'%admin.common.back',run})};
vm.runInNewContext(load('scripts/menu/admin/admin_menu.js')+'\nglobalThis.menu=botMenu;',withColors(ui));ui.menu(human);
const slots=menu.items.findIndex(i=>i.text==='%admin.bot.button.slots'),sit=menu.items.findIndex(i=>i.text.startsWith('%admin.bot.button.sit'));
assert.equal(sit,slots+1);assert.ok(menu.items[sit].text.replace(/§./g,'').includes('[ '));assert.ok(menu.body.includes('%admin.bot.status %admin.bot.present'));

const pending = mk('Pending', ['auth:login']);
let guideForm, submitGuide, selectedGuide;
Object.assign(ui, {
	hasRole: () => true,
	isBot: ctx.isBot,
	getRole: () => 'player',
	canGuidePlayer: ctx.botApi.canGuidePlayer,
	findPlayer: name => name === human.name ? human : undefined,
	startBotGuide: target => { selectedGuide = target; },
	tell() {},
	modal: () => ({ dropdown(label, names) { guideForm = [...names]; return this; } }),
	showModal: (p, f, submit) => { submitGuide = submit; },
});
ui.world.getPlayers = () => [bot, human, pending].values();
menu.items.find(item => item.text === '%admin.bot.button.guide').run();
assert.deepEqual(guideForm, [human.name]);
submitGuide([0]);
assert.equal(selectedGuide, human);
// Мут бота блокирует сообщения от его имени из меню
let submitSay;const said=[],sayNotices=[];
Object.assign(ui,{modal:()=>({textField(){return this;}}),showModal:(p,f,submit)=>{submitSay=submit;},sendChatMessage:(s,t)=>said.push(t),tell:(p,key)=>sayNotices.push(key),muteMinutesLeft:p=>p.hasTag('state:mute:permanent')?Infinity:0});
const sayItem=()=>menu.items.find(item=>item.text==='%admin.bot.button.say');
sayItem().run();submitSay(['hi']);assert.deepEqual(said,['hi']);
bot.addTag('state:mute:permanent');sayItem().run();submitSay(['hi again']);assert.deepEqual(said,['hi']);assert.equal(sayNotices.at(-1),'chat.admin.bot.error.muted');bot.removeTag('state:mute:permanent');
present=false;ui.menu(human);assert.ok(!menu.items.some(i=>i.text.startsWith('%admin.bot.button.sit')));assert.ok(menu.body.includes('%admin.bot.absent'));
console.log('PASS: walk before teleport, stuck recovery, fast jumping/circling sparring, dummy HUD priority, late bot entry, native bow lifecycle and selected guide.');
