<!--
  Contact section ported from the marketing site this one replaces
  (miragon-ai-website/src/components/ContactSection.tsx): Calendly inline
  widget + collapsible mail form. The form submits to Netlify Forms (AJAX
  POST, urlencoded); it stays in the DOM via v-show so the prerendered
  HTML carries the data-netlify markup Netlify's form detection needs.
  That is why it is an island (landing/BrandContactIsland.astro,
  client:visible) and never client:only, which would leave the form out of
  the HTML. Calendly loads client-side only (onMounted), keeping SSG builds
  clean. Colours come from the site's CSS variables (styles/tokens.css → CI
  tokens), the Calendly embed included, whose URL colours are read from the
  tokens at mount time.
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
        <div ref="calendlyRef" class="calendlyFrame">
          <p v-if="!calendlyReady" class="calendlyLoading">Loading calendar…</p>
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
  const query = params.toString()
  return query ? `${CALENDLY_URL}?${query}` : CALENDLY_URL
}

const mailOpen = ref(false)
const name = ref("")
const email = ref("")
const message = ref("")
const sent = ref(false)
const submitting = ref(false)
const error = ref<string | null>(null)
const calendlyReady = ref(false)
const formRef = ref<HTMLFormElement>()
const calendlyRef = ref<HTMLDivElement>()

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

let pollTimer: ReturnType<typeof setInterval> | undefined
let cancelled = false

function ensureScript() {
  if (document.querySelector('script[src*="calendly"]')) return
  const script = document.createElement("script")
  script.src = "https://assets.calendly.com/assets/external/widget.js"
  script.async = true
  document.body.appendChild(script)
}

function startPolling() {
  if (pollTimer) clearInterval(pollTimer)
  let attempts = 0
  pollTimer = setInterval(() => {
    attempts++
    if (cancelled) return
    const Calendly = (window as unknown as { Calendly?: { initInlineWidget?: Function } }).Calendly
    if (Calendly?.initInlineWidget && calendlyRef.value && !calendlyReady.value) {
      clearInterval(pollTimer)
      calendlyReady.value = true
      Calendly.initInlineWidget({
        url: calendlyUrl(calendlyRef.value),
        parentElement: calendlyRef.value,
      })
    } else if (attempts >= 40) {
      clearInterval(pollTimer)
    }
  }, 100)
}

onMounted(() => {
  ensureScript()
  startPolling()

  // The consentmanager CMP (loaded via head, see data/head.ts) autoblocks the
  // Calendly script until the visitor consents — retry once consent arrives
  // (same pattern as the marketing site's ContactSection).
  const cmp = (window as unknown as { __cmp?: Function }).__cmp
  if (typeof cmp === "function") {
    try {
      cmp("addEventListener", [
        "consent",
        () => {
          if (cancelled) return
          ensureScript()
          startPolling()
        },
        false,
      ])
    } catch {
      /* noop */
    }
  }
})

onBeforeUnmount(() => {
  cancelled = true
  if (pollTimer) clearInterval(pollTimer)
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

.calendlyWrap {
  position: relative;
  border: 1px solid var(--site-border);
  border-radius: var(--cd-radius-lg);
  overflow: clip;
  background: var(--cd-schwarz);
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

.calendlyFrame {
  height: 640px;
}

.calendlyLoading {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  margin: 0;
  font-size: 13px;
  color: var(--site-text-3);
}
</style>
