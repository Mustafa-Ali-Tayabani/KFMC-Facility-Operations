/**
 * Just enough browser for the data modules to run in Node: an in-memory localStorage that
 * Object.keys() can list, window as an EventTarget, location, document, StorageEvent, CustomEvent.
 */
export class MemoryStorage {
  #m = new Map()
  get length() { return this.#m.size }
  key(i) { return [...this.#m.keys()][i] ?? null }
  getItem(k) { return this.#m.has(k) ? this.#m.get(k) : null }
  setItem(k, v) { this.#m.set(String(k), String(v)) }
  removeItem(k) { this.#m.delete(k) }
  clear() { this.#m.clear() }
}
export const storage = new MemoryStorage()
// Object.keys(localStorage) must list the stored keys, like the browser.
const localStorage = new Proxy(storage, {
  ownKeys: (t) => [...Array(t.length).keys()].map((i) => t.key(i)),
  getOwnPropertyDescriptor: (t, k) => (typeof k === "string" && t.getItem(k) !== null ? { enumerable: true, configurable: true, value: t.getItem(k) } : undefined),
  get: (t, k) => { const v = t[k]; return typeof v === "function" ? v.bind(t) : v },
})
const win = new EventTarget()
Object.assign(globalThis, {
  localStorage,
  sessionStorage: new MemoryStorage(),
  window: Object.assign(win, { localStorage, location: { search: "", hash: "", href: "http://localhost/" }, confirm: () => true, alert: () => {} }),
  location: { search: "", hash: "", href: "http://localhost/" },
  document: { documentElement: { lang: "en", dir: "ltr", setAttribute() {} }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] },
  ...(globalThis.StorageEvent ? {} : { StorageEvent: class extends Event { constructor(t, o = {}) { super(t); Object.assign(this, { key: o.key ?? null, newValue: o.newValue ?? null, oldValue: o.oldValue ?? null, storageArea: o.storageArea ?? null }) } } }),
  ...(globalThis.CustomEvent ? {} : { CustomEvent: class extends Event { constructor(t, o) { super(t); this.detail = o?.detail } } }),
})
