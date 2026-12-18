/**
 * Round 4 · names and codes of the housing hierarchy as the screens show them. Every record carries
 * name_en / name_ar; `nameIn(record, lang)` picks one. In Arabic mode a missing Arabic name shows the
 * English one in grey with "translation missing" (the master-screen pattern). English mode never
 * shows Arabic.
 */
import { getLang, t as tr } from "./i18n"
import type { HousingDb, HousingGroup, Unit } from "./housing-data"
import { M, gm, isActive, nameIn, um, type Building, type Floor, type Site } from "./housing-master"

type Named = { name_en?: string; name_ar?: string }
const rec = (x: Named, fallback = "") => ({ name_en: x.name_en || fallback, name_ar: x.name_ar })
/** Plain text in the current language (for exports, chart labels and option text). */
export const nm = (x: Named | undefined, fallback = "") => (x ? nameIn(rec(x, fallback), getLang()) : fallback)
export const groupNamed = (g: HousingGroup): Named => ({ name_en: gm(g).name_en || g.code, name_ar: gm(g).name_ar })

/** The record's name, with the missing-translation marker in Arabic mode. */
export function NameText({ x, fallback = "" }: { x: Named | undefined; fallback?: string }) {
  const en = x?.name_en || fallback
  if (getLang() !== "ar") return <>{en}</>
  if (x?.name_ar) return <>{x.name_ar}</>
  return <span className="hm-missing" title={tr("Translation missing")}>{en} <i>{tr("translation missing")}</i></span>
}
/** "G38 · Group 38": the hierarchy code then the name. */
export function CodeName({ code, x, fallback }: { code: string; x: Named | undefined; fallback?: string }) {
  return <span className="hr4-codename"><b className="hr4-code">{code}</b> <NameText x={x} fallback={fallback} /></span>
}

/* ───────────── Hierarchy lookups ───────────── */
export const siteOfGroup = (db: HousingDb, g: HousingGroup): Site | undefined => M(db).sites.find((s) => s.id === gm(g).siteId)
export const buildingOfUnit = (db: HousingDb, u: Unit): Building | undefined => M(db).buildings.find((b) => b.id === um(u).buildingId)
export const floorOfUnit = (db: HousingDb, u: Unit): Floor | undefined => M(db).floors.find((f) => f.id === um(u).floorId)
/** Active sites (in their recorded order) → active groups → active buildings, in code order. */
export function hierarchy(db: HousingDb) {
  const m = M(db)
  const byCode = <T extends { code: string }>(a: T, b: T) => a.code.localeCompare(b.code, "en", { numeric: true })
  return m.sites.filter(isActive).map((site) => ({
    site,
    groups: db.groups.filter((g) => gm(g).siteId === site.id && isActive(gm(g))).sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true })).map((group) => ({
      group,
      buildings: m.buildings.filter((b) => b.groupId === group.id && isActive(b)).sort(byCode),
    })),
  })).filter((s) => s.groups.length)
}
/** Units of a building that count: active ones only. */
export const activeUnitsOf = (db: HousingDb, buildingId: string) => db.units.filter((u) => um(u).buildingId === buildingId && isActive(um(u)))
export const activeUnitsOfGroup = (db: HousingDb, groupId: string) => db.units.filter((u) => u.group === groupId && isActive(um(u)))
