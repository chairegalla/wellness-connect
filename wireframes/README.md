# Wireframes

Low-fidelity wireframes for every screen of the Wellness Connect patient app, traced to the specs in [`openspec/specs/`](../openspec/specs/).

## Open them

Open `index.html` in a browser (double-click it). No build step or server is needed.

## Flows

| Code | Flow                        | Specs covered                     |
| ---- | --------------------------- | --------------------------------- |
| A    | Start and sign-in           | patient-accounts, app-platform    |
| B    | Home and app-wide screens   | app-platform, family-profiles     |
| C    | Find a doctor and branches  | doctor-directory                  |
| D    | Appointments                | appointment-booking               |
| E    | Video consultation          | telehealth-consultations          |
| F    | Medical records             | medical-records                   |
| G    | Bills and payments          | bill-payments, insurance-details  |
| H    | Pharmacy orders             | pharmacy-orders                   |
| I    | My medicines                | medication-management             |
| J    | Insurance                   | insurance-details                 |
| K    | Profile, family and privacy | patient-accounts, family-profiles |

The bottom tabs are Home, Appointments, Records, Pharmacy and Profile (design decision 2). My medicines, Bills, Insurance and Family are reached from Home and Profile.

## Edit them

- `screens.js` holds every screen as data: its ID, name, spec reference, app bar, tab and a list of elements.
- `render.js` turns that data into phone frames. `wireframes.css` holds the styles.

To change a screen, edit its entry in `screens.js` and reload the page. Element types:

| Type                                                                          | Arguments                                                        |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `title`, `text`, `muted`, `label`                                             | text                                                             |
| `input`, `select`                                                             | label, placeholder                                               |
| `search`                                                                      | placeholder                                                      |
| `btn`                                                                         | text, variant (`secondary`, `danger`, `ghost`, `disabled`)       |
| `btns`                                                                        | list of `[text, variant]`                                        |
| `link`, `emergency`                                                           | text                                                             |
| `card`                                                                        | `{ t, s: [lines], b: [badge, kind] or r: right text, act }`      |
| `rows`                                                                        | list of `[title, subtitle, right, [badge, kind]]` with an avatar |
| `plainrows`                                                                   | list of `[title, subtitle, right]`                               |
| `chips`, `seg`                                                                | labels, selected index                                           |
| `slots`                                                                       | labels, selected index, unavailable indexes                      |
| `img`                                                                         | label, height                                                    |
| `otp`                                                                         | number of boxes                                                  |
| `check`, `toggle`                                                             | label, on, subtitle or `locked`                                  |
| `notice`                                                                      | kind (`info`, `warn`, `danger`), text                            |
| `kv`                                                                          | list of `[key, value]`                                           |
| `steps`                                                                       | labels, current index                                            |
| `grid`                                                                        | labels                                                           |
| `table`                                                                       | headers, rows (end a row with `'!'` to flag it)                  |
| `video`, `callbar`, `bars`, `timer`, `icon`, `notif`, `clock`, `hr`, `spacer` | see `render.js`                                                  |

Screen options: `bar: { t, back, profile, r }`, `tab` (0–4), `pb` (active-profile banner), `offline`, `lock`, `note`, and `overlay: { kind: 'dialog' or sheet, title, el }`.
