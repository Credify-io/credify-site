---
version: alpha
name: Credify
description: Baseline of the live Credify site, recorded before the revamp.
colors:
  primary: "#a7f3d0"
  on-primary: "#022c22"
  background: "#000000"
  background-tinted: "#070808"
  surface: "#0a0a0a"
  on-surface: "#ffffff"
  on-surface-strong: "rgba(255, 255, 255, 0.86)"
  on-surface-muted: "rgba(255, 255, 255, 0.72)"
  on-surface-faint: "rgba(255, 255, 255, 0.56)"
  border: "rgba(255, 255, 255, 0.14)"
  border-strong: "rgba(255, 255, 255, 0.26)"
  error: "rgba(248, 113, 113, 0.85)"
typography:
  display:
    fontFamily: Geist
    fontSize: 6.25rem
    fontWeight: 700
    lineHeight: 0.96
    letterSpacing: -0.052em
  headline:
    fontFamily: Geist
    fontSize: 4.2rem
    fontWeight: 700
    lineHeight: 0.95
    letterSpacing: -0.05em
  title:
    fontFamily: Geist
    fontSize: 1.6rem
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: -0.035em
  body-lg:
    fontFamily: Geist
    fontSize: 23px
    fontWeight: 500
    lineHeight: 1.55
  body-md:
    fontFamily: Geist
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: -0.011em
  body-card:
    fontFamily: Geist
    fontSize: 14.5px
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: -0.011em
  body-sm:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: -0.011em
  button:
    fontFamily: Geist
    fontSize: 14.5px
    fontWeight: 600
    letterSpacing: -0.005em
  label-mono:
    fontFamily: Geist Mono
    fontSize: 10.5px
    fontWeight: 500
    letterSpacing: 0.2em
rounded:
  field: 11px
  card-inner: 16px
  card: 22px
  full: 9999px
spacing:
  gutter-mobile: 20px
  gutter: 32px
  section-min: 80px
  section-max: 128px
  container-narrow: 920px
  container: 1360px
motion:
  hover:
    duration: 220ms
    timingFunction: cubic-bezier(0.32, 0.72, 0, 1)
  card:
    duration: 420ms
    timingFunction: cubic-bezier(0.32, 0.72, 0, 1)
  nav:
    duration: 520ms
    timingFunction: cubic-bezier(0.25, 1, 0.35, 1)
components:
  button-cta:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    typography: "{typography.button}"
    rounded: "{rounded.full}"
    height: 48px
    padding: 0 26px
  badge:
    backgroundColor: "{colors.on-primary}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.full}"
    padding: 10px 22px
  text-selection:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface-muted}"
    typography: "{typography.body-card}"
    rounded: "{rounded.card-inner}"
    padding: 28px 26px
  field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.field}"
    height: 52px
    padding: 14px 16px
---

# Credify

## Overview

**Status: baseline.** This records how the site looks today, taken from `styles/credify.css` and the rendered pages. It is not the target for the revamp. Change it on purpose as revamp decisions are made.

Credify helps US business owners who were turned down by banks find a lender. The current look is black, quiet and expensive, closer to a private bank card than a loan marketplace. Large tight headlines carry the page, and mint is used sparingly so that it draws the eye.

## Colors

- **Primary (#a7f3d0):** Mint. Used for status dots, icons, focus and glow around calls to action. It is an accent, not a large fill.
- **On-primary (#022c22):** Deep green. Text on mint, and the hero badge tint.
- **Background (#000000) and tinted background (#070808):** Sections alternate between them.
- **Surface (#0a0a0a):** Solid stand-in for the translucent card, field and button fills in the CSS.
- **Text:** White at full, 86%, 72% and 56% opacity. Use 56% only for fine print.
- **Borders:** White at 14%, or 26% on hover.

## Typography

Geist sets everything except small labels, which use uppercase Geist Mono with wide tracking. Headlines are bold with very tight tracking. One word or phrase in a headline may switch to a lighter italic for emphasis.

Four sizes are fluid. The format only accepts fixed values, so the tokens hold the largest size. Use these in CSS:

| Token | CSS font-size |
|:--|:--|
| display | `clamp(3rem, 6.5vw, 6.25rem)` |
| headline | `clamp(2.4rem, 5.5vw, 4.2rem)` |
| title | `clamp(1.35rem, 1.9vw, 1.6rem)` |
| body-lg | `clamp(19px, 1.55vw, 23px)` |

The CSS also uses many near-duplicate small sizes between 10.5px and 15.5px. They are left out here on purpose, so new work should use the sizes above.

## Layout

Content sits in a 1360px container, or 920px for narrow text, with 32px side gutters that drop to 20px at 720px and below. Section padding scales from 80px to 128px.

The CSS has no shared breakpoint scale: it uses 12 different maximum widths. The revamp should pick a small set.

## Elevation & Depth

Depth comes from layered dark surfaces, thin light borders and a one-pixel top highlight. Cards use a 6px outer shell around a darker inner core. The navigation becomes a blurred glass pill once the page scrolls.

## Shapes

Buttons, badges and the scrolled navigation are full pills. Cards are 22px outside and 16px inside, so the curves stay parallel across the 6px shell. Form fields are 11px.

## Motion & Micro-interaction

Hover changes are quick, card movement is slower, and the navigation change is slowest. All motion eases out without bounce. Every animation needs a `prefers-reduced-motion` fallback. The home page also has a WebGL scene in `js/three-scene.js`.

## Voice & Content Strategy

Direct, confident and short. Speak to an owner who has already heard "no". Use plain words such as "file", "partner" and "funded".

Do not add or repeat figures, guarantees, lender names or testimonials unless the owner has confirmed them. Claims in the current copy are not verified by this file.

## Components

- **Call to action** (`.btn .btn-outline .hero-cta-main`): dark pill, mint-tinted border and a round arrow icon. The 48px default is recorded above; the hero version is 64px tall and the compact one 42px. `.btn-primary` exists in the CSS, but no page uses it as a button.
- **Badge** (`.badge`, `.eyebrow-pill`): pill with a mint dot, placed above a headline.
- **Card** (`.card`): title, body and a footer line inside the shell and core described above.
- **Field** (`.field-input`, `.field-select`): dark fill, thin border, and a mint border with a soft ring on focus.

## Do's and Don'ts

- Do keep one main action per section.
- Do keep body text at 72% white or brighter.
- Do check every layout at 390px wide.
- Don't use mint for large backgrounds or long text.
- Don't add new font sizes, radii or breakpoints without adding them here first.
- Don't rely on color alone to show an error or a selected state.
