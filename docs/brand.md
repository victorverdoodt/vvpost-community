**English** · [Português](brand.pt-BR.md)

# Brand and product: the frontend contract

The backoffice and the app are the consumers of the APIs VVPost documents, and the same agent that
changes the route changes the screen. That's why the project can also hold the visual contract:
the colors, fonts and spacing the screen has to follow. It shares the same three properties as the
rest of the documentation:

- **It references instead of copying.** The tokens live in a single file, and pages show the values
  with `{{> tokens}}` and `{{> contrast}}`.
- **It runs.** `vvpost lint` checks the tokens (format and contrast) and the frontend code against
  them: a theme that drifted, hand-written colors and fonts.
- **It follows the code.** The agent reads the brand with `get_brand` before touching the screen,
  and the findings come back in the `lint` of every write.

Out of scope: a component catalog with previews, a visual token editor and Figma sync. Component
rules and tone of voice go as text in a page (`docs/marca.md`).

## The tokens file

`brand/<name>.tokens.json` in the project (or at the workspace root, applying to every project
without its own), in the [W3C Design Tokens Community Group](https://www.designtokens.org/tr/drafts/format/)
(DTCG) format. It's the format Style Dictionary, Tokens Studio and Figma's variable export already
speak: the team can generate CSS or themes from the same file with those tools.

```json
{
  "color": {
    "$type": "color",
    "primary": { "$value": "#bd948a", "$description": "Rosé da clínica: botões e destaques" },
    "on-primary": { "$value": "#ffffff" },
    "link": { "$value": "{color.primary}" }
  },
  "font": { "ui": { "$type": "fontFamily", "$value": ["Quicksand", "sans-serif"] } },
  "space": { "2": { "$type": "dimension", "$value": { "value": 8, "unit": "px" } } },
  "$extensions": {
    "vvpost": {
      "modes": { "dark": { "color.primary": "#d4b6b2" } },
      "contrast": [{ "fg": "color.on-primary", "bg": "color.primary", "min": 4.5 }],
      "code": { "color.primary": ["palette.primary.main", "--primary"] },
      "sources": ["../app/**/*.{ts,tsx,css}"],
      "ignore": ["../app/**/*.test.tsx"]
    }
  }
}
```

What VVPost reads from DTCG:

- Nested groups; a token is the object with `$value`. `$type` comes from the token or the nearest
  group; an untyped alias inherits the type of the token it points to.
- `{group.token}` aliases, including inside composite values. A broken alias or a cycle is an error.
- Checked types: `color` (`#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()` or the object
  `{ "colorSpace": "srgb", "components": [r, g, b], "alpha": 1 }`), `dimension` (`{ "value", "unit" }`
  in `px`, `rem` or `em`, or the text `8px`), `fontFamily`, `fontWeight`, `number` and `duration`.
  The other DTCG types (`shadow`, `typography`, `border`...) are accepted and only have their aliases
  checked.

What DTCG doesn't cover goes in `$extensions.vvpost`, which other tools ignore:

| Key | What it does |
| --- | --- |
| `modes` | Values per mode, by token name: `{ "light": { "color.bg": "#f6f7f9" } }`. The `$value` is the default mode (`base`). |
| `contrast` | Pairs that need contrast: `{ "fg", "bg", "min" }` (or `[fg, bg, min]`), with `min` defaulting to 4.5 (WCAG AA for text). Checked in every mode. |
| `code` | Where each token lives in the code: `--name` is a CSS variable; anything else is a path in MUI's `createTheme` object (`palette.primary.main`). |
| `sources` | The frontend files lint checks, as globs relative to the project. They can go up to the Git repository root (`../app/**`), never beyond. |
| `ignore` | Globs left out. `node_modules`, `dist`, `out`, `build`, `.next`, `gen`, `vendor`, `bin`, `obj`, folders starting with a dot and `.min.js`/`.min.css` files are already excluded. |

## What lint checks

The rules are part of `vvpost:recommended` ([lint](lint.md)), so they show up in the app's Lint
panel, in `vvpost lint` and CI's `vvpost validate --lint`, and in the `lint` of every MCP write. The
team's ruleset can turn each one off or change its severity.

| Rule | Severity | What it catches |
| --- | --- | --- |
| `tokens-invalid` | error | The file doesn't match the format, a broken alias, a cycle, an invalid type or value, a malformed `$extensions.vvpost`. |
| `tokens-contrast` | error | A `contrast` pair below the minimum in some mode. The `hint` says how to pass: black or white text, or a darker or lighter background. If the color is the client's brand, the choice is theirs. |
| `brand-code-drift` | error | A CSS variable or `createTheme` key mapped in `code` with a value different from the token (in any mode). |
| `brand-hardcoded-color` | warning | A hand-written color that is a token's value: the `hint` names the token and how to use it (`var(--accent)`, `theme.palette.primary.main`). |
| `brand-unknown-color` | warning | A hand-written color that isn't part of the brand: the `hint` names the closest token (and whether it's nearly identical). Translucent black and white (shadows and scrims) don't count. |
| `brand-font` | warning | `font-family` (CSS) or `fontFamily` (JS) whose first font isn't in the tokens. Values with `var(...)` aren't checked. |
| `brand-spacing` | warning | `margin`, `padding` or `gap` (CSS, or `paddingTop: '13px'` in JS and `sx`) with a px or rem value that isn't on the scale: the `dimension` tokens of a `space`, `spacing`, `spacer` or `gap` group (`space.2`, `size.spacing.md`), in any mode, with 1rem = 16px. The `hint` names the closest token and the scale. Only applies with two or more tokens on the scale; `0`, unitless numbers (MUI's `theme.spacing` multiple), `em`, `var(...)` and `calc(...)` aren't checked. |

The code is read as text and CSS, without deeply understanding JSX or Razor: the goal is to catch
the stray literal and the drifted theme, not to validate the screen. CSS variable definitions and
the `createTheme` object don't count as stray colors (they're the definition); neither do comments
and link anchors (`href="#bad"`). Up to 3000 files of up to 512 KB per project.

For your own rules, the lint document has `$.tokens[*]` (the resolved tokens) and `$.brand[*]` (the
findings). For example, every color with a usage description:

```yaml
extends: [vvpost:recommended]
rules:
  cor-com-uso:
    description: Toda cor da marca diz onde se usa
    severity: warn
    given: "$.tokens[?(@.type == 'color')]"
    then: { field: description, function: truthy }
```

## In the app

Token files appear in the explorer, under **Marca** (Brand), and each one opens in its own tab:

- **Tokens**: one block per group, with the color swatch, name, type, resolved value (and the alias
  it came from), description and where the token lives in the code (`code`). With modes, the picker
  at the top switches values and swatches.
- **Contraste** (Contrast): the `contrast` pairs in the chosen mode, with a sample of the text on the
  background, the WCAG ratio, the minimum and whether it passes.
- **Código do frontend** (Frontend code): **Conferir o código** (Check the code) reads the files in
  `sources` and lists the `brand-*` findings with file, line and `hint`. It's on demand because it
  can read thousands of files.
- **JSON**: the raw file, with syntax checking. **Salvar** (Save, or `Ctrl+S`) only writes valid
  JSON, without the value of a workspace secret and without overwriting what changed on disk since
  it was opened (an agent over MCP, another editor); with no changes in the tab, it reloads on its
  own.

Format problems (`tokens-invalid`) show up at the top, with the line.

## In pages

| Directive | What it shows |
| --- | --- |
| `{{> tokens}}` | Every token: name, type, value, value in each mode and description. |
| `{{> tokens color}}` | Only the tokens in one group. |
| `{{> contrast}}` | The contrast pairs in each mode, with the WCAG ratio and whether they pass. |

The brand page (`docs/marca.md`) puts the tables together with what isn't a token: what each color
is for, tone of voice, component rules.

## In the documentation and the PDF

The project documentation can follow the same brand without copying the colors into
`vvpost.docs.json`: with `theme.tokens`, the PDF (heading, text, quote, cover and diagram colors,
and the fonts), the preview's accent color and the exported site's come from the tokens.

```json
{ "theme": { "tokens": {} } }
```

Without names, the usual ones apply, in this order:

| Field | Tokens looked up |
| --- | --- |
| `primary` (accent) | `color.primary`, `color.accent`, `color.brand` |
| `text` | `color.text`, `color.fg`, `color.foreground` |
| `heading` | `color.heading`, `color.title`; otherwise the text color |
| `font` (`fontFamily`) | `font.body`, `font.text`, `font.ui`, `font.sans`, `font.base` |
| `headingFont` (`fontFamily`) | `font.heading`, `font.display`, `font.title`; otherwise the text font |

For another name, write the token: `{ "tokens": { "primary": "color.rose", "mode": "light" } }`.
`mode` picks a mode from the file; PDF paper is white, so use the light mode when the brand's
default is dark. A color with transparency is laid over white. The font comes with the usual
fallbacks behind it, for machines that don't have it installed. A token that doesn't exist or isn't
the right type shows up in the template's problems (**Estilo**, Style, tab), and the rest still
applies.

A color or font written in `theme` itself wins over the token: useful when the PDF needs a different
color. In the documentation editor's **Estilo** tab, **Cores e fontes dos tokens da marca** (Colors
and fonts from the brand tokens) turns on `theme.tokens`, and the fields show the value coming from
the tokens.

## For the agent

`get_brand` in [MCP](mcp.md) returns the resolved tokens one line per token, with their use in the
code:

```text
color.primary=#bd948a (theme.palette.primary.main | theme.palette.secondary.dark)
color.on-primary=#ffffff
font.ui=Quicksand, sans-serif
```

The parameters are `mode` (one of the modes), `group` (a single group) and `withDescriptions` (each
token's `$description`). The whole VV family brand (28 tokens) fits in about 150 model tokens;
reading the CSS it came from would cost about 4,500. The snippet VVPost installs in
`AGENTS.md`/`CLAUDE.md` asks the agent to call `get_brand` before touching the frontend and to fix
`brand-*` and `tokens-*` findings in the same change.
