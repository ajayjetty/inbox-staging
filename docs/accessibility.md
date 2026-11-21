# Accessibility: a walk of every screen

Date: 2026-11-21. Check list used: the Web Content Accessibility Guidelines (WCAG) 2.2, levels A and AA, published by the W3C.

**What this is.** The build session walked the eight screens of the desk (Conversations, Customers, Knowledge, Reports, Sent, Audit trail, People and security, Setup) in a browser, in the light and the dark theme, at desktop width, at 375 pixels and at 320 pixels, and measured what can be measured by script: names of controls, colour contrast of every visible piece of text, sizes of things you click, sideways scrolling, and where keyboard focus goes.

**What this is not.** Nobody used a screen reader. Nobody who relies on assistive technology tried it. Zoom to 200 percent, voice control and high-contrast modes were not tried. The public chat script and the public help page were not walked. This is a first pass with findings, not a statement of conformance.

## Findings

| # | What was found | Guideline | State |
|---|---|---|---|
| 1 | In the light theme, grey text on list rows and tags measured 4.39 to 1 against its background. The rule is 4.5 to 1 | 1.4.3 Contrast (minimum) | **Fixed.** The grey was darkened; the lowest measured on any screen is now 4.77 to 1 (light) and above that in the dark theme. A test holds the two colours |
| 2 | The list of conversations is redrawn every five seconds, and the redraw threw keyboard focus back to the top of the page. Anyone moving through the list by keyboard lost their place every five seconds | 2.4.3 Focus order, 3.2.2 On input | **Fixed.** Focus and scroll position are put back on the same conversation after a redraw. Measured before and after |
| 3 | No way to skip the header and tabs | 2.4.1 Bypass blocks | **Fixed.** "Skip to the content" is the first Tab stop and moves focus to the open screen |
| 4 | The row of tabs was a navigation with no name, and nothing told a screen reader which tab is open | 1.3.1 Info and relationships, 4.1.2 Name, role, value | **Fixed.** The navigation is labelled, and the open tab and the open conversation carry `aria-current` |
| 5 | Tick boxes were 13 pixels square and two download links were 23 pixels tall | 2.5.8 Target size (minimum) | **Fixed.** Tick boxes are 18 pixels inside a label at least 24 tall; links are 24. On a phone-sized screen everything tapped is at least 40 |
| 6 | At 375 pixels the header took a third of the screen and the list and the conversation were stacked | 1.4.10 Reflow | **Fixed** (task 181). One pane at a time with a Back button, tabs in one sliding row. No sideways scrolling on any screen at 375 or at 320 pixels |
| 7 | Screen-reader labels (`aria-label`) were never translated when Spanish was chosen | 3.1.2 Language of parts | **Fixed for the labels that have a translation.** See `docs/languages.md` for what is still English |
| 8 | Several actions asked their question in the browser's own pop-up boxes (confirm, prompt, alert): deleting a person, merging, opting out, tags | 3.3.x, 4.1.2 | **Fixed** (task 201). Every question is now a labelled dialog in the page: focus stays inside it, Esc cancels, focus goes back to the button that opened it, and on a yes or no question Cancel has the focus first. Notices are spoken lines at the top of the page. Walked by script in a browser: a wrong word in "type delete" deletes nothing |
| 9 | A session ended after its idle time with no warning and no way to ask for more time | 2.2.1 Timing adjustable | **Fixed** (task 202). With about two minutes left a dialog says so and offers to stay signed in; anything done on the page counts as use. If the session does end, the sign-in page says why. The server side is tested; the dialog itself was **not walked in a browser** (it needs minutes of real waiting) |
| 10 | Status is shown by coloured tags ("Needs a person", "Draft waiting", target close or missed). Each tag also says it in words, so colour is not the only signal | 1.4.1 Use of colour | Fine as it is |
| 11 | Charts on the Reports screen | 1.1.1 Non-text content | Fine as it is: every chart's numbers are also given as a table under "The same numbers as tables" |
| 12 | The formatted view of an email is a frame with a title; the plain text of the same email is always shown first | 4.1.2 | Fine as it is |
| 13 | Every input, select and text box on all eight screens has a name a screen reader can read (a label, or an `aria-label`). No button is empty | 4.1.2, 3.3.2 | Fine as measured: 106 controls checked |
| 14 | Keyboard: every action reachable by mouse was reachable by Tab, and the single-key shortcuts are off while typing in a box | 2.1.1 Keyboard, 2.1.4 Character key shortcuts | Fine for the Conversations screen, which was walked by keyboard only in December. **Not re-walked** on the screens added since. Single-key shortcuts can now be switched off in the keyboard list (task 204), which is what 2.1.4 asks for; the choice is kept in that browser |
| 15 | New messages and alerts appeared in the list without any announcement | 4.1.3 Status messages | **Fixed** (task 203). When a refresh brings something new, one sentence is put in a polite live region ("New message from ...", or a count); a refresh with nothing new says nothing. Tested as a function; **not heard through a screen reader** |
| 16 | Error text from the server is in English whatever language is chosen | 3.1.1 | **Open** |

## How to repeat the measurements

Open the desk, open the browser's console, and for each screen count: form controls without a label, buttons without text, text whose contrast with its background is under 4.5 to 1 (3 to 1 for large text), and anything clickable under 24 pixels. The numbers above were taken that way on the demo data. `tests/accessibility.test.ts` keeps the parts that can be held without a browser: the two theme greys, the skip link, the labelled navigation, and the phone rules.

## What a real review should do next

1. A full pass with a screen reader on macOS and on Windows, starting with replying to a conversation.
2. The same walk on the public chat and the public help page, which customers use.
3. Zoom to 200 percent and text spacing.
4. Replace the pop-up boxes (finding 8).
