// Serves a frozen catalogue (tests/helpers/frozen-catalogue.js) in place of the live data/campsites files.
// Files it does not hold, such as the reviewed destination ledger, still come from the server.
const fs=require('node:fs'),path=require('node:path');
const {publishFrozen}=require('../../helpers/frozen-catalogue.js');
async function serveFrozen(context,catalogue){
  await context.route('**/data/campsites/**',route=>{
    const file=path.join(catalogue.folder,decodeURIComponent(new URL(route.request().url()).pathname).split('/data/campsites/')[1]);
    if(!file.startsWith(catalogue.folder+path.sep)||!fs.existsSync(file))return route.fallback();
    return route.fulfill({contentType:'application/json',body:fs.readFileSync(file)});
  });
}
module.exports={publishFrozen,serveFrozen};
