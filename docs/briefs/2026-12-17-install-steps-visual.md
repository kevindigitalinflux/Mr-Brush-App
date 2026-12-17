# Build brief: visual, collapsible install steps (iPhone first, Android too)

Written by Claude (architect) for Codex (builder), 2026-12-17. Kevin directs and carries this brief. Build in your own git worktree from `origin/main`, never the main folder. Read `docs/HANDOFF.md` (newest entry) and `CLAUDE.md` first.

## The result Kevin wants to see

A cleaner who is not confident with phones opens the install page (or the install card on sign-in), sees only the steps for their own phone, and can follow them without reading much: one step at a time, a large number, one short sentence, and one picture that circles exactly the thing to tap. The other phone's steps are folded away but one tap opens them. iPhone matters most because its steps are the most complicated.

Check on real output: a Playwright WebKit screenshot (and Chromium) of the install page at 360 x 780 for each language (en, es, pt) and each phone type, which Kevin looks at before release. "Tests pass" is not enough.

## The point (what would make this correct but still wrong)

It would be wrong if the page is tidy but the pictures do not match what the phone actually shows, or the words in the picture are in a different language from the user's iPhone menus, or the text stays small and grey. The people who need this are older or less technical Spanish and Portuguese speakers. Big, plain, and matching the real screen matters more than looking clever.

## What exists today (read before changing)

- `src/components/install/InstallSteps.tsx` shows a short numbered list per phone (`phone: 'android' | 'ios'`, props `panelId`, `open`, `shareMenu`, `language`) and `InstallGlyph`.
- It is used by `src/components/install/InstallCard.tsx`. Find every other consumer with a search (the `/install` page and the notification prompt dialog may use the same strings), and keep them all working.
- Strings live in `src/lib/i18n/index.ts` (`setup_ios_*`, `install_*`, `setup_install_*`). No hardcoded text in components. Everything in en, es and pt.
- Components stay under 150 lines, named exports only, Tailwind utility classes only, no inline styles. SVG attributes are fine; use brand tokens from `CLAUDE.md` (green `#2F4A3D`, brass `#B8A77A`, ivory `#F4F4EE`, near black `#1A1C19`).
- Kevin tested the current page: the install link works and opens the page, but the steps are plain text with weak visual hierarchy.

## What to build

1. **Collapsible phone sections.** Two sections: iPhone and Android. Use native `<details>`/`<summary>` or a button with `aria-expanded` (your call, but keyboard and screen reader friendly). The phone detected from the user agent is open; the other is closed. If detection is unsure, open neither and show two large buttons "iPhone" and "Android". Tap targets at least 48 px tall.
2. **One step per card.** Each step: a big number badge, one sentence at 18 px or larger, one picture. Steps are stacked vertically, never side by side on a phone. Only the words that must be tapped are bold, and they match the phone's own wording (see the table below).
3. **Pictures are drawn, not photographed.** Draw them as inline SVG React components that take the language and render the phone's own menu words as real text. There is a working prototype of the drawings in `docs/briefs/assets/install-steps/diagram-prototype.py` and its output `docs/briefs/assets/install-steps/prototype-sheet.png` (three rows: en, es, pt). Match its idea: a phone outline, the screen simplified, everything not needed greyed out, and the single thing to tap inside a thick green ring with a brass tint. Improve it, do not copy its flaws: text inside pictures should be at least 12 px at 300 px width, ring and labels must not overflow (long Spanish and Portuguese labels wrap onto two lines), and each picture needs `role="img"` with a short translated `aria-label`.
4. **A "can't find it?" line.** Under the iPhone steps, a closed sub-section for the "Add to Home Screen is missing" case (Edit Actions, see below) and a line "Ask your supervisor" translated into the three languages.
5. **Keep it honest.** Do not claim a step that is not in Apple's current instructions. Keep the conditional wording for "Open as Web App": the toggle only appears on newer iPhones, so the caption says "if you see this".

## The iPhone steps (checked against Apple's own pages on 2026-12-17)

Source: support.apple.com/guide/iphone/iphea86e5236/ios (and `/es-es/`, `/pt-pt/` versions). Apple's steps for the current iOS 26:

1. Open **Safari** and go to the page.
2. Tap the **Page Menu** button (the three dots), then tap **Share**. If the user's Safari tab layout is Bottom or Top, there is a **Share** button (square with an up arrow) in the toolbar instead: tap that directly. Draw both versions as two small alternatives of step 1/2, labelled "Three dots?" and "Square with arrow?".
3. Scroll down the list and tap **Add to Home Screen**. If it is missing: scroll to the bottom, tap **Edit Actions**, then tap **Add to Home Screen** (this goes in the "can't find it?" section).
4. Turn on **Open as Web App** (if you see it).
5. Tap **Add**. The Mr Brush icon appears on the Home Screen. Open it from there.

The wording each phone shows (use these exact words in pictures and bold text; they are Apple's own):

| | English | Spanish (es-es) | Portuguese (pt-pt) |
|---|---|---|---|
| Share | Share | Compartir | Partilhar (Apple's pt-PT page prints "Share" in one place, treat as Partilhar) |
| Add | Add to Home Screen | Añadir a pantalla de inicio | Adicionar ao ecrã principal |
| Edit | Edit Actions | Editar acciones | Editar ações |
| Toggle | Open as Web App | Abrir como app web | Abrir como aplicação web |
| Confirm | Add | Añadir | Adicionar |
| Page Menu | Page Menu (three dots) | Menú de página | Menu Página |

Portuguese: Mr Brush is UK-only for now (Kevin, 2026-12-17), so Brazilian Portuguese does not matter. Use the pt-PT wording in the table. Keep the picture strings in `i18n` like every other string.

## The Android steps

Chrome only (Samsung Internet and other Android browsers are out of scope; keep the existing "open this page in Chrome first" line). Checked on 2026-12-17 against Google's own page, support.google.com/chrome/answer/9658361 (Android), in English and Spanish:

**Main route (tested by Kevin on his Pixel, 2026-12-17):** the install button in the app.
1. Open the page in **Chrome**.
2. Tap the app's own **Install on Android** button (it is on the sign-in install card and the install page). Chrome opens a pop-up titled **Install app**. In it: on the left the Mr Brush logo, next to it **Mr Brush & Co** in bold, and under that `app.mrbrushandco.co.uk`; at the bottom two buttons, **Cancel** and **Install**.
3. Tap **Install**. Then open Mr Brush from the home screen.

Draw step 2 as that pop-up (logo left, bold name, address under it, Cancel on the left and Install on the right, with Install ringed). The button only does something when Chrome offers the install, so if the pop-up does not appear, the person uses the menu route below.

**Fallback route (Chrome menu):**
1. On the right of the address bar, tap **More** (the three vertical dots). Kevin's Pixel has the address bar at the top.
2. Tap the row **Install app and create shortcut** (the exact words Kevin's Pixel shows when the app is not installed). Google's help page words it "Install and create shortcut", and the forum says "Install app" on some sites, so Chrome versions differ. Draw the Pixel wording and add the caption "or Install app".
3. Tap **Install** in the pop-up. Then open Mr Brush from the home screen.

The older wording "Add to Home screen" is retired. The menu row can vanish if the app is already on the phone; in that case the picture is not needed, because the app is installed.

The wording each language shows (Google's own words):

| | English | Spanish (es-ES) | Portuguese |
|---|---|---|---|
| Menu | More (three dots) | Más | Mais |
| Menu row | Install app and create shortcut (Pixel; Google's page says "Install and create shortcut") | Instalar y crear acceso directo (Google's Spanish page; Pixel wording unconfirmed) | Instalar e criar atalho (unconfirmed for Portugal) |
| Pop-up title | Install app | Instalar app (unconfirmed) | Instalar app (unconfirmed) |
| Pop-up buttons | Cancel, Install | Cancelar, Instalar | Cancelar, Instalar |

The pop-up and menu words come from Chrome in the phone's own language, so a Spanish phone may show slightly different words from the table. Treat the Spanish and Portuguese Android words as best available, and say so in the report.

Portuguese caveat: Google's Portuguese help page served the Brazilian version when I asked for Portugal's, so the Portuguese Android words above are unverified for pt-PT. Mark them in the report as unverified and ask Kevin or Roberto to confirm on a Portuguese-language Android before release, or fall back to the English words in brackets for Portuguese Android until confirmed.

The picture: the same phone outline and ring style as the iPhone steps. Main route: (1) the Install on Android button ringed on the page, (2) the Install app pop-up with Install ringed, (3) the icon on the home screen. Fallback route: (1) the three dots at the top right ringed (Kevin's Pixel has the bar at the top; Chrome can move it to the bottom on some phones, which I have not verified, so add one line "Three dots at the bottom? Same steps."), (2) the menu row ringed, (3) the pop-up with Install ringed, (4) the home screen icon.

## Gates and things only Kevin or Roberto can confirm

- Kevin has no iPhone. After release, Roberto (R001) checks the iPhone steps on his iPhone and says what is different. Drawn pictures are a faithful sketch, not a screenshot. If his phone differs, we fix the drawing.
- Real screenshots from Roberto are an optional second step, not part of this build. Build the components so a picture can be replaced by an image later.
- Apple moves buttons between iOS versions. The page must still read correctly for iOS 18 (no web-app toggle) and iOS 26.

## Pre-mortem: three ways this could match the brief and still disappoint

1. Pictures look neat but the real iPhone looks different. Mitigation: use Apple's exact words, show both Share layouts, caption the toggle "if you see this", and plan the Roberto check.
2. Spanish or Portuguese labels overflow or get tiny inside the pictures. Mitigation: render all three languages and look at them; wrap long labels.
3. The collapsed sections hide the steps from someone who needs them. Mitigation: the detected phone is open by default; the closed one is a full-width, clearly labelled button.

## Tests and checks required

- Unit or render tests: each language renders every step, no missing i18n key, each picture has an accessible label, the detected phone is open and the other closed, and both are reachable by keyboard.
- `npm test`, `npm run lint` (note: four `react-hooks/set-state-in-effect` errors in `Evidence.tsx` and `EvidenceFeed.tsx` are already on the live version), `npm run build`.
- Playwright WebKit and Chromium screenshots at 360 x 780, for en/es/pt and iPhone/Android, attached to the report.
- Colour contrast of body text and labels against their backgrounds meets WCAG AA.
- Report done, tested, reviewed and deployed as four separate states, and list anything not checked.

## Out of scope

No change to the SMS text, the Text install link button, supervisor screens, queue or edge functions. No new dependencies unless unavoidable (ask first). No live release: Claude reviews, then Kevin approves a merge with a pushed rollback tag `pre-install-steps-<date>`.
