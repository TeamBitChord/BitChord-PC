# Adding a language to BitChord

Add **one JSON file** to this folder. The app and desktop controls discover it at build time. No TypeScript changes are needed.

For example, save this as `fr.json` for French.

```json
{
  "_name": "Français",
  "Home": "Accueil",
  "Search": "Rechercher",
  "Play {0}": "Lire {0}",
  "yt:listen again": "Réécouter"
}
```

- Name the file after the language code, such as `fr.json` or `pt-BR.json`. English is built in, so `en.json` is reserved.
- Use `_name` for the label in **Settings → Appearance → Language**. If omitted, the menu shows the language code.
- Copy keys from [es.json](es.json) and translate only the values. A partial catalog is fine. Missing or blank translations fall back to English.
- Keep placeholders such as `{0}` and `{1}`. You can move them to suit your language.
- Lowercase keys starting with `yt:` apply to YouTube Music headings and categories. Missing translations keep the original title from YouTube.

Rebuild the app to include the new file. An existing portable build keeps its bundled languages. **System** tries the exact locale first, then its parent language, then English.
