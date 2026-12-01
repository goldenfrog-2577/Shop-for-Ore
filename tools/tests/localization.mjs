import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const repo=new URL('../../',import.meta.url),bp=new URL('behavior_packs/main-addon-shop_for_ore/',repo);
const langs=['ru_RU','en_US','uk_UA','es_ES'];
const parse=s=>new Map(s.replace(/^\uFEFF/,'').split(/\r?\n/).filter(s=>!s.startsWith('#')&&s.includes('=')).map(s=>{const i=s.indexOf('=');return[s.slice(0,i),s.slice(i+1)];}));
const maps=langs.map(l=>parse(fs.readFileSync(new URL('resource_packs/main-rp-shop_for_ore/texts/'+l+'.lang',repo),'utf8')));
const colors=fs.readFileSync(new URL('behavior_packs/main-addon-shop_for_ore/scripts/utils.js',repo),'utf8').match(/export const loc_colors = Object\.freeze\(\{([\s\S]*?)\n\}\);/)[1];
const validColorCodes=new Set([...colors.matchAll(/:\s*"§(.)"/g)].map(([,code])=>code.toLowerCase()));
const utilsSource=fs.readFileSync(new URL('behavior_packs/main-addon-shop_for_ore/scripts/utils.js',repo),'utf8');
const paletteStart=utilsSource.indexOf('export const loc_colors = Object.freeze({');
const paletteEnd=utilsSource.indexOf('\n});',paletteStart)+4;
const helperStart=utilsSource.indexOf('const LOC_COLOR_BY_CODE',paletteEnd);
const helperEnd=utilsSource.indexOf(';',utilsSource.indexOf('export const locColor',helperStart))+1;
const colorApi={};
vm.runInNewContext(utilsSource.slice(paletteStart,paletteEnd).replace('export const','const')+utilsSource.slice(helperStart,helperEnd).replace('export const','const')+'\nglobalThis.loc_colors=loc_colors;globalThis.locColor=locColor;',colorApi);
for(const code of validColorCodes)assert.equal(colorApi.locColor(code),'§'+code,'locColor lookup');
assert.equal(colorApi.locColor('?'),undefined,'locColor rejects unknown code');
assert.equal(colorApi.locColor('constructor'),undefined,'locColor rejects inherited object keys');
const rankSource=fs.readFileSync(new URL('behavior_packs/main-addon-shop_for_ore/scripts/system/player/ranks.js',repo),'utf8');
const rankLine=rankSource.split(/\r?\n/).find(line=>line.startsWith('export const LEVEL_RANK_RE ='));
const rankApi={loc_colors:colorApi.loc_colors,LEVEL_GLYPH:'\ue153'};
vm.runInNewContext(rankLine.replace('export const LEVEL_RANK_RE =','globalThis.LEVEL_RANK_RE ='),rankApi);
for(const [tag,expected] of [['rank:§r12',true],['rank:§r12\ue153',true],['rank:§aVIP',true],['rank:§cVIP',false]])assert.equal(rankApi.LEVEL_RANK_RE.test(tag),expected,tag);
const styledMenus = /^(menu\.(creators|bank)|admin\.players\.registry)\./;
for (const dict of maps) {
	for (const [key, value] of dict) {
		if (styledMenus.test(key) && key.endsWith('.title')) assert.ok(value.startsWith('§l§8'), key);
		if (/^(menu\.(about\.button\.creators|creators\.links|bank\.(deposit|withdraw|transfer))|admin\.(main\.button\.registry|players\.registry\.(prev|next|details|actions|refresh|tag\.[a-z]+)))$/.test(key)) {
			assert.match(value, /^§[87]/, key);
		}
	}
	assert.ok(dict.get('admin.players.registry.profile').startsWith('§l§8'));
}
const params=s=>s.match(/%(?:\d+\$)?[sdif]/g)||[];
const identity=s=>{const a=params(s);return {indexed:a.filter(t=>/^%\d/.test(t)).sort(),positional:a.filter(t=>!/^%\d/.test(t))};};
for(let i=0;i<4;i++){
	assert.deepEqual([...maps[i].keys()],[...maps[0].keys()],langs[i]+' key order');
	for(const [key,value] of maps[i]){
		assert.deepEqual(identity(value),identity(maps[0].get(key)),langs[i]+': '+key+' placeholders');
		assert.ok(!value.includes('\t#'),key+' copied a vanilla comment');
		assert.ok([...value.matchAll(/§(.)/g)].every(([,code])=>validColorCodes.has(code.toLowerCase())),key+' invalid formatting code');
	}
}
const load=p=>fs.readFileSync(new URL(p,bp),'utf8').replace(/^import .*;\r?\n/gm,'').replace(/\bexport (?=(?:async )?function|const)/g,'');
const source=load('scripts/menu/admin/admin_menu.js');
for(const p of ['scripts/menu/admin/admin_menu.js','scripts/menu/main_menu.js','scripts/menu/achievements_menu.js']){
	const s=load(p);	assert.ok(!/§(?!r)[0-9a-z]%[a-z_]/i.test(s),p+' adjacent formatting/translation');
	assert.ok(!/\$\{color\(a\)\}%/.test(s),p+' adjacent dynamic color/translation');
}
const colorAt=(s,needle)=>{const n=s.indexOf(needle);assert.ok(n>=0,'Missing '+needle);const codes=s.slice(0,n).match(/§[0-9a-z]/gi);return codes?.at(-1)?.slice(1).toLowerCase()||'r';};
for(let l=0;l<4;l++){
	const tr=s=>s.replace(/%([a-z_][a-z0-9_.]*)/gi,(all,k)=>{assert.ok(maps[l].has(k),'Missing UI key '+k);return maps[l].get(k);});
	const owner={name:'Owner',role:'owner',hasTag:()=>false};
	const tags=new Set();let mute=0,bot=null,captured;
	const target={name:'Target',role:'player',hasTag:t=>tags.has(t)};
	const scores={lvl:11,money:12345,vip_coins:67890};
	const ctx={world:{beforeEvents:{itemUse:{subscribe(){}}},getPlayers:()=>[owner,target].values(),scoreboard:{getObjective:()=>({getParticipants:()=>[]})}},
		loc_colors:colorApi.loc_colors,getRole:p=>p.role,hasRole:(p,r)=>p.role==='owner',findPlayer:()=>target,isVip:p=>p===target&&tags.has('player:vip'),getScore:(p,k)=>scores[k]||0,getWarns:()=>2,
		muteMinutesLeft:()=>mute,playtimeText:()=> '987 %menu.common.time.second',isJailed:()=>false,backButton:fn=>({text:'%admin.common.back',run:fn}),
		showMenu:(p,title,body,items)=>{captured={title:tr(title),body:tr(typeof body==='function'?body():body),items:items.map(x=>({...x,text:tr(x.text)}))};},
		getBot:()=>bot,getBotName:()=> 'BotName',botState:()=>({sit:false,totem:true,returnOnLoad:false,mode:'idle'}),boostSeconds:()=>0,tell(){}};
	// Use the real menu builders so context and color inheritance are exercised together.
	vm.runInNewContext(source+'\nglobalThis.api={playerActions,botMenu};',ctx);
	for(const vip of [false,true])for(const remaining of [0,15,Infinity]){
		tags.clear();if(vip)tags.add('player:vip');mute=remaining;
		ctx.api.playerActions(owner,target);
		assert.equal(colorAt(captured.body,'12345'),'e','ordinary coins');
		assert.equal(colorAt(captured.body,'\ue152'),'r','ordinary coin glyph');
		const warningLine=captured.body.split('\n').find(s=>s.startsWith(maps[l].get('admin.players.body.warns')));
		assert.equal(colorAt(warningLine,'/'),'i','warning slash');
		assert.equal(colorAt(warningLine,'3'),'f','warning denominator');
		if(vip){assert.equal(colorAt(captured.body,'67890'),'g');assert.equal(colorAt(captured.body,'\ue186'),'r');}else assert.ok(!captured.body.includes('67890'));
		const muteLine=captured.body.split('\n').find(s=>s.startsWith(maps[l].get('admin.players.body.mute')));
		assert.ok(muteLine);assert.ok(!muteLine.includes('%'));
		assert.equal(colorAt(muteLine,remaining===15?'15':maps[l].get(remaining===0?'admin.players.mute.none':'chat.term.permanent')),'f','mute value');
	}
	for(const present of [false,true]){
		bot=present?target:null;ctx.api.botMenu(owner);
		assert.ok(captured.body.includes(maps[l].get(present?'admin.bot.present':'admin.bot.absent')));
		assert.equal(captured.items.some(x=>x.text.includes(maps[l].get('admin.bot.button.sit'))),present);
		assert.ok(captured.items.some(x=>/\[.*\]/s.test(x.text)));
	}
}
console.log('PASS: four language key order/parameters, UI key separators, assembled player cards (VIP/mute states), amount/glyph colors and bot presence/statuses.');

// The role-error wording is grounded in the actual permission predicates.
const roles=['player','helper','moder','admin','owner'];
let sent;
const guard={getRole:p=>p.role,hasRole:(p,r)=>roles.indexOf(p.role)>=roles.indexOf(r),tell:(...a)=>{sent=a;}};
vm.runInNewContext(load('scripts/chat/commands/common.js')+'\nglobalThis.punish=canPunish;',guard);
for(const a of roles)for(const b of roles){
 const actor={name:'A',role:a},target={name:'B',role:b};
 const allowed=guard.punish(actor,target);
 assert.equal(allowed,a==='owner'||roles.indexOf(a)>roles.indexOf(b),'punishment role boundary');
 if(!allowed)assert.equal(sent[1],'chat.cmd.error.role');
 assert.equal(guard.punish(actor,actor),false,'self punishment');
}
const db=load('scripts/utils.js'),begin=db.indexOf('function canLift('),end=db.indexOf('\n}',begin)+2;
const lift={hasRole:guard.hasRole,getIssuer:p=>p.issuer,run:(p,s)=>{sent=s;},rawTranslateRich:(k,p)=>{assert.equal(k,'chat.cmd.error.issuer');assert.ok(p.translate.startsWith('role.'));return '{}';}};
vm.runInNewContext(db.slice(begin,end)+'\nglobalThis.lift=canLift;',lift);
for(const a of roles)for(const issuer of [null,...roles])assert.equal(lift.lift({role:a},{issuer},'mute'),!issuer||roles.indexOf(a)>=roles.indexOf(issuer),'issuer role boundary');
console.log('PASS: punishment rejects equal/higher roles; lifting accepts the issuer role and higher (owner exception preserved).');

const javaRu = maps[0];
const javaName = key => javaRu.get(key)?.replace(/§[0-9a-gklmnor]/gi, '');
for (const [key, expected] of Object.entries({
	'entity.warden.name': 'Хранитель',
	'entity.server:warden_boss.name': 'Хранитель',
	'tile.gilded_blackstone.name': 'Позолоченный чернит',
	'item.minecraft.goat_horn.sound.6': 'Тосковать',
	'enchantment.durability': 'Прочность',
	'enchantment.knockback': 'Отдача',
	'enchantment.fire': 'Заговор огня',
	'ach.toast.challenge': 'Испытание завершено',
})) assert.equal(javaName(key), expected, key);
for (const [game, custom, admin] of [
	['potion.digSpeed', 'effect.haste.name', 'admin.effects.button.haste'],
	['potion.slowFalling', 'effect.slow_falling.name', 'admin.effects.button.slow_falling'],
]) {
	assert.equal(javaName(custom), javaName(game));
	assert.equal(javaName(admin), javaName(game));
}
assert.match(javaName('menu.shop.button.kits'), /^Наборы для PvP$/);
assert.match(javaName('menu.shop.kits.title'), /Наборы для PvP$/);
assert.match(javaName('hud.vip_coins'), /VIP-коины/);
assert.ok([...javaRu.values()].every(value => !/VIP[-‑– ]монет/i.test(value)));
assert.match(javaName('hud.rebirth'), /Ребитх/);
assert.equal(javaName('menu.shop.button.boosts'), 'Бусты');
assert.equal(javaName('item.gold_ingot.name'), 'Монета');
assert.match(javaName('item.wooden_pickaxe.name'), /^Кирка 2/);

for (const [index, locale] of langs.entries()) {
	const reward = maps[index].get('ach.item.enchanted_golden_apple');
	assert.ok(reward, locale + ': enchanted golden apple reward');
	assert.equal(maps[index].get('item.appleEnchanted.name'), reward, locale + ': apple inventory name');
}

// Заголовок сообщения «§r <глиф> Раздел §8» …» — без глифа строка выбивается из стиля (настройки, музыка, ошибки)
for (const lang of ['ru_RU', 'en_US', 'uk_UA', 'es_ES']) {
	const text = fs.readFileSync(new URL(`../../resource_packs/main-rp-shop_for_ore/texts/${lang}.lang`, import.meta.url), 'utf8');
	const bare = text.split(/\r?\n/).filter(l => /^chat\.[^=]+=§r (?:§.)+[^»§]{1,24}(?:§r)? §8»/.test(l)).map(l => l.split('=')[0]);
	assert.deepEqual(bare, [], `${lang}: заголовок без глифа`);
}
// Сообщения о смерти (включая новые: булава, обезвоживание, кровать, серный куб) — в стиле карты: «§r<глиф> §c§f<игрок>§r§c …»
for (const lang of ['ru_RU', 'en_US', 'uk_UA', 'es_ES']) {
	const text = fs.readFileSync(new URL(`../../resource_packs/main-rp-shop_for_ore/texts/${lang}.lang`, import.meta.url), 'utf8');
	const deaths = text.split(/\r?\n/).filter(l => /^death\.attack\./.test(l));
	for (const key of ['maceSmash.player', 'maceSmash.player.item', 'dehydration', 'explosion.by.bed', 'sulfurCube.hot']) assert.ok(deaths.some(l => l.startsWith(`death.attack.${key}=`)), `${lang}: death.attack.${key}`);
	for (const line of deaths) assert.match(line, /=§r\ue115 §c.*§f%1\$s§r§c/, `${lang}: ${line.split('=')[0]}`);
}