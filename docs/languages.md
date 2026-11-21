# Languages

Two different things, kept apart: the language of the desk's own screens, and the language a customer writes in.

## The desk's screens

Staff can pick **English** or **Spanish** from the menu at the top of the desk. The choice is kept in that browser.

How it works: the English label is the text in the code, and Spanish is a table from the English words to Spanish (`public/i18n.js`). A label with no entry stays in English. Only fixed labels written in the code pass through the table; nothing a customer or a colleague wrote is ever looked up in it.

**Coverage, as measured by a test, not guessed:** 122 of 243 fixed labels in the screen code have a Spanish entry, plus the fixed text of the page itself (tabs, filters, column heads, the keyboard list). That covers the working screens: the list, a conversation, replying, customers, the knowledge page and most of People and security. Still English: most of Setup, sentences that are built with a number or a name in them ("3 messages", "Ticket 41 was merged into this one"), error messages from the server, the reports' chart titles, and the alerts.

The Spanish was written by the build session and has not been read by a native speaker.

To add a language: add it to `LANGS` and add a table to `DICT` in `public/i18n.js`. No other file changes.

## The chat's own labels

The website chat's buttons and labels come in English, Spanish, French and German (`data-language` on the script tag, or `?lang=` on the plain page). See the top of `public/widget.js`.

## The language a customer writes in

- **It is guessed** from the customer's own words, among English, Spanish, French and German, and shown to staff on the conversation ("Wrote in Spanish"). The guess is made only when fairly sure; a short or mixed message is left unlabelled. Other languages are not recognised.
- **The chat's fixed lines** ("I do not know that yet, and I will not guess. A person on the team will reply here.", and five others) are said in the customer's language.
- **Answers from articles are in the language the articles are written in.** The stand-in model repeats the article. Nothing here translates an answer in the website chat.
- **Search is by words** and is tuned for English. A question in Spanish finds a Spanish article only where the words match, and will not find an English one.
- **With a real model, a drafted reply can be translated for a person to approve.** For an email or text in Spanish, French or German: the question is put into English so the articles can be searched; the answer is written and checked in English as always; the checked answer is then translated. The draft a person sees is the translation, marked "Translated by the model", with the checked English one hover away. A translation that changes any number is thrown away and the draft stays in English, with the reason shown. **The translation's wording is not checked by code**, which is why it is only ever a draft: nothing translated is sent without a person reading it. This path assumes the articles are in English.

## Proof

- `tests/i18n.test.ts`: labels in two languages, the coverage number above, no table entry for a label the desk does not use, and no customer text ever passed to the table.
- `tests/language.test.ts`: the guess on sixteen sample messages; the fixed lines in four languages; a Spanish and a German visitor told in their language; a translated draft against a fake model server, including a translation that changes a number.
- Not proven: any of this against a real model; the quality of any translation; the Spanish labels read by a Spanish speaker.
