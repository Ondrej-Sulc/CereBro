import fs from 'node:fs';import path from 'node:path';import os from 'node:os';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {artifactHash,hashChampionInput,type EnrichmentRemovalPolicy} from '../domain/champion-effect-enrichment';

const directories:string[]=[];const originalArgv=[...process.argv],originalURL=process.env.DATABASE_URL;
afterEach(()=>{process.argv=originalArgv;process.env.DATABASE_URL=originalURL;vi.restoreAllMocks();for(const directory of directories.splice(0)){if(path.dirname(path.resolve(directory))!==path.resolve(os.tmpdir())||!path.basename(directory).startsWith('cerebro-enrichment-removal-'))throw new Error('Unsafe fixture cleanup');fs.rmSync(directory,{recursive:true,force:true});}});
function fixture(reviewedId = 101){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cerebro-enrichment-removal-'));directories.push(dir);const write=(name:string,value:unknown)=>{const file=path.join(dir,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(value));};
 const policy:EnrichmentRemovalPolicy={schemaVersion:1,scope:'Exact positive-evidence removal test authority',targets:[{championId:10,linkId:100,abilityId:867,type:'IMMUNITY',source:'#Psychic Shielding'}],documents:[{id:'policy:test',text:"the Psychic Shielding tag doesn't provide any benefits on its own",origin:'https://forums.playcontestofchampions.com/en/discussion/296595/psychic-shielding'}]};
 const abilities=[{id:867,name:'Reversed Controls',description:null,emoji:null,iconUrl:null,gameGlossaryTermId:null},{id:1,name:'Fury',description:null,emoji:null,iconUrl:null,gameGlossaryTermId:null}].sort((a,b)=>a.id-b.id);
 let state={links:[{id:100,championId:10,abilityId:867,type:'IMMUNITY',source:'#Psychic Shielding',effectForm:'UNKNOWN',effectDirection:'UNKNOWN'},{id:101,championId:10,abilityId:1,type:'ABILITY',source:'Keep this separate source',effectForm:'BUFF',effectDirection:'GAIN'}],synergies:[{id:1000,championAbilityLinkId:101,championId:20}]};const original=structuredClone(state);let failAfterDelete=false;
 const saved=()=>state.links.map(l=>({...l,ability:{name:abilities.find(a=>a.id===l.abilityId)!.name},synergyChampions:state.synergies.filter(s=>s.championAbilityLinkId===l.id)})).sort((a,b)=>a.id-b.id);
 const docs=[{id:'text:1',kind:'abilityText' as const,title:'Passive',origin:'ChampionAbilityText:test (basic)',text:'A separate native ability unrelated to Psychic Shielding.'}];
 const inputContent={schemaVersion:1 as const,id:10,name:'Test',slug:'test',gameId:'test',documents:docs,existingLinks:saved().map(l=>({id:l.id,abilityId:l.abilityId,name:l.ability.name,type:l.type,source:l.source,effectForm:l.effectForm,effectDirection:l.effectDirection,synergyChampionIds:l.synergyChampions.map(s=>s.championId)}))};const input={...inputContent,inputHash:hashChampionInput(inputContent as any)};
 const draft={schemaVersion:1,championId:10,inputHash:input.inputHash,author:'author',dispositions:[{linkId:100,action:'remove',policyHash:artifactHash(policy),reason:'Tag alone supplies no intrinsic immunity.',evidence:[{documentId:'policy:test',quote:policy.documents[0].text}]},{linkId:101,action:'preserve',reason:'Separate accepted application stays unchanged.',evidence:[]}],additions:[]};
 const review={schemaVersion:1,championId:10,inputHash:input.inputHash,draftHash:artifactHash(draft),reviewer:'independent-reviewer',decision:'approve',findings:['Reviewed exact removal, retained native sources, policy and rollback guards.']};const catalog=abilities.map(({id,name,description,gameGlossaryTermId})=>({id,name,description,gameGlossaryTermId})),snapshot={schemaVersion:1,createdAt:'2026-10-18T00:00:00.000Z',abilities:catalog,catalogHash:artifactHash(catalog),champions:[input]};
 write('snapshot.json',snapshot);write('manifest.json',{snapshotHash:artifactHash(snapshot),catalogHash:artifactHash(catalog)});write('catalog.json',catalog);write('inputs/10.json',input);write('drafts/10.json',draft);write('reviews/10.json',review);write('removal-policy.json',policy);
 const tx:any={$queryRaw:async()=>[],$executeRaw:async()=>0,
  ability:{findMany:async()=>structuredClone(abilities)},
  championAbilityOverview:{findMany:async()=>[{championAbilityLinkId:reviewedId,text:'Reviewed'}]},
  championAbilityResistance:{findMany:async()=>[{championAbilityLinkId:reviewedId,effectId:867}]},
  champion:{findMany:async()=>[{id:10,name:'Test',slug:'test',gameId:'test',fullAbilities:{},abilityTexts:[{id:1,sourceId:'test',group:'basic',title:'Passive',template:{raw:docs[0].text}}],abilities:saved()}]},gameSynergy:{findMany:async()=>[]},
  championAbilityLink:{findMany:async(q:any)=>q?.include?saved():structuredClone(state.links),deleteMany:async(q:any)=>{expect(q.where).toMatchObject({championId:10,overviewSummary:null,resistances:{none:{}}});const ids=q.where.id.in.filter((id:number)=>id!==reviewedId);state.links=state.links.filter(l=>!ids.includes(l.id));state.synergies=state.synergies.filter(s=>!ids.includes(s.championAbilityLinkId));if(failAfterDelete)throw new Error('injected transaction failure');return {count:ids.length};},create:async({data}:any)=>{state.links.push(structuredClone(data));state.links.sort((a,b)=>a.id-b.id);return data;}},
  championAbilitySynergy:{findMany:async()=>structuredClone(state.synergies),createMany:async({data}:any)=>{state.synergies.push(...structuredClone(data));state.synergies.sort((a,b)=>a.id-b.id);return {count:data.length};}}};
 const db:any={...tx,$transaction:async(fn:any)=>{const before=structuredClone(state);try{return await fn(tx);}catch(error){state=before;throw error;}}};
 return {dir,db,original,getState:()=>structuredClone(state),saved,mutate:()=>{state.links[0].source='External edit';},editRetained:()=>{state.links.find(l=>l.id===101)!.source='Later retained edit';},injectFailure:()=>{failAfterDelete=true;},clearFailure:()=>{failAfterDelete=false;},read:(name:string)=>JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'))};
}
async function pipeline(dir:string){vi.resetModules();process.env.DATABASE_URL='postgresql://test:test@localhost:5432/unit-removal';process.argv=[originalArgv[0],'unit','apply','--run-dir='+dir,'--champion-ids=10'];vi.spyOn(console,'log').mockImplementation(()=>{});return import('./champion-effect-enrichment.js');}
it.skipIf(!process.env.ENRICHMENT_TEST_DATABASE_URL)("round trips reviewed dependencies in a disposable local database", async () => {
  const url = new URL(process.env.ENRICHMENT_TEST_DATABASE_URL!);
  if (!["localhost", "127.0.0.1"].includes(url.hostname) || !url.pathname.endsWith("_test")) {
    throw new Error("Use a disposable local *_test database");
  }
  const f = fixture();
  const p = await pipeline(f.dir);
  process.env.DATABASE_URL = url.href;
  const { PrismaClient } = await import("@prisma/client");
  const db = new PrismaClient({ datasourceUrl: url.href });
  try {
    await db.$transaction(async tx => {
      for (const id of [10, 20]) {
        const name = id === 10 ? "Test" : "Partner";
        await tx.champion.create({ data: { id, name, slug: name.toLowerCase(), gameId: name.toLowerCase(),
          shortName: name, class: "SCIENCE", obtainable: [], fullAbilities: {}, images: {} } });
      }
      await tx.ability.createMany({ data: [{ id: 867, name: "Reversed Controls" }, { id: 1, name: "Fury" }] });
      await tx.championAbilityText.create({ data: { id: 1, championId: 10, sourceId: "test", group: "basic",
        title: "Passive", sortOrder: 1, template: { raw: "A separate native ability unrelated to Psychic Shielding." } } });
      await tx.championAbilityLink.createMany({ data: f.original.links as any });
      await tx.championAbilitySynergy.createMany({ data: f.original.synergies });
      await tx.championAbilityOverview.create({ data: { championAbilityLinkId: 101, text: "Reviewed",
        sourceHash: "source", reviewHash: "review" } });
      await tx.championAbilityResistance.create({ data: { championAbilityLinkId: 101, effectId: 867,
        sourceHash: "a".repeat(64), evidence: { test: true }, mechanism: "DAMAGE", percent: 40 } });
      const read = () => tx.championAbilityLink.findMany({ where: { championId: 10 }, orderBy: { id: "asc" },
        include: { overviewSummary: true, resistances: true, synergyChampions: true } });
      const before = await read();
      const scoped = { ...tx, $transaction: (fn: (value: typeof tx) => unknown) => fn(tx) };
      await p.apply(scoped as any);
      expect((await read()).map(row => row.id)).toEqual([101]);
      await p.restore(scoped as any);
      expect(await read()).toStrictEqual(before);
      throw new Error("rollback fixture");
    }, { timeout: 30000 }).then(() => { throw new Error("Expected rollback"); }, error => {
      if (error.message !== "rollback fixture") throw error;
    });
  } finally { await db.$disconnect(); }
}, 35000);

describe('reviewed removal application, journals and restore',()=>{
 it('removes only the authorized link, journals before/after, preserves teammates, and restores exact original IDs',async()=>{const f=fixture(),p=await pipeline(f.dir);await p.apply(f.db);expect(f.getState().links.map(l=>l.id)).toEqual([101]);expect(f.getState().synergies).toEqual(f.original.synergies);const receipt=f.read('receipts/10.json');expect(receipt.before).toHaveLength(2);expect(receipt.after).toHaveLength(1);expect(receipt.beforeHash).toBe(artifactHash(receipt.before));expect(receipt.afterHash).toBe(artifactHash(f.saved()));expect(f.read('intents/10.json').desiredHash).toBe(receipt.desiredHash);expect(fs.readdirSync(path.join(f.dir,'attempts/10'))).toHaveLength(1);expect(f.read('backup.json').links).toEqual(f.original.links);await p.apply(f.db);expect(fs.readdirSync(path.join(f.dir,'attempts/10'))).toHaveLength(1);await p.restore(f.db);expect(f.getState()).toEqual(f.original);expect(f.read('restored/10.json').restoredHash).toBe(receipt.beforeHash);await expect(p.apply(f.db)).rejects.toThrow('was restored');});
 it('rolls back changes to reviewed links and archives the review data', async () => {
   const f = fixture(100), p = await pipeline(f.dir);
   await expect(p.apply(f.db)).rejects.toThrow('reviewed overview or resistance');
   expect(f.getState()).toEqual(f.original);
   expect(f.read('backup.json')).toMatchObject({
     overviews: [{ championAbilityLinkId: 100, text: 'Reviewed' }],
     resistances: [{ championAbilityLinkId: 100, effectId: 867 }],
   });
 });
 it('refuses source drift before deleting or writing an application receipt',async()=>{const f=fixture(),p=await pipeline(f.dir);f.mutate();const drifted=f.getState();await expect(p.apply(f.db)).rejects.toThrow('changed since snapshot');expect(f.getState()).toEqual(drifted);expect(fs.existsSync(path.join(f.dir,'receipts/10.json'))).toBe(false);});
 it('rolls back failed deletion, blocks restore on unresolved intent, and resumes guarded application',async()=>{const f=fixture(),p=await pipeline(f.dir);f.injectFailure();await expect(p.apply(f.db)).rejects.toThrow('injected transaction failure');expect(f.getState()).toEqual(f.original);expect(fs.existsSync(path.join(f.dir,'intents/10.json'))).toBe(true);await expect(p.restore(f.db)).rejects.toThrow('unresolved application journals');f.clearFailure();await p.apply(f.db);expect(f.getState().links.map(l=>l.id)).toEqual([101]);});
 it('recovers a committed journal with a missing receipt without duplicating the removal',async()=>{const f=fixture(),p=await pipeline(f.dir);await p.apply(f.db);const receipt=f.read('receipts/10.json');fs.unlinkSync(path.join(f.dir,'receipts/10.json'));await p.apply(f.db);expect(f.read('receipts/10.json')).toEqual(receipt);expect(fs.readdirSync(path.join(f.dir,'attempts/10'))).toHaveLength(1);});
 it('refuses restore after a subsequent edit and leaves that edit intact',async()=>{const f=fixture(),p=await pipeline(f.dir);await p.apply(f.db);f.editRetained();const changed=f.getState();await expect(p.restore(f.db)).rejects.toThrow('changed after application');expect(f.getState()).toEqual(changed);expect(fs.existsSync(path.join(f.dir,'restored/10.json'))).toBe(false);});
});
