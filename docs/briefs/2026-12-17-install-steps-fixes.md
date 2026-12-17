# Build brief: install steps, round 2 fixes (Chrome on iPhone, bigger icon, more picture context, one-tap Android)

Written by Claude (architect) for Codex (builder), 2026-12-17. Kevin directs and carries this brief. This continues the work in your branch `feature/install-steps-visual` (commit `df2711d`): keep working in your existing worktree on that branch and add commits. Do not branch from `main`. Read `docs/briefs/2026-12-17-install-steps-visual.md` again first; it is still the spec unless this brief changes it.

Claude reviewed your build. What was good: tests, build and changed-file lint pass; no new lint errors versus `main`; collapsible phone sections and numbered cards work; the real app icon on the home screen picture is right. Kevin looked at your screenshots and answered five points. Everything below comes from his answers.

## The result Kevin wants to see

1. No bracketed English anywhere in Spanish or Portuguese.
2. Pictures that show more context around the thing to tap, like the approved prototype.
3. The app icon in the pictures clearly bigger.
4. On an Android phone where Chrome offers the install, one tap on the Android button opens Chrome's install pop-up.
5. Chrome on iPhone has its own steps beside Safari's.

Verify each on real output: updated Playwright WebKit and Chromium screenshots at 360 x 780 for en, es and pt (iPhone with Safari, iPhone with Chrome, Android), shown in a gallery Kevin can open.

## The point

Older, less technical Spanish and Portuguese speakers must be able to follow it. Kevin's words: "I actually like that there is more context" (about the prototype's fuller phone pictures), "it looks super small, needs to be a bit bigger" (the app icon). Do not make the pictures busier; make them clearer.

## 1. Remove the bracketed English (strings only)

Kevin decided (2026-12-17): use Google's own translations for the Spanish and Portuguese Android words, even though they are not confirmed on a real Spanish or Portuguese phone. In `src/lib/i18n/index.ts`:

| Key | Spanish | Portuguese |
|---|---|---|
| `install_visual_popup` (pop-up title) | Instalar app | Instalar app |
| `install_visual_menu_row` | Instalar y crear acceso directo | Instalar e criar atalho |
| `install_visual_alternate` | o Instalar app | ou Instalar app |

Search the file for every other `[` ... `]` placeholder and any English left in the es and pt blocks (for example the Android menu row strings) and fix them the same way. Add a test that fails if any es or pt string for this feature contains a square-bracketed English phrase or equals its English text where it should not (list the few allowed exceptions, such as "Mr Brush & Co" and "Chrome").

In your report, still list the Spanish and Portuguese Android words as unconfirmed on real phones.

## 2. More context in the pictures (match the approved prototype)

Kevin likes the prototype's fuller pictures better than the cropped slices. Redraw the step pictures so each shows the whole phone screen with the rest of the screen greyed out, like `docs/briefs/assets/install-steps/prototype-sheet.png` (read it from `docs/install-steps-brief`; the generator is `diagram-prototype.py` there). Specifically:

- **iPhone, Safari:** step 1 shows the page with Safari's bottom bar and the three dots ringed, next to the alternative with the Share button ringed (keep both layouts). Step 2: dimmed page with the menu list and Share ringed. Step 3: the share sheet with greyed rows, Add to Home Screen ringed, and a "scroll down" hint. Step 4: the Add sheet with Cancel, the Mr Brush name row, Open as Web App toggle ringed, and the Add button visible. Step 5: Add ringed. Step 6: home screen with the icon ringed and a dock.
- **Android main route:** page with the Install on Android button ringed and Chrome's bottom navigation bar (home, plus, tabs, three dots); then the dimmed page with the Install app pop-up and Install ringed; then the home screen.
- **Android fallback:** address bar at the top and the bottom bar with the three dots ringed; the menu with the Install row ringed (with the "or Install app" caption); the same pop-up; the home screen.

Keep what you did well: real text from i18n, `role="img"` and translated `aria-label`, wrapping of long labels, text at least 12 px at 300 px width, and the ring style. A portrait phone picture is taller than your landscape crop: cap the picture width at about 240 px and centre it so a card does not become taller than a phone screen.

## 3. Bigger app icon

The app icon in the pictures (home screen picture, the Add sheet's name row, the Install app pop-up) is too small. Make the icon at least 56 px wide in a 300 px wide picture on the home screen picture (the ringed icon is the focus of that picture, so make the ring and icon about twice the size they are now), and at least 44 px in the pop-up and the Add sheet. Keep the real `/icon-192.png`, keep its aspect ratio, and make sure it is not cropped or squashed. Check the result on a screenshot.

## 4. One tap on Android (change the behaviour of the Android header button)

Today the Android header button only opens the steps, and a second "Install on Android" button inside starts the install. Kevin wants one tap: when Chrome is offering the install (`canInstall` is true and `available` is true, as today's `onInstall` condition), tapping the Android header button must open the guide **and** call `install()` once. Rules:

- Only when the button opens the guide (expanding), not when it collapses.
- Never call `install()` twice from one tap, and never when `available` is false; in that case just open the guide (the fallback steps are inside).
- If the pop-up is dismissed or fails, the guide stays open so the person can use the menu steps. Keep the existing `.catch` warning.
- Keep the in-guide "Install on Android" button for people who dismissed the pop-up and want to try again.
- Add Playwright cases: one tap fires the synthetic prompt once; second tap collapses without prompting; no prompt when not available.

## 5. Chrome on iPhone gets its own steps (beside Safari)

Kevin: Chrome should get its own steps alongside Safari, the two most used browsers. Checked 2026-12-17 against Google's own page, support.google.com/chrome/answer/9658361 (iPhone and iPad):

1. Open **Chrome**.
2. Go to the page.
3. On the right of the address bar, tap **Share** (the square with an up arrow).
4. Find and tap **Add to Home Screen**.
5. Confirm or edit the details and tap **Add**. Then open Mr Brush from the home screen.

Google adds: if the web app feature is available, the shortcut opens as an app; otherwise it opens in the default browser. So do not claim notifications will work from a Chrome shortcut; say nothing about notifications in the steps, and mention in your report that this is unverified. The share sheet rows ("Add to Home Screen" and its Spanish and Portuguese equivalents) are the same iPhone words as the Safari table in the first brief, because the share sheet belongs to iOS. Reuse those strings; do not invent new ones.

Build:
- Inside the iPhone section, two sub-sections: **Safari** and **Chrome**, each collapsible with a full-width 48 px button and the browser's name as the label (Safari, Chrome; no translation needed). The detected browser's sub-section is open (Chrome when the user agent contains `CriOS/`, otherwise Safari). The other is closed. Firefox on iPhone (`FxiOS/`) opens the Safari sub-section by default; do not add Firefox steps.
- Chrome steps picture: full phone screen with Chrome's address bar at the top, the Share icon ringed on the right of the address bar, then the share sheet with Add to Home Screen ringed, then the Add sheet with Add ringed, then the home screen. Reuse the Safari share sheet, Add sheet and home screen pictures where they are identical.
- Chrome on iPhone can place the address bar at the bottom as a setting; I have not verified that. Add one line under step 3: "Not at the top? Look for the Share icon next to the address bar." in the three languages.
- Keep the existing "open this page in Safari" warning only for iPhone in-app browsers (`ios-webview`), not for Chrome or Safari.
- Update `src/lib/installPlatform.ts` and its test with a Chrome-on-iPhone case if you need a new helper; do not break the existing exports.

## Tests and checks required

- `npm test`, `npm run build`, `npx tsc -b`, and `npx eslint` on the changed files must pass. Repo-wide `npm run lint` has 45 errors on `main` that are not yours; do not fix them here, and say the count did not change.
- Playwright (WebKit and Chromium) at 360 x 780 for en, es and pt: iPhone with Safari UA, iPhone with Chrome UA (`CriOS/`), Android with Chrome UA, plus the one-tap cases in section 4.
- A gallery page (like your last one) with the screenshots, and the file path in the report.
- Contrast of body text and ring labels at least WCAG AA, as before.
- Report done, tested, reviewed and deployed as four separate states. List not verified: a real iPhone, a real Pixel, Spanish and Portuguese Android words on real phones, notifications from a Chrome-added iPhone shortcut.

## Out of scope

No merge, no push to `main`, no live release. Claude reviews again, then Kevin approves a merge with a pushed rollback tag `pre-install-steps-<date>`. No change to SMS, supervisor screens or edge functions. No new dependencies.
