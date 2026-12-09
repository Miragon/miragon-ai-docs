<!--
  Contact section ported from the marketing site this one replaces: a
  booking calendar and a collapsible mail form.

  The form submits to Netlify Forms (AJAX POST, urlencoded). It stays in the
  DOM via v-show, so the prerendered HTML carries the data-netlify markup
  that Netlify's form detection needs. That is why this is an island
  (landing/BrandContactIsland.astro, client:visible) and never client:only,
  which would leave the form out of the HTML.

  The calendar is the booking page of Miragon Cal (https://cal.miragon.io,
  Miragon's own scheduling on Cal.com's community edition), no third party's
  service: the page loads from cal.miragon.io only, sets only next-auth's
  CSRF and callback cookies and keeps theme and clock format in
  localStorage, with no third parties and no tracking (measured 2026-12-06).
  So it loads without a consent gate.

  The component speaks Cal's embed protocol itself, without embed.js: its
  own iframe, named cal-embed=<namespace> as embed.js names it, on the
  page's /embed address. The page in the frame posts each event to this
  window as { originator: "CAL", fullType: "CAL:<namespace>:<event>", data }
  and keeps its body invisible until this window answers "__iframeReady"
  with parentKnowsIframeReady. Only six events count:
  - __iframeReady: answer with the handshake (again after every reload
    inside the frame, as the page sends it again);
  - __dimensionChanged: the frame takes data.iframeHeight, so the booking
    page shows without scrolling inside the iframe;
  - linkReady: the calendar shows (the iframe stays hidden until then);
  - linkFailed: the fallback, a note with a link to the booking page;
  - __scrollByDistance: Safari cannot scroll this page from inside the
    frame, so the page asks for it (after a date pick, to the time slots);
  - __routeChanged: a new step (the form after a time pick) starts at the
    top of the frame, so that top comes back into view, as embed.js does,
    unless the page has just scrolled to the time slots.
  cal.miragon.io lets only allow-listed origins frame it (CSP
  frame-ancestors), so on deploy previews and localhost the browser blocks
  the frame. No linkReady within 10 s means the same fallback; a late
  linkReady still shows the calendar. One live region (role=status) holds
  "Loading calendar…" and then the fallback, so screen readers hear the
  change. The fallback's link carries the page's UTM parameters too.
-->
<template>
  <section id="contact" class="contact">
    <div class="left">
      <span class="label">Book a call</span>
      <h3 class="title">
        Let's find your<br />
        biggest lever.
      </h3>
      <p class="desc">
        Pick a slot for a 30-minute first call. Tell us where your processes run and what slows your
        team down. You get an honest assessment of which tool helps first, or whether none does yet.
      </p>

      <div class="divider" />

      <button class="mailToggle" :aria-expanded="mailOpen" @click="toggleMail">
        <span>Prefer to write instead?</span>
        <span class="chevron" :class="{ open: mailOpen }">⌄</span>
      </button>

      <div v-show="mailOpen" class="mailForm">
        <div v-if="sent" class="sentMsg">Thanks, we'll get back to you shortly.</div>
        <form
          v-show="!sent"
          ref="formRef"
          class="form"
          name="contact"
          method="POST"
          action="/"
          data-netlify="true"
          data-netlify-honeypot="bot-field"
          @submit.prevent="handleSend"
        >
          <input type="hidden" name="form-name" value="contact" />
          <p class="honeypot">
            <label
              >Don't fill this out: <input name="bot-field" tabindex="-1" autocomplete="off"
            /></label>
          </p>
          <div class="formRow">
            <div class="formField">
              <label class="fieldLabel" for="m-name">Name</label>
              <input
                id="m-name"
                v-model="name"
                name="name"
                type="text"
                class="input"
                placeholder="Jane Smith"
                :disabled="submitting"
                required
              />
            </div>
            <div class="formField">
              <label class="fieldLabel" for="m-email">Email</label>
              <input
                id="m-email"
                v-model="email"
                name="email"
                type="email"
                class="input"
                placeholder="jane@company.com"
                :disabled="submitting"
                required
              />
            </div>
          </div>
          <div class="formField">
            <label class="fieldLabel" for="m-msg">Message</label>
            <textarea
              id="m-msg"
              v-model="message"
              name="message"
              class="input textarea"
              placeholder="Tell us about your process automation challenges…"
              rows="4"
              :disabled="submitting"
              required
            />
          </div>
          <button
            type="submit"
            class="sendBtn"
            :disabled="submitting || !name.trim() || !email.trim() || !message.trim()"
          >
            {{ submitting ? "Sending…" : "Send message" }}
          </button>
          <p v-if="error" class="errorMsg" role="alert">{{ error }}</p>
          <p class="privacyNote">
            We only use your details to answer your enquiry. Submissions are processed by Netlify
            (USA). See our
            <a href="https://www.miragon.io/datenschutz/" target="_blank" rel="noopener noreferrer"
              >privacy policy</a
            >.
          </p>
        </form>
      </div>
    </div>

    <div class="right">
      <div ref="bookingWrap" class="bookingWrap">
        <div class="bookingFrame" :class="{ ready: bookingState === 'ready' }" :style="frameStyle">
          <!-- The iframe goes in here by hand (loadBooking); Vue renders no child into it. -->
          <div ref="frameHost" class="frameHost" />
          <!-- One live region for both messages: it stays in the DOM, so a
               screen reader hears the change from loading to the fallback. -->
          <div role="status">
            <div v-if="bookingState === 'failed'" class="bookingFallback">
              <p class="fallbackText">
                The calendar could not load here. You can pick a slot on the booking page instead,
                which opens in a new tab.
              </p>
              <a class="sendBtn" :href="bookingLink" target="_blank" rel="noopener noreferrer"
                >Open the booking page</a
              >
            </div>
            <p v-else-if="bookingState === 'loading'" class="bookingLoading">Loading calendar…</p>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue"

// Miragon Cal: the booking page of the 30-minute call.
const CAL_ORIGIN = "https://cal.miragon.io"
const BOOKING_URL = `${CAL_ORIGIN}/dominik-horn/30min`
// The embed's namespace: the iframe's name and the middle of each event's
// fullType (CAL:<namespace>:<event>), so only this embed's events count.
const NAMESPACE = "miragon-ai"
const EVENT_PREFIX = `CAL:${NAMESPACE}:`
// The answer to __iframeReady. The page accepts it only from window.parent.
const HANDSHAKE = { originator: "CAL", method: "parentKnowsIframeReady" } as const
// The page parameters Cal stores on the booking, so a booking keeps its campaign.
const UTM_PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const
// The frame never grows past this, whatever the page reports; beyond it the
// page scrolls inside the frame. Before the first report, the CSS height holds.
const FRAME_MAX = 4000
// No linkReady by then (the frame blocked, offline, Cal down): the fallback.
const READY_TIMEOUT = 10_000
// A new step brings the frame's top back when at least this share of the
// frame is above the viewport (embed.js's rule).
const ROUTE_HIDDEN_SHARE = 0.25
// How long a new step waits before it scrolls: a date pick makes the page in
// the frame scroll to the time slots itself (Chromium) or ask for it
// (__scrollByDistance, Safari) right after __routeChanged, and that scroll wins.
const ROUTE_SCROLL_DELAY = 300

/** The address with the page's UTM parameters added, which Cal stores on the booking. */
function withPageUtm(address: string): URL {
  const url = new URL(address)
  const page = new URLSearchParams(location.search)
  for (const key of UTM_PARAMS) {
    const value = page.get(key)
    if (value) url.searchParams.set(key, value)
  }
  return url
}

/** The booking page's embed address: dark like the site, the month view, the page's UTM parameters. */
function bookingSrc(): string {
  const url = withPageUtm(`${BOOKING_URL}/embed`)
  const params = url.searchParams
  params.set("embed", NAMESPACE)
  params.set("embedType", "inline")
  params.set("theme", "dark")
  params.set("ui.color-scheme", "dark")
  params.set("layout", "month_view")
  return url.toString()
}

/** Smooth, unless the visitor asks for reduced motion. */
function scrollBehavior(): ScrollBehavior {
  return matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
}

const mailOpen = ref(false)
const name = ref("")
const email = ref("")
const message = ref("")
const sent = ref(false)
const submitting = ref(false)
const error = ref<string | null>(null)
// loading: the page in the frame has not reported linkReady yet. ready: the
// calendar shows. failed: linkFailed, or no linkReady within READY_TIMEOUT.
const bookingState = ref<"loading" | "ready" | "failed">("loading")
// The height the page reports (__dimensionChanged), null before the first report.
const frameHeight = ref<number | null>(null)
// The frame takes that height while it loads and shows; the fallback keeps the CSS height.
const frameStyle = computed(() =>
  bookingState.value !== "failed" && frameHeight.value
    ? { height: `${frameHeight.value}px` }
    : undefined,
)
// The fallback's link: the plain booking page in the prerendered HTML, with
// the page's UTM parameters once mounted.
const bookingLink = ref(BOOKING_URL)
const formRef = ref<HTMLFormElement>()
const frameHost = ref<HTMLDivElement>()
const bookingWrap = ref<HTMLDivElement>()

function toggleMail() {
  mailOpen.value = !mailOpen.value
  sent.value = false
}

async function handleSend() {
  if (submitting.value || !formRef.value) return
  if (!formRef.value.checkValidity()) {
    formRef.value.reportValidity()
    return
  }
  submitting.value = true
  error.value = null
  try {
    const body = new URLSearchParams(
      new FormData(formRef.value) as unknown as Record<string, string>,
    ).toString()
    const res = await fetch(formRef.value.getAttribute("action") || "/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    sent.value = true
  } catch {
    error.value = "Something went wrong. Please try again or email us at hello@miragon.io."
  } finally {
    submitting.value = false
  }
}

let iframe: HTMLIFrameElement | undefined
let readyTimer: ReturnType<typeof setTimeout> | undefined
let routeTimer: ReturnType<typeof setTimeout> | undefined

function startReadyTimer() {
  clearTimeout(readyTimer)
  readyTimer = setTimeout(() => {
    if (bookingState.value === "loading") bookingState.value = "failed"
  }, READY_TIMEOUT)
}

function loadBooking() {
  const host = frameHost.value
  if (!host || iframe) return
  iframe = document.createElement("iframe")
  // Before src: the consentmanager autoblocker (data/head.ts) leaves an
  // element with data-cmp-ab alone. The booking page is Miragon's own and
  // needs no consent, so the autoblocker must not hold it back.
  iframe.setAttribute("data-cmp-ab", "1")
  iframe.name = `cal-embed=${NAMESPACE}`
  iframe.title = "Book a call with Miragon"
  iframe.src = bookingSrc()
  host.appendChild(iframe)
  startReadyTimer()
}

/**
 * A new step in the frame (__routeChanged). When at least a quarter of the
 * frame is above the viewport, its top comes back into view, below the
 * sticky header (the page's scroll-padding-top). It waits ROUTE_SCROLL_DELAY
 * and lets go if the page has scrolled by then: after a date pick the page in
 * the frame scrolls to the time slots, and that scroll stays.
 */
function onRouteChanged() {
  const wrap = bookingWrap.value
  if (!wrap) return
  const { top, height } = wrap.getBoundingClientRect()
  if (top >= 0 || -top / height < ROUTE_HIDDEN_SHARE) return
  const scrollY = window.scrollY
  clearTimeout(routeTimer)
  routeTimer = setTimeout(() => {
    if (window.scrollY === scrollY)
      wrap.scrollIntoView({ behavior: scrollBehavior(), block: "start" })
  }, ROUTE_SCROLL_DELAY)
}

/**
 * An event from the booking page in our frame: from cal.miragon.io, from this
 * iframe, with originator CAL and this namespace in fullType (stricter than
 * embed.js, which reads only fullType). Everything else, other events and any
 * booking data included, is ignored.
 */
function onCalMessage(event: MessageEvent) {
  const frame = iframe?.contentWindow
  if (!frame || event.source !== frame || event.origin !== CAL_ORIGIN) return
  const msg: unknown = event.data
  if (typeof msg !== "object" || !msg) return
  const { originator, fullType, data } = msg as {
    originator?: unknown
    fullType?: unknown
    data?: unknown
  }
  if (originator !== "CAL" || typeof fullType !== "string" || !fullType.startsWith(EVENT_PREFIX))
    return
  switch (fullType.slice(EVENT_PREFIX.length)) {
    case "__iframeReady":
      frame.postMessage(HANDSHAKE, CAL_ORIGIN)
      // A reload inside the frame: the page is invisible again until its
      // next linkReady, so "Loading calendar…" comes back, with a new timeout.
      if (bookingState.value === "ready") {
        bookingState.value = "loading"
        startReadyTimer()
      }
      break
    case "__dimensionChanged": {
      const height = (data as { iframeHeight?: unknown } | null)?.iframeHeight
      if (typeof height === "number" && Number.isFinite(height) && height > 0)
        frameHeight.value = Math.min(Math.ceil(height), FRAME_MAX)
      break
    }
    case "linkReady":
      clearTimeout(readyTimer)
      bookingState.value = "ready"
      break
    case "linkFailed":
      clearTimeout(readyTimer)
      bookingState.value = "failed"
      break
    case "__scrollByDistance": {
      // Safari: the time slots are data.distance below the frame's top, and
      // the page in the frame cannot scroll this page. Scroll it here,
      // instead of the pending step scroll, so the slots land below the
      // sticky header (the page's scroll-padding-top) wherever the frame is.
      const distance = (data as { distance?: unknown } | null)?.distance
      if (typeof distance === "number" && Number.isFinite(distance) && iframe) {
        clearTimeout(routeTimer)
        const padding = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)
        const top = iframe.getBoundingClientRect().top + distance - (padding || 0)
        window.scrollBy({ top, behavior: scrollBehavior() })
      }
      break
    }
    case "__routeChanged":
      onRouteChanged()
      break
  }
}

onMounted(() => {
  bookingLink.value = withPageUtm(BOOKING_URL).toString()
  // Before the iframe gets its src, so no __iframeReady is lost.
  window.addEventListener("message", onCalMessage)
  loadBooking()
})

onBeforeUnmount(() => {
  clearTimeout(readyTimer)
  clearTimeout(routeTimer)
  window.removeEventListener("message", onCalMessage)
  iframe?.remove()
  iframe = undefined
})
</script>

<style scoped>
.contact {
  display: grid;
  grid-template-columns: 1fr 1.1fr;
  gap: 48px;
  /* The rules below are measured against a 24px line. */
  line-height: 24px;
}
/* Form controls take the section's font and line, not the browser's. */
.contact :where(button, input, textarea) {
  font-family: inherit;
  line-height: inherit;
}
@media (max-width: 900px) {
  .contact {
    grid-template-columns: 1fr;
  }
}

.label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--site-text-2);
  margin-bottom: 20px;
}
.label::before {
  content: "";
  width: 20px;
  height: 1px;
  background: var(--site-accent);
}

.title {
  font-size: clamp(28px, 3.5vw, 44px);
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.1;
  margin: 0 0 20px;
  color: var(--site-text-1);
}

.desc {
  font-size: 16px;
  line-height: 1.75;
  color: var(--site-text-2);
  margin: 0 0 28px;
}

.divider {
  height: 1px;
  background: var(--site-divider);
  margin-bottom: 20px;
}

.mailToggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  background: none;
  border: none;
  padding: 0;
  font-size: 14px;
  font-weight: 500;
  color: var(--site-text-1);
  cursor: pointer;
}
.mailToggle:hover {
  color: var(--site-accent);
}
.chevron {
  transition: transform var(--cd-motion-fast) var(--cd-ease);
}
.chevron.open {
  transform: rotate(180deg);
}

.mailForm {
  margin-top: 20px;
}

.form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.formRow {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
@media (max-width: 640px) {
  .formRow {
    grid-template-columns: 1fr;
  }
}

.formField {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.fieldLabel {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--site-text-2);
}

.input {
  background: var(--site-bg-soft);
  border: 1px solid var(--site-input-border);
  border-radius: var(--cd-radius-md);
  padding: 11px 14px;
  font-size: 14px;
  font-family: inherit;
  color: var(--site-text-1);
  outline: none;
  transition:
    border-color var(--cd-motion-fast) var(--cd-ease),
    background var(--cd-motion-fast) var(--cd-ease);
}
.input::placeholder {
  color: var(--site-text-3);
}
/* Focus is blue that must stay blue on a dark ground: --cd-blau-hell
   (5.38:1 on --cd-schwarz); the border change alone is too faint a cue. */
.input:focus {
  border-color: var(--cd-blau-hell);
  background: var(--site-bg-elv);
}
.input:focus-visible {
  outline: 2px solid var(--cd-blau-hell);
  outline-offset: 2px;
}
.textarea {
  resize: vertical;
}

.sendBtn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  align-self: flex-start;
  margin-top: 4px;
  padding: 10px 20px;
  border: none;
  border-radius: var(--cd-radius-pill);
  background: var(--site-button-bg);
  color: var(--site-button-text);
  font-size: 14px;
  font-weight: 600;
  /* Also the fallback's link, which .prose would underline. */
  text-decoration: none;
  cursor: pointer;
  transition:
    background var(--cd-motion-fast) var(--cd-ease),
    transform var(--cd-motion-fast) var(--cd-ease);
}
.sendBtn:hover:not(:disabled) {
  background: var(--site-button-bg-hover);
  color: var(--site-button-text);
  transform: translateY(-1px);
}
.sendBtn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.privacyNote {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--site-text-3);
}
.privacyNote a {
  color: var(--site-text-2);
  text-decoration: underline;
}
.privacyNote a:hover {
  color: var(--site-accent);
}

/* Status messages. The contact section sits on the always-dark landing, so
   they follow the CI's dark-ground rule: no tinted fill (the -soft tints are
   opaque light surfaces since tokens 1.8.0), white text, the edge in the
   status colour's -hell value. */
.sentMsg {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  color: var(--site-text-1);
  padding: 12px 16px;
  border: 1px solid var(--cd-success-hell);
  border-radius: var(--cd-radius-md);
  background: transparent;
}

.errorMsg {
  margin: 0;
  font-size: 14px;
  color: var(--site-text-1);
  padding: 12px 16px;
  border: 1px solid var(--cd-danger-hell);
  border-radius: var(--cd-radius-md);
  background: transparent;
}

.honeypot {
  position: absolute;
  left: -9999px;
  opacity: 0;
  pointer-events: none;
}

/* Cal's embed page has no background of its own, so the box's ground shows
   through: the page's (--cd-schwarz on screen); printing falls back to the
   light role. */
.bookingWrap {
  position: relative;
  border: 1px solid var(--site-border);
  border-radius: var(--cd-radius-lg);
  overflow: clip;
  background: var(--site-bg);
}
/* Brand gradient across the top edge of the frame */
.bookingWrap::before {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
  z-index: 1;
  background: var(--cd-gradient-brand);
}

/* 640px until the booking page reports its height (onCalMessage), and for
   the fallback. */
.bookingFrame {
  position: relative;
  height: 640px;
}

.frameHost {
  position: absolute;
  inset: 0;
}
/* The iframe is built by hand, so it carries no scope attribute. It stays
   hidden until the booking page reports linkReady, with "Loading calendar…"
   or the fallback on top, as embed.js keeps it, so no blank frame shows. */
.frameHost :deep(iframe) {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
  visibility: hidden;
}
.bookingFrame.ready .frameHost :deep(iframe) {
  visibility: visible;
}

.bookingFallback {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 16px;
  padding: 32px;
}
.fallbackText {
  margin: 0;
  max-width: 46ch;
  font-size: 15px;
  line-height: 1.6;
  color: var(--site-text-2);
}

.bookingLoading {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  font-size: 13px;
  color: var(--site-text-3);
}
</style>
