'use strict';

const { createHash } = require('node:crypto');
const empty = () => ({ version: 1, classes: {}, jobs: [] });
const safeKey = value => typeof value === 'string' && /^[a-zA-Z][\w-]{0,80}$/.test(value) && !Object.hasOwn(Object.prototype, value);
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
function roster(students) {
  return Array.isArray(students) && students.length > 0 &&
    students.every(s => s && nonempty(s.no) && nonempty(s.name)) &&
    new Set(students.map(s => s.no)).size === students.length;
}
function valid(data) {
  if (!data || data.version !== 1 || !data.classes || typeof data.classes !== 'object' ||
      Array.isArray(data.classes) || !Array.isArray(data.jobs)) return false;
  return Object.entries(data.classes).every(([id,c]) => safeKey(id) && c && nonempty(c.label) && roster(c.students)) &&
    data.jobs.every(j => j && typeof j.key === 'string' && Object.hasOwn(data.classes,j.cid) && nonempty(j.title) &&
      /^\d{4}-\d{2}-\d{2}$/.test(j.day) && roster(j.students) && Array.isArray(j.done) &&
      j.done.every(n => j.students.some(s => s.no === n))) &&
    new Set(data.jobs.map(j => j.key)).size === data.jobs.length;
}

async function handle(event, identity, collection) {
  if (!identity || !identity.uid || identity.isAnonymous !== false) return { error: 'AUTH' };
  if (!event || event.expectedUid !== identity.uid) return { error: 'SESSION' };
  const key = createHash('sha256').update(identity.uid).digest('hex');
  const read = async () => {
    const result = await collection.where({ _id: key }).limit(1).get();
    if (result.code || !Array.isArray(result.data)) throw Error('DATABASE');
    const row = result.data[0];
    return row ? { revision: row.revision, state: JSON.parse(row.payload) } : { revision: 0, state: empty() };
  };
  if (event.action === 'read') return read();
  if (event.action !== 'save' || !Number.isSafeInteger(event.revision) || event.revision < 0) return { error: 'INVALID' };
  const payload = JSON.stringify(event.state);
  if (typeof payload !== 'string' || Buffer.byteLength(payload) > 3 * 1024 * 1024) return { error: 'SIZE' };
  if (!valid(event.state)) return { error: 'INVALID' };
  const revision = event.revision + 1;
  if (!event.revision) {
    try {
      const result = await collection.add({ _id: key, revision, payload });
      if (!result || result.code) throw Error('DATABASE');
      return { revision };
    } catch (e) {
      if (!(await read()).revision) throw e;
    }
  } else {
    const result = await collection.where({ _id: key, revision: event.revision }).update({ revision, payload });
    if (result.code || !Number.isInteger(result.updated)) throw Error('DATABASE');
    if (result.updated === 1) return { revision };
  }
  // A retry after a dropped response must also succeed when the first write committed.
  const latest = await read();
  if (latest.revision === revision && JSON.stringify(latest.state) === payload) return { revision };
  return { error: 'CONFLICT' };
}
module.exports = { handle };
