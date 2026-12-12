/**
 * One icon set for the whole app (UI redesign §12): Lucide at a 1.75 stroke. Screens keep using the
 * short names below; directional icons (arrow, chevron) flip in RTL through the `data-dir` attribute.
 */
import {
  BookOpen,
  Activity, AlertTriangle, ArrowRight, Bell, Box, Building2, Calendar, Camera, Check, ChevronRight, ClipboardList, Clock, LayoutGrid, Home, LogOut, Menu,
  Monitor, Users, Phone, Plus, FileText, ScanLine, Search, ShieldCheck, Sparkles, ListChecks, TrendingUp, Link2, Wrench, Inbox,
  MoreHorizontal, X, ChevronDown, PanelLeftClose, PanelLeftOpen, Settings, Database, Wallet, BarChart3, Utensils, BedDouble, CircleDot, RotateCcw, Globe, Smartphone, UserRound,
  type LucideIcon,
} from "lucide-react"

export type IconName =
  | "activity" | "alert" | "arrow" | "bell" | "box" | "building" | "calendar" | "camera" | "check" | "chevron" | "clipboard" | "clock" | "grid" | "home" | "logout" | "menu"
  | "monitor" | "people" | "phone" | "plus" | "report" | "scan" | "search" | "shield" | "sparkles" | "tasks" | "trend" | "link" | "wrench" | "inbox"
  | "more" | "close" | "down" | "collapse" | "expand" | "settings" | "database" | "wallet" | "chart" | "meal" | "bed" | "dot" | "reset" | "globe" | "mobile" | "user" | "book"

const ICONS: Record<IconName, LucideIcon> = {
  activity: Activity, alert: AlertTriangle, arrow: ArrowRight, bell: Bell, box: Box, building: Building2, calendar: Calendar, camera: Camera, check: Check,
  chevron: ChevronRight, clipboard: ClipboardList, clock: Clock, grid: LayoutGrid, home: Home, logout: LogOut, menu: Menu, monitor: Monitor, people: Users,
  phone: Phone, plus: Plus, report: FileText, scan: ScanLine, search: Search, shield: ShieldCheck, sparkles: Sparkles, tasks: ListChecks, trend: TrendingUp,
  link: Link2, wrench: Wrench, inbox: Inbox, more: MoreHorizontal, close: X, down: ChevronDown, collapse: PanelLeftClose, expand: PanelLeftOpen,
  settings: Settings, database: Database, wallet: Wallet, chart: BarChart3, meal: Utensils, bed: BedDouble, dot: CircleDot, reset: RotateCcw, globe: Globe, mobile: Smartphone, user: UserRound, book: BookOpen,
}
const DIRECTIONAL = new Set<IconName>(["arrow", "chevron", "collapse", "expand"])

export default function Icon({ name, size = 18, label }: { name: IconName; size?: number; label?: string }) {
  const C = ICONS[name] || CircleDot
  return <C size={size} strokeWidth={1.75} aria-hidden={label ? undefined : true} aria-label={label} role={label ? "img" : undefined} data-icon={name} data-dir={DIRECTIONAL.has(name) ? "" : undefined} className="ui-icon" />
}
