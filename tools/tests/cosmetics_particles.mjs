// Частицы косметики: note/soul/dragon_breath получают свои Molang-переменные (иначе ошибки Molang в ContentLog),
// незагруженный чанк не роняет скрипт
import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
import { withColors } from './helpers/color_palette.mjs';
const bp=new URL('../../behavior_packs/main-addon-shop_for_ore/',import.meta.url);
const source=fs.readFileSync(new URL('scripts/menu/cosmetics_shop.js',bp),'utf8').replace(/^import [\s\S]*?;\r?\n/gm,'').replace(/^export /gm,'');
const hurt=[],ticks=[],spawned=[];
class MolangVariableMap{constructor(){this.vars={};}setColorRGB(k,v){this.vars[k]=v;}setVector3(k,v){this.vars[k]=v;}setFloat(k,v){this.vars[k]=v;}}
let unloaded=false;
const dimension={spawnParticle(id,loc,vars){if(unloaded)throw new Error('LocationInUnloadedChunkError');spawned.push({id,vars:vars.vars});}};
const ctx=withColors({MolangVariableMap,world:{afterEvents:{entityHurt:{subscribe:fn=>hurt.push(fn)},playerLeave:{subscribe(){}}}},system:{runInterval:fn=>ticks.push(fn)},
	getScore:()=>0,isVip:()=>true,run(){},tell(){},showMenu(){},backButton(){},CHAT_COLORS:[],metricNumbers:String});
vm.runInNewContext(source,ctx);
const die=(fx)=>{const tags=['cosmetic:death:'+fx,'fx:death:'+fx];spawned.length=0;
	for(const fn of hurt)fn({hurtEntity:{typeId:'minecraft:player',dimension,location:{x:0,y:0,z:0},getTags:()=>tags,hasTag:t=>tags.includes(t),getComponent:()=>({currentValue:0})}});};
die('dragon');
assert.equal(spawned.length,17);
for(const {vars} of spawned)for(const key of ['variable.cloud_lifetime','variable.cloud_radius','variable.particle_multiplier'])assert.equal(typeof vars[key],'number',key);
die('souls');
assert.equal(JSON.stringify(spawned[0].vars['variable.direction']),'{"x":0,"y":1,"z":0}');
// Нота: след в движении получает цвет
const tags=['cosmetic:trail:note','fx:trail:note'],walker={name:'W',dimension,location:{x:0,y:0,z:0},getTags:()=>tags,hasTag:t=>tags.includes(t)};
ctx.world.getPlayers=()=>[walker].values();
spawned.length=0;for(let i=0;i<4;i++)ticks[0]();walker.location={x:2,y:0,z:0};for(let i=0;i<4;i++)ticks[0]();
assert.equal(spawned[0]?.id,'minecraft:note_particle');assert.ok(['red','green','blue'].every(c=>typeof spawned[0].vars['variable.note_color'][c]==='number'));
// Превью при выборе — облако во всех категориях (не одна частица)
{
	let menu;ctx.showMenu=(p,t,b,items)=>{menu=items;};ctx.vipMark=(p,t)=>t;
	const owner={name:'O',dimension,location:{x:0,y:0,z:0},tags:new Set(['cosmetic:trail:heart','cosmetic:sell:heart','cosmetic:death:totem']),getTags(){return[...this.tags];},hasTag(t){return this.tags.has(t);},addTag(t){this.tags.add(t);},removeTag(t){this.tags.delete(t);}};
	for(const [kind,id] of [['trail','heart'],['sell','heart'],['death','totem']]){
		ctx.cosmeticsMenu(owner,()=>{});menu.find(i=>i.text.endsWith('.'+kind)).run();
		spawned.length=0;menu.find(i=>i.text.startsWith(`%cosmetics.${kind}.${id}`)).run();
		assert.ok(spawned.length>=9,`${kind}: preview cloud (${spawned.length})`);
	}
}
unloaded=true;assert.doesNotThrow(()=>die('dragon'));
console.log('PASS: note, soul and dragon breath particles get their Molang variables; unloaded chunks are ignored.');
