// Browser storage (IndexedDB): saved reviews and cached game lists stay on this device.
const STORES = ['reviews', 'index', 'cache'];
let dbp;
const db = () => (dbp ??= new Promise((resolve, reject) => {
  const r = indexedDB.open('blunderfree', 1);
  r.onupgradeneeded = () => STORES.forEach((s) => r.result.objectStoreNames.contains(s) || r.result.createObjectStore(s));
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
}));
const run = async (store, mode, fn) => {
  const d = await db();
  return new Promise((resolve, reject) => {
    const q = fn(d.transaction(store, mode).objectStore(store));
    q.onsuccess = () => resolve(q.result);
    q.onerror = () => reject(q.error);
  });
};
export const get = (store, key) => run(store, 'readonly', (s) => s.get(key));
export const set = (store, key, value) => run(store, 'readwrite', (s) => s.put(value, key));
export const all = async (store) => {
  const [keys, values] = await Promise.all([run(store, 'readonly', (s) => s.getAllKeys()), run(store, 'readonly', (s) => s.getAll())]);
  return Object.fromEntries(keys.map((k, i) => [k, values[i]]));
};
