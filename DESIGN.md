---
version: alpha
name: Credify
description: Apple's website design system applied to Credify. Tokens come from the DesignMD extraction of apple.com.
colors:
  primary: "#0071E3"
  accent: "#2997FF"
  link: "#0066CC"
  canvas: "#FFFFFF"
  surface: "#F5F5F7"
  scene: "#000000"
  scene-tile: "#1D1D1F"
  on-primary: "#FFFFFF"
  on-scene: "#F5F5F7"
  on-scene-muted: "#A1A1A6"
  ink: "#000000"
  body: "#1D1D1F"
  muted: "#6E6E73"
  faint: "#86868B"
  hairline: "#D2D2D7"
  error: "#D70015"
  success: "#007D48"
typography:
  display-xl:
    fontFamily: -apple-system
    fontSize: 80px
    fontWeight: 600
    lineHeight: 1.05
    letterSpacing: -1.2px
  display-lg:
    fontFamily: -apple-system
    fontSize: 64px
    fontWeight: 600
    lineHeight: 1.06
    letterSpacing: -0.58px
  display-md:
    fontFamily: -apple-system
    fontSize: 56px
    fontWeight: 600
    lineHeight: 1.07
    letterSpacing: -0.28px
  display-sm:
    fontFamily: -apple-system
    fontSize: 48px
    fontWeight: 600
    lineHeight: 1.08
    letterSpacing: -0.14px
  display-xs:
    fontFamily: -apple-system
    fontSize: 40px
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: 0px
  heading-xl:
    fontFamily: -apple-system
    fontSize: 32px
    fontWeight: 600
    lineHeight: 1.13
    letterSpacing: 0.13px
  heading-lg:
    fontFamily: -apple-system
    fontSize: 28px
    fontWeight: 400
    lineHeight: 1.14
    letterSpacing: 0.2px
  heading-lg-strong:
    fontFamily: -apple-system
    fontSize: 28px
    fontWeight: 600
    lineHeight: 1.14
    letterSpacing: 0.2px
  heading-md:
    fontFamily: -apple-system
    fontSize: 24px
    fontWeight: 600
    lineHeight: 1.17
    letterSpacing: 0.22px
  heading-sm:
    fontFamily: -apple-system
    fontSize: 19px
    fontWeight: 600
    lineHeight: 1.21
    letterSpacing: 0.23px
  heading-xs:
    fontFamily: -apple-system
    fontSize: 14.04px
    fontWeight: 600
    lineHeight: 1.33
    letterSpacing: -0.12px
  body-md:
    fontFamily: -apple-system
    fontSize: 17px
    fontWeight: 400
    lineHeight: 1.18
    letterSpacing: -0.37px
  body-md-strong:
    fontFamily: -apple-system
    fontSize: 17px
    fontWeight: 600
    lineHeight: 1.47
    letterSpacing: -0.37px
  body-sm:
    fontFamily: -apple-system
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.29
    letterSpacing: -0.22px
  body-sm-strong:
    fontFamily: -apple-system
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1.29
    letterSpacing: -0.22px
  body-xs:
    fontFamily: -apple-system
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1
    letterSpacing: -0.12px
  body-xs-loose:
    fontFamily: -apple-system
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.33
    letterSpacing: -0.12px
  button:
    fontFamily: -apple-system
    fontSize: 17px
    fontWeight: 400
    lineHeight: 2.41
    letterSpacing: 0px
  caption-sm:
    fontFamily: -apple-system
    fontSize: 12px
    fontWeight: 600
    lineHeight: 1.33
    letterSpacing: -0.12px
  caption-xs:
    fontFamily: -apple-system
    fontSize: 10px
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: -0.08px
rounded:
  none: 0px
  xs: 8px
  sm: 11px
  md: 28px
  full: 9999px
spacing:
  xxs: 8px
  xs: 12px
  sm: 16px
  md: 20px
  lg: 24px
  xl: 28px
  xxl: 32px
  xxxl: 36px
  section: 40px
  band: 44px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.body-md}"
    rounded: "{rounded.full}"
    height: 44px
    padding: 11px 21px
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.muted}"
    typography: "{typography.body-md}"
    rounded: "{rounded.md}"
    padding: 30px 28px
  field:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.body}"
    typography: "{typography.body-md}"
    rounded: "{rounded.sm}"
    height: 52px
    padding: 13px 16px
  scene:
    backgroundColor: "{colors.scene}"
    textColor: "{colors.on-scene}"
  scene-tile:
    backgroundColor: "{colors.scene-tile}"
    textColor: "{colors.on-scene-muted}"
    rounded: "{rounded.md}"
  footer:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.muted}"
    typography: "{typography.body-xs-loose}"
---

# Credify

## Overview

Credify uses Apple's website design system: large quiet type, solid color blocks, one blue for everything interactive, and the 3D card as the product on stage. The source is the DesignMD extraction at https://designmd.me/discover/apple. `styles/credify.css` implements it.

## Colors

- **Primary (#0071E3):** filled buttons, focus rings and selected controls. Never decoration.
- **Link (#0066CC) and accent (#2997FF):** text links on light and dark. The source uses #2997FF everywhere, but it is too faint on white.
- **Canvas (#FFFFFF) and surface (#F5F5F7):** light sections alternate between them. Tiles take the other color.
- **Scene (#000000) and scene tile (#1D1D1F):** the heroes, calculator and closing call to action.
- **Ink, body and muted:** headings, copy and secondary copy.
- **Error and success:** additions for the forms, because the source has neither.

## Typography

The system font stack shows San Francisco on Apple devices. Other devices download Inter. SF Pro is not self-hosted.

Use only the sizes in the tokens. Weight is 400 or 600. Running text at 17px uses a 1.47 line height; the token's 1.18 is for single lines such as buttons. Section introductions use 19px at weight 400. Headline sizes are fluid:

| Use | CSS font-size |
|:--|:--|
| Page headline | `clamp(40px, 6.4vw, 64px)` |
| Section headline | `clamp(32px, 5.4vw, 56px)` |

## Layout

Content is 980px wide with 16px side gutters. Breakpoints are 1023px, 860px and 640px. Sections have 56px to 88px of vertical padding, and tiles sit 20px apart.

## Elevation & Depth

Depth comes from color blocking. There are no shadows or gradients. The navigation and the Solutions rail are the only blurred surfaces.

## Shapes

Tiles are 28px, fields 11px, and buttons and chips are full pills. The source also allows square cards; Credify uses the rounded one throughout.

## Motion

Keep the entire card visible below the homepage copy on first load. As the copy scrolls away, center the card and enlarge it before disassembly. Use the same scroll distance on all screens, 1.8 viewport heights plus the navigation height. The opening takes 26.4% of the scroll. Wrapped text changes the starting card size and position only. Use one motion curve and scroll sampler for mouse, trackpad and touch. As the card levels out, reveal “We understand the process inside and out to get our clients all the capital they need.” Keep it fixed above the card throughout separation, reassembly and the closing turn. Hold briefly on the final pose. On the final front-facing frame, “Ready for yours?” fades in and rises above the card. When scrolling back up, reverse the caption change and ease the card through every phase before it settles below the returning headline. Reduced motion uses a fitted still.

Content fades up once as it enters. Color changes take 0.2s. Everything respects `prefers-reduced-motion`.

`js/three-scene.js` draws one canvas behind the page. It shows only through the black scenes. The card is placed over the `data-card-stage` box on screen, so move the box to move the card.

## Voice & Content Strategy

Direct, confident and short. Speak to an owner who has already heard "no".

Do not add or repeat figures, guarantees, lender names or testimonials unless the owner has confirmed them.

## Components

- **Button** (`.btn`, `.btn-book`): blue pill, text only. `.btn-compact` is the navigation size.
- **Tile** (`.card`, `.stat-cell`, `.path-step`, `.ind-card`): no border and no hover effect.
- **Choice** (`.calc-pill`, `.amount-chip`, `.slot-btn`, `.day-tile`): thin gray outline, 2px blue when selected.
- **Field** (`.field-input`, `.field-select`): gray outline, 2px blue on focus.

## Do's and Don'ts

- Do keep one filled button per section.
- Do keep touch targets at least 44px high.
- Do check every layout at 390px wide.
- Don't use blue for anything that can't be clicked.
- Don't add shadows, gradients, textures or a second accent color.
- Don't rely on color alone to show an error or a selected state.
