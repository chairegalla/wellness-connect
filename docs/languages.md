# Languages

The app has English texts only, for now. The hospital group can add other languages. The requirement is in the `app-platform` spec, under "App language".

## How the app chooses its language

1. The language the patient chose under Profile > Language. It is kept on the phone, also after signing out.
2. Otherwise the first of the phone's own languages that the app has.
3. Otherwise English.

A text that is missing in a language shows in English. The Language button appears only once the app has more than one language. Reminders that are already set on the phone are set again with the new texts.

## Adding a language

1. Copy `mobile/src/i18n/en.json` to a file named after the language code, such as `te.json`, and have it translated. Keep the keys and the parts in `{{ }}`. Set `language.name` to the name of the language in that language.
2. Add it to `TEXTS` in `mobile/src/i18n/index.ts`. The app finds the rest by itself.
3. Plurals need the forms of that language, such as `days_one` and `days_other`.

## Before a second language goes live

These texts do not come from the app, so they stay in English until the backend changes:

- **Push messages, the notification inbox and SMS messages.** The backend writes them in English. `Account.language` in the database is meant for this, but the app does not send the choice yet and nothing reads it.
- **Names from the hospital system**, such as specialties and tests.

Reports, prescriptions and bills always stay as the hospital issued them.
