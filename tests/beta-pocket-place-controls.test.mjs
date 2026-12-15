import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
import {refinePocketPlaceControls,refinePocketPlaceSearch} from '../beta/pocket-collections.js';

// Real source controls can be moved without recreating their listeners/value.
function controlsFixture(){
 const doc={createElement:tag=>node(tag)};
 function node(tag='div',className=''){
  const item={tag,className,ownerDocument:doc,children:[],parent:null,dataset:{},textContent:'',hidden:false,
   append(...children){for(const child of children){if(child.parent)child.parent.children=child.parent.children.filter(value=>value!==child);child.parent=this;this.children.push(child);}},
   querySelectorAll(selector){const all=this.children.flatMap(child=>[child,...child.querySelectorAll('*')]);return all.filter(child=>selector==='*'||selector.startsWith('.')&&child.className.split(' ').includes(selector.slice(1))||selector==='option[value="title-desc"]'&&child.tag==='option'&&child.value==='title-desc'||selector===child.tag);},
   querySelector(selector){return this.querySelectorAll(selector)[0]||null;},
   closest(selector){let current=this;while(current){if(current.className.split(' ').includes(selector.slice(1)))return current;current=current.parent;}return null;}};
  item.classList={add:name=>{if(!item.className.split(' ').includes(name))item.className+=' '+name;}};
  return item;
 }
 const region=node('div','beta-collection-region'),toolbar=node('div','pocket-library-controls'),filter=node('details','beta-collection-filters'),body=node(),buttons=node('div','beta-collection-category-buttons');
 const category=node('label','mobile-place-category'),categoryLabel=node('span'),categorySelect=node('select');categorySelect.id='place-category';categorySelect.value='food';categorySelect.onchange=()=>{};category.append(categoryLabel,categorySelect);
 const sort=node('label','collection-sort'),sortLabel=node('span'),sortSelect=node('select');sortSelect.value='title';sortSelect.onchange=()=>{};sort.append(sortLabel,sortSelect);
 const count=node('span','collection-count');body.append(buttons,category,sort);filter.append(body);toolbar.append(filter,count);region.append(toolbar);toolbar.dataset.betaCollectionKind='places';
 return {toolbar,filter,body,buttons,category,categorySelect,sort,sortSelect,count};
}

test('Places exposes labelled source selectors and restores their grouping after responsive rearrangement',()=>{
 const view=controlsFixture(),change=view.sortSelect.onchange;
 refinePocketPlaceControls(view.toolbar);
 const fields=view.toolbar.querySelector('.pocket-place-controls');
 assert.deepEqual(fields.children,[view.category,view.sort]);
 assert.equal(view.category.querySelector('span').textContent,'Category');assert.equal(view.sort.querySelector('span').textContent,'Sort');
 assert.equal(view.categorySelect.id,'place-category');assert.equal(view.categorySelect.value,'food');
 assert.equal(view.sortSelect.onchange,change);assert.equal(view.sortSelect.value,'title');
 assert.equal(view.sortSelect.querySelector('option[value="title-desc"]').textContent,'Name Z–A');
 assert.equal(view.filter.hidden,true);assert.equal(view.buttons.hidden,true);assert.equal(view.toolbar.children.at(-1),view.count);
 view.body.append(view.category,view.sort);refinePocketPlaceControls(view.toolbar);
 assert.deepEqual(fields.children,[view.category,view.sort]);
 assert.equal(view.toolbar.querySelectorAll('.pocket-place-controls').length,1);
 assert.equal(view.sortSelect.querySelectorAll('option[value="title-desc"]').length,1);
});

test('the beta-only place search keeps typed values and combobox identity while shortening the placeholder',()=>{
 const previous=globalThis.document;
 const input={dataset:{},id:'stop-search',name:'title',value:'Already typed',placeholder:'Original placeholder'};
 const modal={querySelector:selector=>selector.startsWith('.stop-search-input')?input:{textContent:'Find a place'}};
 try{
  globalThis.document={documentElement:{hasAttribute:()=>false}};refinePocketPlaceSearch(modal);assert.equal(input.placeholder,'Original placeholder');
  globalThis.document.documentElement.hasAttribute=()=>true;refinePocketPlaceSearch(modal);
  assert.equal(input.placeholder,'Search places…');assert.equal(input.value,'Already typed');assert.equal(input.name,'title');assert.equal(input.id,'stop-search');
  refinePocketPlaceSearch(modal);assert.equal(input.placeholder,'Search places…');
  for(const [label,expected] of [['Place name','Place name…'],['Find a stay','Search stays…'],['Stay name','Stay name…']]){
   const field={dataset:{},value:''};refinePocketPlaceSearch({querySelector:selector=>selector.startsWith('.stop-search-input')?field:{textContent:label}});assert.equal(field.placeholder,expected);
  }
 }finally{globalThis.document=previous;}
});

test('Places field labels, stacking and search-icon spacing are self-contained beta styles',async()=>{
 const css=await readFile(new URL('../beta/pocket-collections.css',import.meta.url),'utf8');
 assert.match(css,/\.pocket-place-library>\.pocket-place-controls\{grid-column:1\/-1;grid-row:2;display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(css,/\.pocket-place-controls>[^\n]+>span\{position:static;display:block;[^\n]+clip-path:none/);
 assert.match(css,/#modal #stop-search\{[^\n]+padding:10px 12px 10px 40px/);
 assert.match(css,/#modal \.stop-search-input>\.icon\{[^\n]+top:50%;[^\n]+transform:translateY\(-50%\)/);
 assert.equal((await transform(css,{loader:'css',target:'es2022',minify:true})).warnings.length,0);
});
