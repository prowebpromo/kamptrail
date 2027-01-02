const test=require('node:test');
const assert=require('node:assert/strict');
const {tankRules:r}=require('../dump-route.js');
test('tank handoff is bounded and leaves unrelated links untouched',()=>{
 assert.deepEqual(r.parse('#tank=12.3,-,0'),['12.3','','0']);
 for(const hash of ['#spot=1','#tank=-,-,-','#tank=NaN,0,2','#tank=-1,2,3','#tank=87601,0,-'])assert.equal(r.parse(hash),null);
 assert.equal(r.limits(['24','5','5']).label,'Gray + Black');
 assert.equal(r.limits(['0','','']).first,0);
});
test('two open stops ahead, limited by direction, endpoint, time and closure',()=>{
 const plan={region:'WA',route:'I-5',direction:'NB',start:80,end:220,speed:50,delay:0.5,limit:5,date:'2027-01-01'};
 const names=p=>r.segment({...plan,...p}).map(x=>x.s.name);
 assert.deepEqual(names({}),['SeaTac','Smokey Point']);
 assert.deepEqual(names({limit:1.7}),[]);
 assert.deepEqual(names({end:150}),['SeaTac']);
 assert.deepEqual(names({direction:'SB'}),[]);
 assert.deepEqual(names({kind:'welcome'}),[]);
});
test('withhold restricted and unreviewed records',()=>{
 const s={categories:['dump'],tags:{},review:{status:'listed',access:'public'}};
 assert.ok(r.eligible(s,'dump'));
 for(const change of [{review:null},{review:{status:'closed',access:'public'}},{tags:{access:'private'}},{beside:true}])assert.ok(!r.eligible({...s,...change},'dump'));
});

test('westbound service requires westbound travel',()=>{
 assert.equal(r.directionOK('WB',[-120,47],[-121,47]),true);
 assert.equal(r.directionOK('WB',[-121,47],[-120,47]),false);
});
