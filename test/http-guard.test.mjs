import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {checkRequest,readJson,errorStatus,HttpError} from '../src/http/guard.mjs';
import {Controller,NEWS_LIMIT} from '../src/controller.mjs';
import {demoBattle,demoValidate} from '../src/demo-engine.mjs';

const req=(method,headers)=>({method,headers});
const status=fn=>{try{fn();return 200;}catch(e){return errorStatus(e);}};

test('local GET requests pass and foreign hosts are rejected',()=>{
  assert.equal(status(()=>checkRequest(req('GET',{host:'127.0.0.1:4173'}),4173)),200);
  assert.equal(status(()=>checkRequest(req('GET',{host:'localhost:4173'}),4173)),200);
  assert.equal(status(()=>checkRequest(req('GET',{host:'evil.example:4173'}),4173)),403);
  assert.equal(status(()=>checkRequest(req('GET',{host:'127.0.0.1:9999'}),4173)),403);
});

test('state-changing requests require JSON from the app origin',()=>{
  const host='127.0.0.1:4173';
  assert.equal(status(()=>checkRequest(req('POST',{host,'content-type':'application/json'}),4173)),200);
  assert.equal(status(()=>checkRequest(req('POST',{host,'content-type':'application/json; charset=utf-8',origin:'http://127.0.0.1:4173'}),4173)),200);
  assert.equal(status(()=>checkRequest(req('POST',{host,'content-type':'text/plain'}),4173)),415);
  assert.equal(status(()=>checkRequest(req('POST',{host}),4173)),415);
  assert.equal(status(()=>checkRequest(req('POST',{host,'content-type':'application/json',origin:'https://evil.example'}),4173)),403);
  assert.equal(status(()=>checkRequest(req('POST',{host,'content-type':'application/json',origin:'null'}),4173)),403);
});

test('JSON bodies are size-limited and parse errors are client errors',async()=>{
  assert.deepEqual(await readJson(Readable.from(['{"type":','"new"}']),100),{type:'new'});
  await assert.rejects(readJson(Readable.from(['x'.repeat(101)]),100),e=>e instanceof HttpError&&e.status===413);
  await assert.rejects(readJson(Readable.from(['not json']),100),e=>e instanceof HttpError&&e.status===400);
});

test('rejected requests are 400 and server bugs are 500',()=>{
  assert.equal(errorStatus(Error('Team locked during a tournament')),400);
  assert.equal(errorStatus(new TypeError('x is undefined')),500);
  assert.equal(errorStatus(new ReferenceError('y')),500);
  assert.equal(errorStatus(new HttpError(415,'type')),415);
});

test('progress view is small and revision changes only at checkpoints',async()=>{
  const c=new Controller({mode:'demo',battle:demoBattle,validate:demoValidate});
  c.action('new',{name:'Progress',seed:7});
  const before=c.view().revision;
  assert.deepEqual(Object.keys(c.progressView()).sort(),['battle','busy','error','progress','revision']);
  assert.equal(c.progressView().revision,before);
  c.action('enter',{});
  assert.ok(c.progressView().revision>before);
  c.action('event',{});
  while(c.busy)await new Promise(r=>setTimeout(r,5));
  assert.equal(c.error,'');
  assert.equal(c.view().revision,c.progressView().revision);
});

test('news headlines are capped at checkpoint',()=>{
  const c=new Controller({mode:'demo',battle:demoBattle,validate:demoValidate});
  c.action('new',{name:'News',seed:8});
  for(let i=0;i<NEWS_LIMIT+20;i++)c.state.news.unshift('headline '+i);
  c.checkpoint();
  assert.equal(c.state.news.length,NEWS_LIMIT);
  assert.equal(c.state.news[0],'headline '+(NEWS_LIMIT+19));
});
