import test from 'node:test';
import assert from 'node:assert/strict';
import {refineMobileCollections} from '../beta/mobile-collections.js';

test('resizing Pocket never opens every card menu or dismantles its place controls',()=>{
 const previous=globalThis.document;
 try{
  for(const pocket of [true,false]){
   let resize;
   const menus=[{open:false},{open:false}],placeToolbar={classList:{contains:name=>name==='pocket-place-library'},closest(){throw Error('Pocket place controls must retain their grouping on resize');}};
   const doc={documentElement:{hasAttribute:()=>pocket},defaultView:{matchMedia:()=>({addEventListener:(_event,handler)=>{resize=handler;}})},addEventListener(){},querySelectorAll(selector){if(selector==='.beta-library-controls')return pocket?[placeToolbar]:[];if(selector.startsWith('details.beta-person-actions'))return menus;return [];}};
   globalThis.document=doc;
   refineMobileCollections({ownerDocument:doc,querySelector:()=>null,querySelectorAll:()=>[]});
   resize({matches:false});
   assert.deepEqual(menus.map(menu=>menu.open),pocket?[false,false]:[true,true]);
   resize({matches:true});
   assert.deepEqual(menus.map(menu=>menu.open),[false,false]);
  }
 }finally{globalThis.document=previous;}
});

test('People moves the original member controls between inline desktop actions and the phone menu',async()=>{
 const {arrangePocketPersonActions}=await import('../beta/pocket-collections.js');
 const node=()=>({children:[],hidden:false,querySelectorAll(){return [...this.children];},append(child){if(child.parent)child.parent.children=child.parent.children.filter(item=>item!==child);this.children.push(child);child.parent=this;}});
 const source=node(),role={dataset:{action:'change-member-role',id:'member-2',role:'admin'}},remove={dataset:{action:'remove-member',id:'member-2'}};source.append(role);source.append(remove);
 let inline;const menu={hidden:false,open:true,querySelector:()=>source,before:item=>{inline=item;}};
 const person={ownerDocument:{createElement:node},querySelector:selector=>selector==='.beta-person-actions'?menu:inline};
 for(const desktop of [true,false,false,true,false]){
  arrangePocketPersonActions(person,desktop);
  assert.deepEqual((desktop?inline:source).children,[role,remove]);assert.equal((desktop?source:inline).children.length,0);
  assert.equal(inline.hidden,!desktop);assert.equal(menu.hidden,desktop);assert.equal(menu.open,false);
  assert.deepEqual(role.dataset,{action:'change-member-role',id:'member-2',role:'admin'});
 }
});
