/**
 * Each prototype option has its own address, e.g. /rabbit-hole-path/notify,
 * which opens the prototype with those settings to start with. The settings
 * panel still works on every one of them.
 */
export interface Variant {
  showTrail: boolean
  showPaths: boolean
  branching: boolean
  noticing: boolean
}

export const VARIANTS = {
  /** Your rabbit hole, with Start and End. */
  trail: { showTrail: true, showPaths: false, branching: false, noticing: false },
  /** Your rabbit hole, with sub-paths from any step. */
  branching: { showTrail: true, showPaths: false, branching: true, noticing: false },
  /** Your rabbit hole, with one switch that notices rabbit holes. */
  notify: { showTrail: true, showPaths: false, branching: false, noticing: true },
  /** Readers' paths only. */
  paths: { showTrail: false, showPaths: true, branching: false, noticing: false },
} satisfies Record<string, Variant>

export type VariantName = keyof typeof VARIANTS

/** The main address: both modules, no extra options. */
export const DEFAULT_VARIANT: Variant = {
  showTrail: true,
  showPaths: true,
  branching: false,
  noticing: false,
}

/*
 * The prototype page the reader was last on, so the saved items page (which
 * all options share) leads back to the same option.
 */
let home = '/rabbit-hole-path'

export function setPrototypeHome(path: string) {
  home = path
}

export function prototypeHome(): string {
  return home
}
