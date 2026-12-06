// Tags every page carries in <head>. Rendered by
// components/site/HeadCommon.astro, which the website layout includes.
export interface HeadTag {
  tag: "script" | "link" | "meta"
  attrs: Record<string, string | boolean>
  content?: string
}

export const HEAD: HeadTag[] = [
  // consentmanager.net cookie consent (CMP 55146) with autoblocking, the same
  // setup as the marketing site this one replaces. The autoblocker holds back
  // third-party scripts and iframes from the domains the CMP maps to a vendor
  // until the visitor consents. It does not hold back the Calendly embed: the
  // CMP maps none of Calendly's domains to its vendor s1430. So the contact
  // block (components/vue/BrandContact.vue) gates Calendly itself on the CMP's
  // consent for s1430 and marks its iframe data-cmp-ab="1" for the
  // autoblocker to skip. Both stay classic, render-blocking scripts (a dynamic
  // tag here, never a bare <script> in .astro, which becomes a deferred
  // module) so they run before any script they have to block.
  { tag: "script", attrs: {}, content: 'window.cmp_setlang = "EN";' },
  {
    tag: "script",
    attrs: {
      type: "text/javascript",
      "data-cmp-ab": "1",
      src: "https://cdn.consentmanager.net/delivery/autoblocking/47e2555f7ae3.js?cmplang=EN",
      "data-cmp-host": "c.delivery.consentmanager.net",
      "data-cmp-cdn": "cdn.consentmanager.net",
      "data-cmp-codesrc": "0",
    },
  },
  // The CI app icon (green comet on blue), with a PNG fallback.
  {
    tag: "link",
    attrs: { rel: "icon", type: "image/svg+xml", href: "/logo/miragon-komet-blau.svg" },
  },
  { tag: "link", attrs: { rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon.png" } },
  // Always dark, as a fixed choice of the CI's dark mode (miragon-brand
  // 1.9.0): theme-color is the dark ground (--cd-schwarz) and color-scheme
  // dark until the token file sets it on <html data-cd-theme="dark">.
  { tag: "meta", attrs: { name: "theme-color", content: "#1D1D1D" } },
  { tag: "meta", attrs: { name: "color-scheme", content: "dark" } },
]
