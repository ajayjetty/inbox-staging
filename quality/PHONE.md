# Web and phone (QUALITY.md M4)

There is no native app. Every screen is one responsive page, so a screen change has its phone side in the same file. The narrow-screen rules are in `public/style.css` under `@media (max-width: 760px)`.

| Change | Phone side |
|---|---|
| All eight desk screens | Walked at 375 and 320 pixels on 2026-11-21: no sideways scrolling |
| Dialogs in place of browser pop-ups | Width limited to the screen |
| Erase receipt, first-run guide | Plain blocks in the same responsive cards |
