<script setup lang="ts">
definePage({
  meta: {
    // title + description: ask the author, or omit
    category: 'prototype',
    platform: 'web',
  },
})

import { computed, defineComponent, h, markRaw, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { CdxButton, CdxDialog, CdxToastContainer, useToast } from '@wikimedia/codex'

import ArticleLive from '@/components/article/ArticleLive.vue'
import ChromeHeader, { type HeaderItem } from '@/components/chrome/ChromeHeader.vue'
import type { ChromeNavTool } from '@/components/chrome/headerNavTools'
import ChromeWrapper from '@/components/chrome/ChromeWrapper.vue'
import { provideChromeSearchHandlers } from '@/composables/useChromeSearch'
import { useConfig } from '@/composables/useConfig'
import { useSkin } from '@/composables/useSkin'
import {
  collectionArticles,
  createCollection,
  loadCollections,
  removePageFromCollection,
  resetCollections,
  SAVED_PAGES_COLLECTION,
  savePagesToCollection,
} from './collections'
import CommonPaths from './CommonPaths.vue'
import MobileTrailBar from './MobileTrailBar.vue'
import RabbitHoleTrail from './RabbitHoleTrail.vue'
import TableOfContents, { type TocSection } from './TableOfContents.vue'
import { mainImage, tintFromImage, type Tint } from './imageColor'
import UserMenu from './UserMenu.vue'
import { lessTraveledPath } from './lessTraveled'
import { useClickstream } from './useClickstream'
import { consumePageLoad } from './pageReload'
import { useAlwaysLoggedIn } from './useLoggedIn'
import { useRabbitHole, type Step } from './useRabbitHole'
import { DEFAULT_VARIANT, setPrototypeHome, VARIANTS, type VariantName } from './variants'

const START_ARTICLE = "Alice's Adventures in Wonderland"

const { webSkin } = useConfig()
/*
 * The layout follows the window: phone layout when narrow, desktop when wide.
 * A `?skin=` link saves a fixed skin for the whole site, which would stop it
 * switching when the window is resized, so this prototype resets it to auto.
 */
if (webSkin.value !== 'auto') webSkin.value = 'auto'
/* The trail is a logged-in reader feature: the prototype always shows a logged-in reader. */
const user = useAlwaysLoggedIn()
const isLoggedIn = computed(() => user.value !== 'logged-out')

/*
 * Each prototype option has its own address (e.g. /rabbit-hole-path/notify),
 * a page that shows this one with `variant` set. See variants.ts.
 */
const props = defineProps<{ variant?: VariantName }>()
const initial = props.variant ? VARIANTS[props.variant] : DEFAULT_VARIANT

/* Prototype settings: show or hide each module. They start as the option's address sets them. */
const showTrail = ref(initial.showTrail)
const showPaths = ref(initial.showPaths)
/** Let the reader start a sub-path from any step in the trail. */
const branching = ref(initial.branching)
/** One switch that looks for rabbit holes, in place of Start and End. */
const noticing = ref(initial.noticing)

/*
 * Mobile's bottom bar has a version for each feature and one for both; with
 * neither selected it doesn't show.
 */
const mobileBarMode = computed<'trail' | 'paths' | 'both' | null>(() => {
  // A saved rabbit hole uses the two-part bar: where you went next, and the hole itself.
  if (savedHole.value) return 'both'
  const trailOn = showTrail.value
  if (trailOn && showPaths.value) return 'both'
  if (trailOn) return 'trail'
  if (showPaths.value) return 'paths'
  return null
})
const USERNAME = 'Username'
/** Desktop header icons, as in the designs: the list-with-bookmark one opens saved items. */
const NAV_TOOLS: ChromeNavTool[] = ['appearance', 'notifications', 'notices', 'bookmarks', 'user']

/*
 * The header's user icon opens the prototype settings. Vector takes it in a
 * slot; Minerva takes its right-hand icons as a list, so rebuild that list
 * with this icon (and its arrow) in place of the plain user icon.
 */
const MobileUserMenu = markRaw(
  defineComponent({
    name: 'MobileUserMenu',
    setup() {
      return () =>
        h(UserMenu, {
          skin: 'mobile',
          showTrail: showTrail.value,
          'onUpdate:showTrail': (value: boolean) => (showTrail.value = value),
          showPaths: showPaths.value,
          'onUpdate:showPaths': (value: boolean) => (showPaths.value = value),
          branching: branching.value,
          'onUpdate:branching': (value: boolean) => (branching.value = value),
          noticing: noticing.value,
          'onUpdate:noticing': (value: boolean) => (noticing.value = value),
        })
    },
  }),
)

const minervaRight = computed((): HeaderItem[] | undefined =>
  isLoggedIn.value
    ? [
        { type: 'button', icon: 'search', label: 'Search' },
        { type: 'button', icon: 'bell-outline', label: 'Notifications' },
        { type: 'component', component: MobileUserMenu },
      ]
    : undefined,
)

/* Mobile skin: the sidebar becomes a bar along the bottom that opens into a sheet. */
const skin = useSkin()
const isMobile = computed(() => skin.value === 'mobile')
const sheetOpen = ref(false)

/*
 * ── Each article has its own address ──
 * `?article=Queen_Victoria` (Wikipedia-style underscores), so browser Back /
 * Forward step through what the reader opened. No `article` → Alice.
 */
const route = useRoute()
const router = useRouter()
setPrototypeHome(route.path)

/*
 * Opening the prototype afresh (refresh, typed URL, a link) starts over:
 * the trail off and saved items back to just the demo ones — nothing saved or
 * followed this session is kept. A refresh also returns to the main URL
 * (first article, no saved rabbit hole open).
 */
const pageLoad = consumePageLoad()
if (pageLoad.fresh) resetCollections()
if (pageLoad.reload) {
  if (route.query.article || route.query.hole) {
    const query = { ...route.query }
    delete query.article
    delete query.hole
    void router.replace({ query })
  }
}

function titleFromQuery(): string | null {
  const value = route.query.article
  const raw = Array.isArray(value) ? value[0] : value
  return raw ? raw.replace(/_/g, ' ') : null
}

const {
  steps,
  trail,
  depth,
  current,
  ended,
  offPath,
  revisited,
  found,
  foundAt,
  holes,
  article,
  visit,
  setLinks,
  end,
  start,
} = useRabbitHole(titleFromQuery() ?? START_ARTICLE, branching, noticing)

/*
 * Noticing rabbit holes: turning the setting on switches looking on right
 * away; either way round, whatever was being tracked starts over.
 */
watch(noticing, (on) => (on ? start() : end()))
/* An option that starts with noticing on starts with the switch on, as turning the setting on does. */
if (noticing.value) start()
/** Tell the reader they're in a rabbit hole — on the page where it happened. */
const justFound = computed(
  () => noticing.value && found.value && !offPath.value && current.value === foundAt.value,
)

/** The switch: on starts looking, off ends (asking first, once there's a rabbit hole to lose). */
function setLooking(on: boolean) {
  if (on) start()
  else requestStop()
}

const { paths } = useClickstream(article)

/** The links in the article being read, once it has loaded. */
const pageLinks = ref<{ article: string; links: string[] } | null>(null)
/**
 * No popular path for this article: offer a less traveled one instead — the
 * linked article read least lately. `null` until found (or when there's a popular path).
 */
const lessTraveled = ref<string | null>(null)
watch(
  [paths, pageLinks],
  async ([p, page]) => {
    lessTraveled.value = null
    const noPath = p !== null && !p.in?.[0] && !p.out?.[0]
    if (!noPath || !page || page.article !== article.value) return
    const found = await lessTraveledPath(page.article, page.links)
    if (page.article === article.value) lessTraveled.value = found
  },
)
/** The step before this one in the reader's own trail, to compare with everyone else's. */
const cameFrom = computed(() =>
  ended.value || offPath.value ? null : (trail.value[steps.value[current.value]?.parent ?? -1] ?? null),
)

provideChromeSearchHandlers({
  onSelect(title) {
    goTo(title)
  },
  onSubmit({ title }) {
    if (title) goTo(title)
  },
})

/** Open an article in the prototype: trail step, new history entry, back to the top. */
function goTo(title: string, { step }: { step?: number } = {}) {
  sheetOpen.value = false
  visit(title, { step })
  window.scrollTo({ top: 0 })
  if (titleFromQuery() !== title) {
    void router.push({ query: { ...route.query, article: title.replace(/ /g, '_') } })
  }
}

/*
 * Back / Forward change the address without going through `goTo`. The
 * article they land on joins the trail only if the last step links to it.
 */
watch(
  () => route.query.article,
  () => {
    const title = titleFromQuery() ?? START_ARTICLE
    if (title === article.value) return
    visit(title)
    window.scrollTo({ top: 0 })
  },
)

/*
 * ── Stopping: warn first, offer to keep the hole ──
 * Ending clears the trail, so once the reader has followed at least one
 * link they're asked first, with the option to save the session to their
 * saved items or share it on the way out.
 */
const stopDialogOpen = ref(false)

/** Distinct pages in the trail, in the order first visited. */
const trailPages = computed(() => [...new Set(trail.value)])

/**
 * What ending would lose. Usually the one trail; noticing rabbit holes, every
 * one found (the one you're in first), not the links that didn't add up to one.
 */
const holesToKeep = computed<Step[][]>(() =>
  noticing.value ? [...(found.value ? [steps.value] : []), ...holes.value] : [steps.value],
)

function requestStop() {
  // Nothing worth keeping yet: a single page, or no rabbit hole found.
  if (trail.value.length <= 1 || (noticing.value && !holesToKeep.value.length)) {
    end()
    return
  }
  stopDialogOpen.value = true
}

function stopAndLose() {
  stopDialogOpen.value = false
  end()
}

function saveSession() {
  // Each rabbit hole is its own saved item; the oldest first, a moment apart, so the newest sorts on top.
  const now = Date.now()
  const kept = [...holesToKeep.value].reverse()
  const saved = kept.map((hole, i) => {
    const titles = hole.map((s) => s.title)
    return createCollection(
      `${titles[0]} rabbit hole`,
      [...new Set(titles)],
      hole.length - 1,
      new Date(now - (kept.length - 1 - i)).toISOString(),
    )
  })[kept.length - 1]
  const many = kept.length > 1
  stopDialogOpen.value = false
  end()
  toast.success(many ? 'Your rabbit holes are saved to your saved items' : 'Your rabbit hole is saved to your saved items', {
    autoDismiss: 6000,
    actionButton: { label: 'View', onClick: () => openSaved(saved.createdAt) },
  })
}

/** The reader's saved items page; `justSaved` marks the rabbit hole saved a moment ago. */
function openSaved(justSaved?: string) {
  void router.push({
    path: '/rabbit-hole-path/saved',
    query: justSaved ? { saved: justSaved } : {},
  })
}

/* Once the session ends there's no trail to look at: drop the mobile sheet back to the bar. */
watch(ended, (value) => {
  if (value) sheetOpen.value = false
})

/** Share the trail (share sheet, or copied as a list); `false` if the reader cancelled. */
async function shareTrail(list: Step[] = steps.value): Promise<boolean> {
  const lines = list.map(({ title: t, parent: from }, i) => {
    const url = `https://en.wikipedia.org/wiki/${encodeURIComponent(t.replace(/ /g, '_'))}`
    const via = from !== null && from !== i - 1 ? ` (from ${list[from].title})` : ''
    return `${i + 1}. ${t}${via} — ${url}`
  })
  const text = `My Wikipedia rabbit hole:\n${lines.join('\n')}`
  try {
    if (navigator.share) await navigator.share({ title: 'My Wikipedia rabbit hole', text })
    else await navigator.clipboard.writeText(text)
  } catch (err) {
    // Closing the share sheet counts as changing your mind.
    if (err instanceof DOMException && err.name === 'AbortError') return false
  }
  return true
}

async function shareAndStop() {
  if (!(await shareTrail(holesToKeep.value[0]))) return
  stopDialogOpen.value = false
  end()
}

/*
 * ── Saved items ──
 * The toolbar's bookmark saves the page being read (and fills in); pressing
 * it again takes it back out. Saved pages are marked in the trail.
 */
const toast = useToast()
/* Toasts belong to this visit of the page: don't bring them back on the way in from saved items. */
onBeforeUnmount(() => toast.clear())
const savedArticles = ref<string[]>(collectionArticles())
const isSaved = computed(() => savedArticles.value.includes(article.value))

function onSave() {
  const title = article.value
  if (isSaved.value) {
    removePageFromCollection(title)
    toast.info(`${title} is removed from your saved items`, { autoDismiss: true })
  } else {
    savePagesToCollection([title])
    toast.success(`${title} is saved to your saved items`, {
      autoDismiss: 6000,
      actionButton: { label: 'View', onClick: () => openSaved() },
    })
  }
  savedArticles.value = collectionArticles()
}

/*
 * ── Looking at a saved rabbit hole (`?hole=<when it was saved>`) ──
 * Opened from the saved items page at its first article. The sidebar shows
 * its path as "Saved rabbit hole" (in place of the reader's own) until they
 * hide it; its steps open as ordinary articles.
 */
const savedHole = computed(() => {
  const id = route.query.hole
  if (typeof id !== 'string') return null
  return loadCollections().find((c) => c.createdAt === id && c.name !== SAVED_PAGES_COLLECTION) ?? null
})
const savedSteps = computed<Step[]>(
  () => savedHole.value?.articles.map((title, i) => ({ title, parent: i ? i - 1 : null })) ?? [],
)
const savedCurrent = computed(() => savedHole.value?.articles.indexOf(article.value) ?? -1)
const savedLinks = computed(() =>
  savedHole.value ? (savedHole.value.links ?? savedHole.value.articles.length - 1) : 0,
)

/* The step after this one in the saved rabbit hole (`null` at its end; `undefined` if this page isn't in it). */
const savedNext = computed(() => {
  if (!savedHole.value || savedCurrent.value < 0) return undefined
  return savedHole.value.articles[savedCurrent.value + 1] ?? null
})

function shareSaved() {
  void shareTrail(savedSteps.value)
}

function openSavedStep(index: number) {
  if (savedHole.value) goTo(savedHole.value.articles[index])
}

/* "Start a new rabbit hole" under a saved one: close it and start yours from this article. */
function startFromSaved() {
  showTrail.value = true
  closeSavedHole()
  start()
}

/*
 * "hide" on a saved rabbit hole just hides it: the sidebar is left empty
 * rather than filling up with the reader's own rabbit hole or other readers'
 * paths (both can be turned back on in prototype settings).
 */
function hideSavedHole() {
  showTrail.value = false
  showPaths.value = false
  closeSavedHole()
}

function closeSavedHole() {
  const query = { ...route.query }
  delete query.hole
  void router.replace({ query })
}

/*
 * Picking a step in the trail. One path: an earlier step pauses it, the last
 * resumes it. Multiple paths: any step puts the reader back on the path there.
 */
function revisit(index: number) {
  goTo(trail.value[index], { step: index })
}

/* ── Table of contents: the article's h2 sections, with the one in view marked ── */
const tocSections = ref<TocSection[]>([])
const activeSection = ref<string | null>(null)
let sectionObserver: IntersectionObserver | null = null

/* ── Mobile bar colour: taken from the article's main image; grey without one ── */
const barTint = ref<Tint | null>(null)

async function tintBar(root: HTMLElement) {
  const forArticle = article.value
  const img = mainImage(root)
  const tint = img ? await tintFromImage(img) : null
  if (article.value === forArticle) barTint.value = tint
}

function onParserReady(root: HTMLElement) {
  void tintBar(root)
  // What this article links to: the next trail step must be one of these.
  const links = [...root.querySelectorAll<HTMLAnchorElement>('a[href]')]
    .map(articleTitleFromLink)
    .filter((t): t is string => !!t)
  setLinks(article.value, links)
  // For a less traveled path, prefer links in the article's own text.
  const proseLinks = [...root.querySelectorAll<HTMLAnchorElement>('p a[href]')]
    .map(articleTitleFromLink)
    .filter((t): t is string => !!t)
  pageLinks.value = { article: article.value, links: proseLinks.length ? proseLinks : links }
  const headings = [...root.querySelectorAll<HTMLElement>('h2[id]')]
  tocSections.value = headings.map((h) => ({ id: h.id, text: h.textContent?.trim() ?? '' }))
  activeSection.value = null

  sectionObserver?.disconnect()
  sectionObserver = new IntersectionObserver(
    () => {
      // Active = last heading scrolled past the top third of the viewport.
      const line = window.innerHeight / 3
      let active: string | null = null
      for (const h of headings) {
        if (h.getBoundingClientRect().top <= line) active = h.id
      }
      activeSection.value = active
    },
    { rootMargin: '0px 0px -66% 0px' },
  )
  headings.forEach((h) => sectionObserver?.observe(h))
  alignRails()
}

onBeforeUnmount(() => sectionObserver?.disconnect())

/*
 * ── Rails line up with the article toolbar ──
 * Vector drops the side rails so their first heading rule continues the
 * Article/Talk toolbar's bottom rule. The title can wrap, so measure rather
 * than hard-code: push the rails down by however far apart the two rules are.
 */
const layoutRef = ref<HTMLElement | null>(null)
const railOffset = ref(0)
let headerObserver: ResizeObserver | null = null

function alignRails() {
  const layout = layoutRef.value
  const toolbar = layout?.querySelector('.article-header__toolbar')
  const heading = [
    ...(layout?.querySelectorAll('.toc__heading, .rabbit-hole__header, .common-paths__heading') ??
      []),
  ].find((h) => (h as HTMLElement).offsetParent !== null)
  if (!toolbar || !heading) return
  const delta = toolbar.getBoundingClientRect().bottom - heading.getBoundingClientRect().bottom
  railOffset.value = Math.max(0, railOffset.value + delta)
}

onMounted(() => {
  headerObserver = new ResizeObserver(() => alignRails())
  // Observe the whole layout: the header appears, the title wraps, rails reflow.
  if (layoutRef.value) headerObserver.observe(layoutRef.value)
  window.addEventListener('resize', alignRails)
  alignRails()
})

onBeforeUnmount(() => {
  headerObserver?.disconnect()
  window.removeEventListener('resize', alignRails)
})

/** Namespaced pages (File:, Help:, …) aren't articles — let those links be. */
const NON_ARTICLE_NAMESPACE =
  /^(File|Image|Category|Help|Wikipedia|WP|Template|Portal|Special|Talk|User|Draft|Module|MediaWiki|Media)( talk)?:/i

/** Parsoid article links look like `./Title_with_underscores#Section`. */
function articleTitleFromLink(link: HTMLAnchorElement): string | null {
  const rel = link.getAttribute('rel') ?? ''
  const href = link.getAttribute('href') ?? ''
  if (!rel.split(/\s+/).includes('mw:WikiLink') || !href.startsWith('./')) return null
  if (link.classList.contains('new')) return null // red link

  const path = href.slice(2).split(/[?#]/)[0]
  const title = decodeURIComponent(path).replace(/_/g, ' ').trim()
  if (!title || NON_ARTICLE_NAMESPACE.test(title)) return null
  return title
}

function onArticleClick(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0) return
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const link = (event.target as HTMLElement).closest('a')
  if (!link) return
  const title = articleTitleFromLink(link)
  if (!title) return
  event.preventDefault()
  goTo(title)
}
</script>

<template>
  <ChromeWrapper :username="USERNAME">
    <template #header>
      <ChromeHeader
        :username="USERNAME"
        :right="minervaRight"
        :nav-tools="NAV_TOOLS"
        @bookmarks-click="openSaved()"
      >
        <template #user-menu>
          <UserMenu
            v-model:show-trail="showTrail"
            v-model:show-paths="showPaths"
            v-model:branching="branching"
            v-model:noticing="noticing"
            skin="desktop"
          />
        </template>
      </ChromeHeader>
    </template>

    <div
      ref="layoutRef"
      class="rabbit-holes"
      :style="{ '--rabbit-holes-rail-offset': `${railOffset}px` }"
    >
      <aside class="rabbit-holes__toc">
        <div class="rabbit-holes__rail">
          <TableOfContents :sections="tocSections" :active="activeSection" />
        </div>
      </aside>

      <div class="rabbit-holes__article" @click="onArticleClick">
        <ArticleLive
          :article="article"
          tools-menu
          reader-toolbar
          :saved="isSaved"
          @parser-ready="onParserReady"
          @save-click="onSave"
        />
      </div>

      <aside v-if="!isMobile" class="rabbit-holes__aside">
        <div v-if="isLoggedIn" class="rabbit-holes__rail">
          <RabbitHoleTrail
            v-if="savedHole"
            heading="Saved rabbit hole"
            readonly
            hideable
            :steps="savedSteps"
            :current="savedCurrent"
            :depth="savedLinks"
            :ended="false"
            :saved="savedArticles"
            @revisit="openSavedStep"
            @hide="hideSavedHole"
            @share="shareSaved"
            @start="startFromSaved"
          />
          <RabbitHoleTrail
            v-else-if="showTrail"
            :steps="steps"
            :current="current"
            :depth="depth"
            :branching="branching"
            :ended="ended"
            :off-path="offPath"
            :revisited="revisited"
            :saved="savedArticles"
            :noticing="noticing"
            :found="found"
            :just-found="justFound"
            :holes="holes"
            hideable
            @revisit="revisit"
            @end="requestStop"
            @start="start"
            @looking="setLooking"
            @go="goTo"
            @hide="showTrail = false"
          />
          <CommonPaths
            v-if="showPaths && !savedHole"
            hideable
            :paths="paths"
            :came-from="cameFrom"
            :less-traveled="lessTraveled"
            @go="goTo"
            @hide="showPaths = false"
          />
        </div>
      </aside>
    </div>

    <MobileTrailBar
      v-if="isMobile && isLoggedIn && mobileBarMode"
      v-model:open="sheetOpen"
      :mode="mobileBarMode"
      :heading="savedHole ? 'Saved rabbit hole' : undefined"
      :saved-next="savedNext"
      :saved-view="!!savedHole"
      :ended="savedHole ? false : ended"
      :off-path="savedHole ? false : offPath"
      :revisited="!savedHole && revisited !== null"
      :steps="savedHole ? savedSteps.length : trail.length"
      :depth="savedHole ? savedLinks : depth"
      :current="article"
      :tint="barTint"
      :paths="paths"
      :came-from="cameFrom"
      :less-traveled="lessTraveled"
      :noticing="!savedHole && noticing"
      :found="found"
      :just-found="!savedHole && justFound"
      @start="start"
      @go="goTo"
    >
      <RabbitHoleTrail
        v-if="savedHole"
        heading="Saved rabbit hole"
        readonly
        hideable
        :steps="savedSteps"
        :current="savedCurrent"
        :depth="savedLinks"
        :ended="false"
        :saved="savedArticles"
        :fit="false"
        @revisit="openSavedStep"
        @hide="hideSavedHole"
        @share="shareSaved"
        @start="startFromSaved"
      />
      <RabbitHoleTrail
        v-else
        :steps="steps"
        :current="current"
        :depth="depth"
        :branching="branching"
        :ended="ended"
        :off-path="offPath"
        :revisited="revisited"
        :saved="savedArticles"
        :noticing="noticing"
        :found="found"
        :just-found="justFound"
        :holes="holes"
        :fit="false"
        @revisit="revisit"
        @end="requestStop"
        @start="start"
        @looking="setLooking"
        @go="goTo"
      />
    </MobileTrailBar>

    <CdxToastContainer />


    <CdxDialog
      v-model:open="stopDialogOpen"
      title="End this session?"
      use-close-button
      close-button-label="Continue session"
      class="rabbit-holes__stop-dialog"
    >
      <p class="rabbit-holes__stop-body">
        <template v-if="holesToKeep.length > 1">
          Your {{ holesToKeep.length }} rabbit holes will be lost when you end this session. Save
          them or share the latest before you go.
        </template>
        <template v-else>
          Your rabbit hole of {{ new Set(holesToKeep[0]?.map((s) => s.title)).size }} pages will be
          lost when you end it. Save this session or share it before you go.
        </template>
      </p>

      <template #footer>
        <div class="rabbit-holes__stop-actions">
          <CdxButton action="progressive" weight="primary" @click="saveSession">
            Save session
          </CdxButton>
          <CdxButton @click="shareAndStop">Share</CdxButton>
          <CdxButton @click="stopDialogOpen = false">Continue session</CdxButton>
          <CdxButton action="destructive" weight="quiet" @click="stopAndLose">
            End session
          </CdxButton>
        </div>
      </template>
    </CdxDialog>
  </ChromeWrapper>
</template>

<style scoped>
/*
 * Vector 2022 layout: contents on the left, the article centred, and the
 * right rail (normally Tools — here the rabbit hole; Tools moves to the ⋮
 * menu in the article toolbar).
 */
.rabbit-holes {
  --rabbit-holes-rail: 15.5rem;
  display: block;
}

.rabbit-holes__article {
  min-width: 0;
}

[data-skin='desktop'] .rabbit-holes {
  display: grid;
  grid-template-columns: var(--rabbit-holes-rail) minmax(0, 1fr) var(--rabbit-holes-rail);
  gap: var(--spacing-150, 24px);
  max-width: 1596px;
  margin-inline: auto;
  padding-inline: var(--spacing-150, 24px);
}

/* Measured in the script so the rails' first rule meets the toolbar's. */
[data-skin='desktop'] .rabbit-holes__toc,
[data-skin='desktop'] .rabbit-holes__aside {
  padding-block-start: var(--rabbit-holes-rail-offset, var(--spacing-150, 24px));
}

[data-skin='desktop'] .rabbit-holes__rail {
  position: sticky;
  top: var(--spacing-150, 24px);
  max-height: calc(100vh - 2 * var(--spacing-150, 24px));
  overflow-y: auto;
}

/* Narrower desktop: Vector folds the contents away first… */
@media (max-width: 1199px) {
  [data-skin='desktop'] .rabbit-holes {
    grid-template-columns: minmax(0, 1fr) var(--rabbit-holes-rail);
    padding-inline-start: 0;
  }

  [data-skin='desktop'] .rabbit-holes__toc {
    display: none;
  }
}

/* …then the right rail drops below the article. */
@media (max-width: 999px) {
  [data-skin='desktop'] .rabbit-holes {
    grid-template-columns: minmax(0, 1fr);
    padding-inline: 0;
  }

  [data-skin='desktop'] .rabbit-holes__aside {
    padding: var(--spacing-100, 16px);
  }

  [data-skin='desktop'] .rabbit-holes__rail {
    position: static;
    max-height: none;
  }
}

/* Three choices, stacked full-width — the safe ones first. */
.rabbit-holes__stop-body {
  margin: 0;
}

.rabbit-holes__stop-actions {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-75, 12px);
  width: 100%;
}

.rabbit-holes__stop-actions .cdx-button {
  max-width: none;
  width: 100%;
}

/* Mobile skin: no contents rail; the trail lives in the bar along the bottom. */
[data-skin='mobile'] .rabbit-holes__toc {
  display: none;
}
</style>

<style>
/*
 * Toasts (teleported to <body>, so unscoped): small, in the top-right corner
 * just under the header, instead of Codex's full-width bottom-centre stack.
 */
.cdx-toast-container {
  inset: 3.75rem var(--spacing-100, 16px) auto auto;
  width: auto;
}

.cdx-toast-container__stack {
  flex-direction: column;
  align-items: flex-end;
  width: auto;
}

/* Codex centres each toast with translate(-50%); in the corner it shouldn't move. */
.cdx-toast-container .cdx-toast {
  width: auto;
  max-width: 20rem;
  transform: none;
}

.cdx-toast-container .cdx-toast.cdx-toast-enter-from,
.cdx-toast-container .cdx-toast.cdx-toast-leave-to {
  transform: translateY(-8px);
}

.cdx-toast-container .cdx-toast.cdx-toast-leave-active-system.cdx-toast-leave-to,
.cdx-toast-container .cdx-toast.cdx-toast-leave-active-user.cdx-toast-leave-to {
  transform: translateY(-8px);
}

.cdx-toast-container .cdx-toast__message {
  padding-block: var(--spacing-50, 8px);
  font-size: var(--font-size-small);
  line-height: var(--line-height-small);
}

/*
 * Mobile: full width near the bottom, just above the bottom bar when it shows
 * (MobileTrailBar sets --trail-bar-height, which includes the safe area).
 */
[data-skin='mobile'] .cdx-toast-container {
  inset: auto var(--spacing-100, 16px)
    calc(var(--trail-bar-height, env(safe-area-inset-bottom, 0px)) + var(--spacing-75, 12px));
}

[data-skin='mobile'] .cdx-toast-container__stack {
  align-items: stretch;
}

[data-skin='mobile'] .cdx-toast-container .cdx-toast {
  max-width: none;
}

[data-skin='mobile'] .cdx-toast-container .cdx-toast.cdx-toast-enter-from,
[data-skin='mobile'] .cdx-toast-container .cdx-toast.cdx-toast-leave-to,
[data-skin='mobile'] .cdx-toast-container .cdx-toast.cdx-toast-leave-active-system.cdx-toast-leave-to,
[data-skin='mobile'] .cdx-toast-container .cdx-toast.cdx-toast-leave-active-user.cdx-toast-leave-to {
  transform: translateY(8px);
}
</style>
