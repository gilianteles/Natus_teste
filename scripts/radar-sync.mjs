import { syncDatasusPackage } from '../lib/datasus.mjs';
const filename = process.argv[2];
const result = await syncDatasusPackage({filename, source: filename ? 'local' : 'auto'});
console.log(JSON.stringify(result, null, 2));
