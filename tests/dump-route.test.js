const {stations,blocked,nextStop}=require('../dump-route.js');
const assert=require('node:assert/strict');
const d='2027-01-01',pick=(name,dir)=>stations.find(s=>s.name===name&&s.dir===dir);
assert.equal(new Set(stations.map(x=>[x.state,x.route,x.dir,x.mile??x.exit,x.name].join('|'))).size,stations.length);
assert.equal(nextStop(pick('Schrag','WB'),d,'WB').name,'Indian John Hill');
assert.equal(blocked(pick('Schrag','EB'),d),'');
assert.ok(blocked(pick('Schrag','WB'),d));
assert.ok(blocked(pick('Mound','WB'),d));
for (const day of ['04-29','11-02','01-01'])assert.ok(blocked(pick('Southington','EB'),'2027-'+day));
for (const day of ['04-30','11-01'])assert.equal(blocked(pick('Southington','EB'),'2027-'+day),'');
for(const x of stations){
 assert.ok(/^https:\/\//.test(x.source));
 const n=nextStop(x,d,x.dir);
 if(n)assert.ok(n.state===x.state&&n.route===x.route&&n.dump==='open'&&!blocked(n,d)&&(n.dir===x.dir||n.dir==='BOTH'));
}
console.log(stations.length,'directional records passed');
