'use strict';

const format = 'omnicast-logs-v1';
const fields = {
  events: ['type','message'],
  failures: ['type','message','category'],
  connectionProblems: ['title','problem','solution','detail','kind','state','deviceLabel','routeLabel','summary'],
};
function archive(source) {
  const result = {format};
  for (const [section,names] of Object.entries(fields)) {
    const rows = source?.[section];
    if (!Array.isArray(rows) || rows.length > 200) throw new Error('Invalid log section: '+section);
    result[section] = rows.map(row => {
      if (!row || !Number.isSafeInteger(row.time) || row.time < 0 || row.time > 8640000000000000) throw new Error('Invalid log timestamp.');
      const record = {time:row.time};
      for (const name of names) {
        if (row[name] === undefined) continue;
        if (typeof row[name] !== 'string') throw new Error('Invalid log entry.');
        record[name] = row[name];
      }
      if (!record[names[0]]) throw new Error('Incomplete log entry.');
      return record;
    });
  }
  return result;
}
async function readArchive(file) {
  const fs = require('node:fs/promises');
  const handle = await fs.open(file,'r');
  try {
    const size = (await handle.stat()).size;
    if (size > 16*1024*1024) throw new Error('Choose a log archive smaller than 16 MiB.');
    const data = JSON.parse(await handle.readFile('utf8'));
    if (data?.format !== format) throw new Error('Choose an OmniCast log archive.');
    return archive(data);
  } finally { await handle.close(); }
}
module.exports = {archive,readArchive};
