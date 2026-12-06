<!--
  Contact section ported from the marketing site this one replaces: a
  Calendly booking calendar and a collapsible mail form.

  The form submits to Netlify Forms (AJAX POST, urlencoded). It stays in the
  DOM via v-show, so the prerendered HTML carries the data-netlify markup
  that Netlify's form detection needs. That is why this is an island
  (landing/BrandContactIsland.astro, client:visible) and never client:only,
  which would leave the form out of the HTML.

  Calendly is gated here, not by the CMP's autoblocker. The consentmanager
  CMP (data/head.ts) knows Calendly as vendor s1430 but maps none of its
  domains to it, and with "block unknown" off the autoblocker lets such an
  embed through once any purpose has consent, which the always-on purposes
  always have. So the component asks the CMP itself
  (getCMPData().vendorConsents.s1430) and follows its "consent" and
  "settings" events:
  - consent: the component builds the Calendly iframe itself (no widget.js)
    with data-cmp-ab="1", so the autoblocker leaves it alone;
  - no consent, or no answer from the CMP within 3 s (blocked or broken):
    a placeholder with a button that stores the consent (setVendorConsent)
    and loads the calendar, and a link to the booking page on calendly.com;
  - consent withdrawn later (the CMP's settings screen): the iframe goes and
    the placeholder comes back.
  The frame follows Calendly's calendly.page_height messages, so every
  bookable day shows without scrolling inside the iframe. Colours come from
  the site's CSS variables (styles/tokens.css, CI tokens), the Calendly
  embed included, whose URL colours are read from the tokens when it loads.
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
      <div class="calendlyWrap">
        <div ref="calendlyRef" class="calendlyFrame" :class="{ ready: calendlyState === 'ready' }">
          <!-- The iframe goes in here by hand (loadCalendly); Vue renders no child into it. -->
          <div ref="frameHost" class="frameHost" />
          <div v-if="calendlyState === 'consent'" class="calendlyConsent">
            <p class="consentText">
              The calendar comes from Calendly, which sets cookies and processes your data in the
              USA. Loading it stores your consent for Calendly. You can withdraw it at any time in
              the privacy settings (the icon at the bottom left).
            </p>
            <button type="button" class="sendBtn" @click="allowCalendly">Load the calendar</button>
            <a class="consentLink" :href="CALENDLY_URL" target="_blank" rel="noopener noreferrer"
              >Book on calendly.com instead</a
            >
          </div>
          <p v-else-if="calendlyState !== 'ready'" class="calendlyLoading" role="status">
            Loading calendar…
          </p>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue"

const CALENDLY_URL = "https://calendly.com/miragon-ai/miragon-ai-discovery-call"
// Calendly embed colours ← CI tokens, so the embed follows a token update
// without a second copy of the values here. The primary stays white: Calendly
// draws bookable dates in the primary on a tint of itself, which no CI accent
// clears at WCAG AA there (--cd-gruen 4.1:1, --cd-blau-hell 3.5:1).
const CALENDLY_COLORS = {
  background_color: "--cd-schwarz",
  text_color: "--cd-weiss",
  primary_color: "--cd-weiss",
} as const
// The page parameters widget.js passes on to Calendly (getUtmParamsFromHost).
const UTM_PARAMS = [
  "utm_campaign",
  "utm_source",
  "utm_medium",
  "utm_content",
  "utm_term",
  "salesforce_uuid",
] as const

/**
 * A token's colour as the 6-digit hex (no "#") Calendly takes, or null when
 * the token is not a hex colour. The token file writes #FFFFFF, but the
 * production build minifies that to #fff, and getComputedStyle hands back
 * the minified text: only accepting six digits dropped text_color and
 * primary_color from the live URL (issue #30). So #rgb and #rgba expand,
 * #rrggbbaa loses its alpha, which Calendly cannot take.
 */
function calendlyHex(value: string): string | null {
  const match = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value.trim())
  if (!match) return null
  const hex = match[1].toLowerCase()
  const long = hex.length <= 4 ? [...hex].map((digit) => digit + digit).join("") : hex
  return long.slice(0, 6)
}

function calendlyUrl(el: HTMLElement): string {
  const style = getComputedStyle(el)
  const params = new URLSearchParams()
  for (const [param, token] of Object.entries(CALENDLY_COLORS)) {
    const hex = calendlyHex(style.getPropertyValue(token))
    if (hex) params.set(param, hex)
    else if (import.meta.env.DEV)
      console.warn(`Calendly ${param}: ${token} is not a hex colour, Calendly uses its default`)
  }
  // What widget.js adds for an inline embed (getQuery): embed_domain,
  // embed_type and the page's UTM parameters, so a booking keeps its
  // campaign. hide_gdpr_banner is a Calendly URL option, not from widget.js:
  // it drops Calendly's own cookie banner (a second one on the page), since
  // the visitor has consented to Calendly before this URL loads.
  params.set("embed_domain", location.host)
  params.set("embed_type", "Inline")
  const page = new URLSearchParams(location.search)
  for (const key of UTM_PARAMS) {
    const value = page.get(key)
    if (value) params.set(key, value)
  }
  params.set("hide_gdpr_banner", "1")
  return `${CALENDLY_URL}?${params}`
}

const mailOpen = ref(false)
const name = ref("")
const email = ref("")
const message = ref("")
const sent = ref(false)
const submitting = ref(false)
const error = ref<string | null>(null)
// pending: the CMP has not answered yet. consent: the placeholder asks for
// consent. loading: the iframe is in, Calendly has not loaded yet. ready.
const calendlyState = ref<"pending" | "consent" | "loading" | "ready">("pending")
const formRef = ref<HTMLFormElement>()
const calendlyRef = ref<HTMLDivElement>()
const frameHost = ref<HTMLDivElement>()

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

// Calendly is vendor s1430 in the consentmanager CMP (data/head.ts).
const CALENDLY_VENDOR = "s1430"
// "consent" fires on every decision, on setVendorConsent and on each load
// with a stored choice; "settings" once the CMP has its configuration.
const CMP_EVENTS = ["consent", "settings"] as const
// The frame follows Calendly's page height, from the height it has before
// Calendly reports one up to a cap for a long page, which then scrolls.
const FRAME_MIN = 640
const FRAME_MAX = 1400

type Cmp = (command: string, parameter?: unknown, callback?: unknown) => unknown
interface CmpData {
  vendorConsents?: Record<string, boolean> | null
}

function cmpApi(): Cmp | undefined {
  const api = (window as unknown as { __cmp?: unknown }).__cmp
  return typeof api === "function" ? (api as Cmp) : undefined
}

/** The CMP's consent for Calendly: null while the CMP loads or when it is missing. */
function cmpConsent(): boolean | null {
  try {
    const consents = (cmpApi()?.("getCMPData") as CmpData | undefined)?.vendorConsents
    if (!consents || typeof consents !== "object") return null
    return consents[CALENDLY_VENDOR] === true
  } catch {
    return null
  }
}

let iframe: HTMLIFrameElement | undefined
// The CMP's last answer. Only a false after a true withdraws the consent:
// a visitor who loads the calendar with the button while a blocker keeps
// the CMP from storing that keeps the calendar.
let lastConsent: boolean | null = null
let frameHeight = FRAME_MIN
let focusWhenReady = false
let fallbackTimer: ReturnType<typeof setTimeout> | undefined
let unmounted = false

function loadCalendly() {
  const host = frameHost.value
  if (!host || iframe) return
  iframe = document.createElement("iframe")
  // Before src: the autoblocker leaves an element with data-cmp-ab alone.
  iframe.setAttribute("data-cmp-ab", "1")
  iframe.setAttribute("title", "Book a call with Miragon on Calendly")
  iframe.addEventListener("load", markReady, { once: true })
  iframe.setAttribute("src", calendlyUrl(host))
  host.appendChild(iframe)
  calendlyState.value = "loading"
}

function markReady() {
  if (!iframe || calendlyState.value !== "loading") return
  calendlyState.value = "ready"
  // After the button, focus goes on to the calendar, unless the visitor
  // has moved on in the meantime.
  const active = document.activeElement
  if (focusWhenReady && (!active || active === document.body)) iframe.focus({ preventScroll: true })
  focusWhenReady = false
}

function unloadCalendly() {
  iframe?.remove()
  iframe = undefined
  frameHeight = FRAME_MIN
  calendlyRef.value?.style.removeProperty("height")
  calendlyState.value = "consent"
}

function syncCalendly() {
  if (unmounted) return
  const consent = cmpConsent()
  if (consent === true) loadCalendly()
  else if (consent === false) {
    if (iframe && lastConsent === true) unloadCalendly()
    else if (calendlyState.value === "pending") calendlyState.value = "consent"
  }
  if (consent !== null) lastConsent = consent
}

function allowCalendly() {
  focusWhenReady = true
  try {
    // Stores the consent in the CMP (and fires "consent"), so the calendar
    // loads at once on the next visit.
    cmpApi()?.("setVendorConsent", [CALENDLY_VENDOR, 1])
  } catch {
    /* the click is the consent: load anyway */
  }
  lastConsent = cmpConsent() ?? lastConsent
  loadCalendly()
}

/** Calendly's calendly.page_height message (what widget.js uses for its resize option). */
function onCalendlyMessage(event: MessageEvent) {
  if (event.origin !== "https://calendly.com" || !iframe || event.source !== iframe.contentWindow)
    return
  const data: unknown = event.data
  if (typeof data !== "object" || !data) return
  const { event: name, payload } = data as { event?: unknown; payload?: { height?: unknown } }
  if (name !== "calendly.page_height") return
  const height = Number.parseFloat(String(payload?.height))
  const frame = calendlyRef.value
  if (!Number.isFinite(height) || !frame) return
  const clamped = Math.min(Math.max(Math.ceil(height), FRAME_MIN), FRAME_MAX)
  if (clamped === frameHeight) return
  frameHeight = clamped
  frame.style.height = `${clamped}px`
  // Each step (a day's times, the form) starts at the top of the frame. When
  // the visitor works in the calendar and that top has scrolled out of
  // sight, bring it back, as widget.js does.
  if (document.activeElement === iframe && frame.getBoundingClientRect().top < 0)
    frame.scrollIntoView({ block: "start" })
}

onMounted(() => {
  window.addEventListener("message", onCalendlyMessage)
  const api = cmpApi()
  for (const name of CMP_EVENTS) {
    try {
      api?.("addEventListener", [name, syncCalendly, false], null)
    } catch {
      /* noop */
    }
  }
  syncCalendly()
  // No answer from the CMP (blocked, slow or broken): the placeholder, not
  // an endless "Loading calendar…". A later consent event still loads it.
  fallbackTimer = setTimeout(() => {
    if (calendlyState.value === "pending") calendlyState.value = "consent"
  }, 3000)
})

onBeforeUnmount(() => {
  unmounted = true
  clearTimeout(fallbackTimer)
  window.removeEventListener("message", onCalendlyMessage)
  const api = cmpApi()
  for (const name of CMP_EVENTS) {
    try {
      api?.("removeEventListener", [name, syncCalendly, false], null)
    } catch {
      /* noop */
    }
  }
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

/* The ground is the page's (--cd-schwarz on screen, the same black as
   Calendly's background_color); printing falls back to the light role. */
.calendlyWrap {
  position: relative;
  border: 1px solid var(--site-border);
  border-radius: var(--cd-radius-lg);
  overflow: clip;
  background: var(--site-bg);
}
/* Brand gradient across the top edge of the frame */
.calendlyWrap::before {
  content: "";
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
  z-index: 1;
  background: var(--cd-gradient-brand);
}

/* 640px until Calendly reports its page height (onCalendlyMessage). */
.calendlyFrame {
  position: relative;
  height: 640px;
}

.frameHost {
  position: absolute;
  inset: 0;
}
/* The iframe is built by hand, so it carries no scope attribute. It stays
   invisible until it has loaded, with "Loading calendar…" on top. */
.frameHost :deep(iframe) {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
  opacity: 0;
}
.calendlyFrame.ready .frameHost :deep(iframe) {
  opacity: 1;
}

.calendlyConsent {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 16px;
  padding: 32px;
}
.consentText {
  margin: 0;
  max-width: 46ch;
  font-size: 15px;
  line-height: 1.6;
  color: var(--site-text-2);
}
.consentLink {
  font-size: 14px;
  color: var(--site-accent);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.consentLink:hover {
  color: var(--site-text-1);
}

.calendlyLoading {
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
