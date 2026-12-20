/*
 * The doctor's side of a video consultation. The hospital system opens this page with a link that
 * ends in `#<visit>.<key>`. The key is sent in a header only. What the patient or the doctor wrote
 * is always added as text, never as HTML.
 */
(() => {
  const $ = (id) => document.getElementById(id);
  const LINK_KEY = 'doctor-link';
  /** Coming back to the page loads the visit again, but not each time: every view is logged. */
  const RELOAD_AFTER_MS = 15_000;
  const LONGEST_WAIT_MS = 6 * 60 * 60_000;

  const NO_CONNECTION = 'The server could not be reached. Check the connection and try again.';
  const BAD_LINK =
    'This link does not work, or not any more. Please open the consultation again from the hospital system.';
  const MESSAGES = {
    VISIT_NOT_FOUND: BAD_LINK,
    JOIN_TOO_EARLY: 'The call cannot be opened yet.',
    VISIT_OVER: 'This consultation is over, or was cancelled.',
    DOCTOR_MISSED_VISIT: 'The call was not opened in time. The patient can choose another time.',
    CALL_NOT_STARTED: 'This is possible once you and the patient have joined the call.',
    IDENTITY_NOT_CONFIRMED: 'Please confirm the identity of the patient before you prescribe.',
    OUTCOME_SAVED: 'Notes had already been saved for this consultation, so nothing was added.',
  };

  let link = readLink();
  let visit = null;
  let loadedAt = 0;
  let timer;
  /** Counts the answers, so that an old one cannot replace a newer one. */
  let latest = 0;

  /** Takes the key out of the address bar. It stays in this tab, so that the page can be reloaded. */
  function readLink() {
    const [, visitId, key] = /^#([\da-f-]{36})\.([\w-]+)$/i.exec(location.hash) ?? [];
    if (visitId) {
      sessionStorage.setItem(LINK_KEY, JSON.stringify({ visitId, key }));
      history.replaceState(null, '', location.pathname);
      return { visitId, key };
    }
    return JSON.parse(sessionStorage.getItem(LINK_KEY) ?? 'null');
  }

  async function call(method, step = '', body) {
    let response;
    try {
      response = await fetch(`/v1/doctor-visits/${link.visitId}${step}`, {
        method,
        headers: {
          'X-Doctor-Key': link.key,
          ...(body && { 'Content-Type': 'application/json' }),
        },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw Object.assign(new Error(NO_CONNECTION), { code: 'NO_CONNECTION' });
    }
    const answer = await response.json().catch(() => ({}));
    if (response.ok) return answer;
    const other =
      response.status === 400
        ? 'Something that you entered was not accepted. Please check it.'
        : 'This did not work. Please try again in a moment.';
    throw Object.assign(new Error(MESSAGES[answer.code] ?? other), { code: answer.code });
  }

  function tell(text, isBad = false) {
    $('message').textContent = text;
    $('message').classList.toggle('bad', isBad);
    $('message').hidden = !text;
    if (isBad) $('message').scrollIntoView?.({ block: 'center' });
  }

  async function load() {
    const number = ++latest;
    loadedAt = Date.now();
    try {
      const loaded = await call('GET');
      if (number === latest) show(loaded);
      $('retry').hidden = true;
    } catch (error) {
      if (number !== latest) return;
      tell(error.message, true);
      $('retry').hidden = error.code === 'VISIT_NOT_FOUND';
    }
  }

  /** One thing at a time: the button cannot be pressed again until the answer is there. */
  async function run(button, action) {
    button.disabled = true;
    tell('');
    try {
      await action();
    } catch (error) {
      tell(error.message, true);
    } finally {
      button.disabled = false;
      if (visit) showButtons();
    }
  }

  const time = (iso, options) =>
    new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', ...options });
  const clock = (iso) => time(iso, { timeStyle: 'short' });

  function show(loaded) {
    latest++;
    visit = loaded;
    const { patient, accountHolder: holder, state } = visit;
    $('patient-name').textContent = patient.name;
    $('patient-age').textContent = `${patient.age} years, ${patient.gender}`;
    $('patient-id').textContent = patient.hospitalId;
    $('holder').hidden = !holder;
    if (holder) {
      const relation = holder.relationship === 'other' ? 'family member' : holder.relationship;
      $('holder-name').textContent = `${holder.name}, for their ${relation}`;
    }
    $('starts-at').textContent = time(visit.startsAt, { dateStyle: 'full', timeStyle: 'short' });
    $('call-text').textContent = callText();
    $('identity-text').textContent = visit.isIdentityConfirmed
      ? 'You confirmed that this is the patient.'
      : 'In the call, ask for the full name and the age, and compare them with the details above.';
    $('prescription-hint').textContent = visit.isIdentityConfirmed
      ? 'Leave it empty when you prescribe nothing.'
      : 'Confirm the identity of the patient first.';
    const isHeld = state === 'open' || state === 'over';
    $('identity').hidden = !isHeld || visit.isOutcomeSaved;
    $('outcome').hidden = !isHeld || visit.isOutcomeSaved;
    if (visit.isOutcomeSaved) clearForm();
    showButtons();
    $('visit').hidden = false;

    clearTimeout(timer);
    const next = { early: visit.opensAt, open: visit.closesAt }[state];
    if (next) {
      // The clock of this computer may be wrong, so never ask again at once.
      const wait = Math.max(Date.parse(next) - Date.now() + 1_000, RELOAD_AFTER_MS);
      timer = setTimeout(load, Math.min(wait, LONGEST_WAIT_MS));
    }
  }

  function callText() {
    if (visit.isOutcomeSaved) return 'The consultation is over, and your notes are saved.';
    switch (visit.state) {
      case 'early':
        return `You can open the call from ${clock(visit.opensAt)}.`;
      case 'open':
        return `You can open the call until ${clock(visit.closesAt)}. It opens in a new tab: keep this one open.`;
      case 'missed':
        return MESSAGES.DOCTOR_MISSED_VISIT;
      case 'cancelled':
        return 'This consultation was cancelled, or the patient did not come.';
      default:
        return 'The call cannot be opened any more. Until 24 hours after the start you can still save your notes, if the call took place.';
    }
  }

  function showButtons() {
    $('join').hidden = visit.state !== 'open' && visit.state !== 'early';
    $('join').disabled = visit.state !== 'open';
    $('confirm').hidden = visit.isIdentityConfirmed;
    $('prescription').disabled = !visit.isIdentityConfirmed;
    if (visit.state !== 'open') $('call-link-text').hidden = true;
  }

  async function join() {
    // Opened before the answer is there: browsers only allow a new tab at the moment of a click.
    const tab = window.open('', '_blank');
    try {
      const { url } = await call('POST', '/join');
      if (new URL(url).protocol !== 'https:') throw new Error('The call could not be opened.');
      if (tab) {
        tab.opener = null;
        tab.location.replace(url);
      } else {
        $('call-link').href = url;
      }
      $('call-link-text').hidden = Boolean(tab);
    } catch (error) {
      tab?.close();
      if (error.code !== 'NO_CONNECTION') void load();
      throw error;
    }
  }

  function addMedicine() {
    const item = $('medicine').content.cloneNode(true).firstElementChild;
    item.querySelector('.remove').addEventListener('click', () => {
      item.remove();
      numberMedicines();
      $('add').focus();
    });
    $('medicines').append(item);
    numberMedicines();
    item.querySelector('input').focus();
  }

  function numberMedicines() {
    const items = [...$('medicines').children];
    items.forEach((item, index) => item.setAttribute('aria-label', `Medicine ${index + 1}`));
    $('add').hidden = items.length >= 30;
  }

  function clearForm() {
    $('form').reset();
    $('medicines').replaceChildren();
    showReview(false);
  }

  const isDirty = () => $('summary').value !== '' || $('medicines').childElementCount > 0;

  function readOutcome() {
    return {
      summary: $('summary').value.trim(),
      medicines: [...$('medicines').children].map((item) => {
        const field = (name) => item.querySelector(`[name="${name}"]`);
        const value = (name) => field(name).value.trim();
        return {
          medicineName: value('medicineName'),
          ingredients: value('ingredients')
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean),
          dose: value('dose'),
          frequency: value('frequency'),
          timing: [...item.querySelectorAll('[name="timing"]:checked')].map((box) => box.value),
          ...(value('durationDays') && { durationDays: Number(value('durationDays')) }),
          ...(value('instructions') && { instructions: value('instructions') }),
          refillable: field('refillable').checked,
        };
      }),
    };
  }

  function describeMedicine(medicine) {
    const days = medicine.durationDays;
    return [
      medicine.medicineName,
      medicine.dose,
      medicine.frequency,
      medicine.timing.join(', '),
      days && `for ${days} ${days === 1 ? 'day' : 'days'}`,
      medicine.instructions,
      medicine.ingredients.length > 0 && `contains ${medicine.ingredients.join(', ')}`,
      medicine.refillable && 'may be ordered again',
    ]
      .filter(Boolean)
      .join(' · ');
  }

  function showReview(isShown) {
    $('review').hidden = !isShown;
    $('form').hidden = isShown;
  }

  function review() {
    const { summary, medicines } = readOutcome();
    $('review-summary').textContent = summary;
    $('review-medicines').replaceChildren(
      ...medicines.map((medicine) => {
        const item = document.createElement('li');
        item.textContent = describeMedicine(medicine);
        return item;
      }),
    );
    $('review-none').hidden = medicines.length > 0;
    tell('');
    showReview(true);
    $('review-title').focus();
  }

  async function save() {
    try {
      show(await call('POST', '/outcome', readOutcome()));
      tell('Saved. The patient can now read your notes in the app. You can close this page.');
    } catch (error) {
      // After a lost answer, the first try may have worked.
      if (error.code === 'OUTCOME_SAVED') await load();
      throw error;
    }
  }

  $('retry').addEventListener('click', () => run($('retry'), load));
  $('join').addEventListener('click', () => run($('join'), join));
  $('confirm').addEventListener('click', () =>
    run($('confirm'), async () => show(await call('POST', '/identity'))),
  );
  $('add').addEventListener('click', addMedicine);
  $('form').addEventListener('change', ({ target }) => {
    // Spaces alone are no answer.
    if (target.type === 'text' || target.type === 'textarea') target.value = target.value.trim();
  });
  $('form').addEventListener('submit', (event) => {
    event.preventDefault();
    review();
  });
  $('change').addEventListener('click', () => {
    showReview(false);
    $('summary').focus();
  });
  $('save').addEventListener('click', () => run($('save'), save));

  // Who is with the patient is only known once they have joined.
  document.addEventListener('visibilitychange', () => {
    const isOld = Date.now() - loadedAt > RELOAD_AFTER_MS;
    if (document.visibilityState === 'visible' && visit && isOld) void load();
  });
  window.addEventListener('beforeunload', (event) => {
    if (isDirty()) event.preventDefault();
  });
  // The link of another consultation, opened in the same tab.
  window.addEventListener('hashchange', () => {
    if (location.hash) location.reload();
  });

  if (link) void load();
  else tell(BAD_LINK, true);
})();
