// Модерация бота: kick/jail/ban отказывают с chat.cmd.error.bot, а для игрока команды по-прежнему работают
import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
import { withColors } from './helpers/color_palette.mjs';
const bp=new URL('../../behavior_packs/main-addon-shop_for_ore/',import.meta.url);
const load=p=>fs.readFileSync(new URL(p,bp),'utf8').replace(/^import [\s\S]*?;\r?\n/gm,'').replace(/\bexport (?=(?:async )?function|const)/g,'');
const mk=(name,tags=[])=>{const p={name,id:name,tags:new Set(tags),hasTag:t=>p.tags.has(t),addTag:t=>p.tags.add(t),removeTag:t=>p.tags.delete(t),getTags:()=>[...p.tags]};return p;};
const admin=mk('Admin',['role:admin']),bot=mk('Bot',['sys:bot','role:bot']),alice=mk('Alice');
const people=[admin,bot,alice],told=[],native=[],jailed=[],bans=[];
const ctx={
	tell:(p,key,...args)=>told.push(key),run:(p,c)=>native.push(c),findPlayer:n=>people.find(p=>p.name===n),getRole:p=>p===admin?'admin':'player',hasRole:(p,r)=>p===admin,
	canPunish:()=>true,canLift:()=>true,setIssuer(){},clearIssuer(){},logAction(){},leaveGame(){},muteMinutesLeft:()=>0,parseTerm:a=>a==='30'?30:undefined,termText:String,
	rawTranslateRich:()=>'{}',rawTranslate:()=>'{}',isJailed:()=>false,jail:p=>jailed.push(p.name),addBan:t=>bans.push(t.name)||true,findBan:()=>({}),kickBanned(){},
	world:{getPlayers:()=>people.values()},system:{run:fn=>fn(),runTimeout(){},runInterval(){}}
};
vm.runInNewContext(load('scripts/chat/commands/ranks/moderator.js')+'\nglobalThis.mod=MODERATION_COMMANDS;',withColors(ctx));
vm.runInNewContext(load('scripts/chat/commands/ranks/admin.js')+'\nglobalThis.adm=ADMIN_COMMANDS;',withColors(ctx));
for(const [run,args] of [[ctx.mod.kick,['Bot']],[ctx.mod.jail,['Bot','30']],[ctx.adm.ban,['Bot']]]){
	told.length=0;run(admin,args);assert.deepEqual(told,['chat.cmd.error.bot']);
}
assert.equal(native.length,0,'bot is not kicked natively');assert.equal(jailed.length,0);assert.equal(bans.length,0);
ctx.mod.jail(admin,['Alice','30']);assert.deepEqual(jailed,['Alice']);
ctx.adm.ban(admin,['Alice']);assert.deepEqual(bans,['Alice']);
ctx.mod.kick(admin,['Alice']);assert.ok(native.some(c=>c==='kick "Alice"'));
// !bot spawn / despawn / неизвестный аргумент
{
	let present=false,removed=0;
	Object.assign(ctx,{getBot:()=>present?bot:undefined,getBotName:()=>'Bot',spawnBot:async()=>(present=true),removeBot:()=>present?(removed++,present=false,true):false,botMenu(){}});
	told.length=0;await ctx.adm.bot(admin,['spawn']);assert.ok(present);assert.equal(told.at(-1),'chat.admin.bot.spawned');
	await ctx.adm.bot(admin,[]);assert.equal(told.at(-1),'chat.admin.bot.error.present');
	await ctx.adm.bot(admin,['despawn']);assert.equal(removed,1);assert.equal(told.at(-1),'chat.admin.bot.removed');
	await ctx.adm.bot(admin,['despawn']);assert.equal(told.at(-1),'chat.admin.bot.error.absent');
	await ctx.adm.bot(admin,['dance']);assert.equal(told.at(-1),'chat.cmd.bot.use');
}
console.log('PASS: !bot spawn/despawn; kick/jail/ban refuse the bot with chat.cmd.error.bot; players are still punished.');
