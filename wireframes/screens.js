/* exported FLOWS */
// Screen catalogue for the Wellness Connect wireframes.
// Every screen names the spec capability and requirement it covers
// (openspec/specs/<capability>/spec.md). Names, amounts and branches are sample data.

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const FLOWS = [
  // ───────────────────────────── A. Start and sign-in
  {
    id: 'start',
    code: 'A',
    title: 'Start and sign-in',
    intro:
      'First launch, version and maintenance gates, registration with OTP, consent, record linking and the app lock.',
    screens: [
      {
        id: 'A1',
        name: 'Update required',
        spec: 'app-platform › Minimum app version',
        note: 'Shown when the app is older than the minimum version. Only the store link and emergency call work.',
        el: [
          ['spacer'],
          ['icon', '↑', 'wait'],
          ['title', 'Please update Wellness Connect'],
          ['muted', 'This version is no longer supported. Update to keep using the app safely.'],
          ['btn', 'Update from the store'],
          ['spacer'],
          ['emergency'],
        ],
      },
      {
        id: 'A2',
        name: 'Maintenance',
        spec: 'app-platform › Maintenance mode',
        el: [
          ['spacer'],
          ['icon', '⚙', 'wait'],
          ['title', 'We are improving the app'],
          ['muted', 'Planned maintenance until 6:00 AM today. Please try again then.'],
          ['btn', 'Try again', 'secondary'],
          ['spacer'],
          ['emergency'],
        ],
      },
      {
        id: 'A3',
        name: 'Welcome and sign-in',
        spec: 'patient-accounts › Sign-in, Mobile number registration · app-platform › Emergency access',
        note: 'One entry point for new and returning patients. Emergency call works without signing in.',
        el: [
          ['img', 'Wellness Hospital Group logo', 70],
          ['title', 'Your care, across every branch'],
          [
            'muted',
            'Book visits, see reports, pay bills and order medicines for you and your family.',
          ],
          ['input', 'Mobile number', '+91  98xxx xxxxx'],
          ['btn', 'Continue'],
          ['muted', 'We will send a one-time password (OTP) by SMS.'],
          ['spacer'],
          ['emergency'],
          ['link', 'Language: English ▾  ·  Help'],
        ],
      },
      {
        id: 'A4',
        name: 'Enter OTP',
        spec: 'patient-accounts › Mobile number registration (Incorrect OTP, OTP attempt limit)',
        bar: { t: 'Verify your number', back: true },
        el: [
          ['text', 'Enter the 6-digit code sent to +91 98xxx x4321'],
          ['otp', 6],
          ['notice', 'danger', 'That code is incorrect. 3 attempts left.'],
          ['link', 'Resend code in 0:24'],
          ['btn', 'Verify'],
          ['spacer'],
          ['muted', 'After 5 wrong attempts, verification is blocked for 15 minutes.'],
        ],
      },
      {
        id: 'A5',
        name: 'Your details',
        spec: 'patient-accounts › Mobile number registration',
        bar: { t: 'Create your account', back: true },
        el: [
          ['steps', ['Mobile number', 'Your details', 'Consent'], 1],
          ['input', 'Full name', 'As on your ID'],
          ['input', 'Date of birth', 'DD / MM / YYYY'],
          ['seg', ['Female', 'Male', 'Other'], null],
          ['input', 'Your nearest branch', 'Ameerpet (Lal Bungalow) ▾'],
          [
            'muted',
            'We use your mobile number and date of birth to find your existing hospital record.',
          ],
          ['spacer'],
          ['btn', 'Continue'],
        ],
      },
      {
        id: 'A6',
        name: 'Consent',
        spec: 'patient-accounts › Consent capture, Consent withdrawal',
        bar: { t: 'Before you start', back: true },
        el: [
          ['steps', ['Mobile number', 'Your details', 'Consent'], 2],
          ['check', 'I accept the Terms of use (v3.1)  · Read', true],
          [
            'check',
            'I accept the Privacy policy (v2.4), including how my health data is used  · Read',
            true,
          ],
          ['check', 'Send me health tips and offers (optional)', false],
          [
            'notice',
            'info',
            'You can review or withdraw consents later in Profile › Privacy and consents.',
          ],
          ['spacer'],
          ['btn', 'Create account'],
          ['muted', 'Create account is disabled until both required boxes are ticked.'],
        ],
      },
      {
        id: 'A7',
        name: 'Hospital record found',
        spec: 'patient-accounts › Existing hospital record linking',
        el: [
          ['spacer'],
          ['icon', '✓', 'ok'],
          ['title', 'We found your hospital record'],
          [
            'card',
            {
              t: 'Ravi Kumar',
              s: ['Hospital ID: WH-100234', 'Registered at Central branch, 2021'],
            },
          ],
          [
            'muted',
            'Your past visits, reports and bills from all branches will appear in the app.',
          ],
          ['spacer'],
          ['btn', 'Continue'],
        ],
      },
      {
        id: 'A8',
        name: 'Set up app lock',
        spec: 'patient-accounts › App lock with biometrics or PIN',
        bar: { t: 'Protect your health data' },
        el: [
          ['icon', '🔒', 'wait'],
          ['text', 'Lock the app when it has been in the background for more than 5 minutes.'],
          ['btn', 'Use fingerprint or face'],
          ['btn', 'Set a 4-digit PIN instead', 'secondary'],
          ['spacer'],
          ['muted', 'A PIN is always required as a fallback if biometrics fail.'],
        ],
      },
      {
        id: 'A9',
        name: 'App locked',
        spec: 'patient-accounts › App lock with biometrics or PIN (Unlock after inactivity)',
        note: 'No patient data is visible behind the lock. Record screens are also hidden in the app switcher.',
        el: [
          ['spacer'],
          ['img', 'Logo', 50],
          ['title', 'Welcome back, Ravi'],
          ['icon', '◉', 'wait'],
          ['btn', 'Unlock with fingerprint'],
          ['link', 'Use PIN'],
          ['spacer'],
          ['emergency'],
          ['link', 'Not you? Sign out'],
        ],
      },
    ],
  },

  // ───────────────────────────── B. Home and app-wide
  {
    id: 'home',
    code: 'B',
    title: 'Home and app-wide screens',
    intro:
      'Home summary, profile switching, notifications, offline and error states, help, and language.',
    screens: [
      {
        id: 'B1',
        name: 'Home',
        spec: 'app-platform › Home screen, Emergency access',
        tab: 0,
        bar: { t: 'Hello, Ravi', profile: 'Ravi (you)', r: '🔔 3' },
        el: [
          ['emergency'],
          [
            'card',
            {
              t: 'Next appointment',
              b: ['Tomorrow', 'info'],
              s: ['Dr. Meera Rao · Cardiology', '10:30 AM · Central branch · In-person'],
              act: 'View',
            },
          ],
          [
            'card',
            { t: 'Amount due', r: '₹ 4,250', s: ['2 bills · North and Central'], act: 'Pay' },
          ],
          [
            'card',
            {
              t: 'New reports',
              b: ['2 ready', 'ok'],
              s: ['Lipid profile · Thyroid panel'],
              act: 'Open',
            },
          ],
          ['card', { t: "Today's doses", r: '2 of 4', s: ['Next: Metformin 500 mg at 8:00 PM'] }],
          ['label', 'Quick actions'],
          ['grid', ['Book visit', 'Order medicines', 'My records']],
        ],
      },
      {
        id: 'B2',
        name: 'Switch profile',
        spec: 'family-profiles › Active profile switching',
        tab: 0,
        bar: { t: 'Hello, Ravi', profile: 'Ravi (you)' },
        el: [['img', 'Home (behind sheet)', 300]],
        overlay: {
          title: 'Whose care are you managing?',
          el: [
            [
              'rows',
              [
                ['Ravi Kumar (you)', 'WH-100234', '✓'],
                ['Anya Kumar', 'Daughter · 9 years', ''],
                ['Lakshmi Devi', 'Mother · 68 years', '', ['Shared', 'info']],
              ],
            ],
            ['btn', 'Manage family', 'secondary'],
          ],
        },
      },
      {
        id: 'B3',
        name: 'Home for a family member',
        spec: 'family-profiles › Active profile switching',
        note: 'Banner names the active profile on every screen while someone else is selected.',
        tab: 0,
        bar: { t: 'Anya', profile: 'Anya' },
        pb: 'Anya Kumar (daughter)',
        el: [
          ['emergency'],
          [
            'card',
            {
              t: 'Next appointment',
              s: ['Dr. Arjun Shah · Paediatrics', 'Fri 4:00 PM · Video'],
              act: 'View',
            },
          ],
          ['card', { t: "Today's doses", r: '1 of 2', s: ['Vitamin D3 drops at 9:00 PM'] }],
          ['label', 'Quick actions'],
          ['grid', ['Book visit', 'Order medicines', 'My records']],
        ],
      },
      {
        id: 'B4',
        name: 'Notification inbox',
        spec: 'app-platform › Notification inbox',
        bar: { t: 'Notifications', back: true, r: 'Settings' },
        el: [
          ['label', 'Today'],
          [
            'rows',
            [
              ['Report ready for Ravi', 'Lipid profile · 2 h ago', '', ['New', 'info']],
              ['Order out for delivery', 'Order #PH-2231 · 5 h ago', '', ['New', 'info']],
            ],
          ],
          ['label', 'Earlier'],
          [
            'rows',
            [
              ['Appointment reminder for Anya', 'Fri 4:00 PM video · Mon', ''],
              ['Refund processed', '₹ 600 · last week', ''],
              ['Insurer raised a query', 'Claim CL-8812 · last week', ''],
            ],
          ],
          ['muted', 'Kept for 90 days. Tapping opens the right profile and screen.'],
        ],
      },
      {
        id: 'B5',
        name: 'Notification settings',
        spec: 'app-platform › Notification preferences',
        bar: { t: 'Notification settings', back: true },
        el: [
          ['toggle', 'Appointments', true],
          ['toggle', 'Reports', true],
          ['toggle', 'Payments and refunds', true],
          ['toggle', 'Pharmacy orders', false, 'Still shown in your inbox'],
          ['toggle', 'Insurance', true],
          ['toggle', 'Health tips and offers', false, 'Off unless you turn it on'],
          ['toggle', 'Account security', true, 'locked'],
          ['muted', 'Dose reminders are set per medicine in My medicines.'],
        ],
      },
      {
        id: 'B6',
        name: 'Offline',
        spec: 'app-platform › Error and offline states (Device offline)',
        tab: 1,
        offline: true,
        bar: { t: 'Appointments', profile: 'Ravi (you)' },
        el: [
          [
            'card',
            {
              t: 'Dr. Meera Rao',
              b: ['Confirmed', 'ok'],
              s: ['Tomorrow 10:30 AM · Central branch'],
            },
          ],
          [
            'btns',
            [
              ['Reschedule', 'disabled'],
              ['Cancel', 'disabled'],
            ],
          ],
          ['muted', 'Actions that need the internet are disabled. Dose reminders keep working.'],
        ],
      },
      {
        id: 'B7',
        name: 'Service unavailable',
        spec: 'app-platform › Error and offline states (Hospital system unavailable)',
        tab: 2,
        bar: { t: 'Records', profile: 'Ravi (you)' },
        el: [
          ['spacer'],
          ['icon', '!', 'bad'],
          ['title', 'Records are temporarily unavailable'],
          ['muted', 'The hospital records system is not responding. Other features still work.'],
          ['btn', 'Try again', 'secondary'],
          ['spacer'],
        ],
      },
      {
        id: 'B8',
        name: 'Help and support',
        spec: 'app-platform › Help and support',
        bar: { t: 'Help and support', back: true },
        el: [
          ['search', 'Search questions'],
          [
            'plainrows',
            [
              ['Frequently asked questions', 'Booking, payments, reports'],
              ['Call a branch', 'Central, North, Lakeside'],
              ['Report a problem', 'Tell us what went wrong'],
              ['Send feedback', ''],
              ['Privacy and grievances', 'Grievance officer contact'],
            ],
          ],
          ['emergency'],
        ],
      },
      {
        id: 'B9',
        name: 'Report a problem',
        spec: 'app-platform › Help and support (Report a problem)',
        bar: { t: 'Report a problem', back: true },
        el: [
          ['select', 'What is it about?', 'Payments'],
          ['input', 'What happened?', 'Describe the problem (no health details please)'],
          ['check', 'Include app version and device model', true],
          ['spacer'],
          ['btn', 'Send'],
        ],
        overlay: {
          kind: 'dialog',
          title: 'Thanks, we have it',
          el: [
            ['text', 'Reference number: SR-40517'],
            ['btn', 'Done'],
          ],
        },
      },
      {
        id: 'B10',
        name: 'Grievance officer',
        spec: 'app-platform › Help and support (Grievance contact)',
        bar: { t: 'Privacy and grievances', back: true },
        el: [
          [
            'text',
            'If you have a concern about how your personal data is handled, contact our grievance officer.',
          ],
          [
            'kv',
            [
              ['Name', '[Grievance officer]'],
              ['Email', 'privacy@[hospital domain]'],
              ['Response', 'Within 7 days'],
            ],
          ],
          ['btn', 'Email the grievance officer', 'secondary'],
          ['link', 'Read the privacy policy'],
        ],
      },
      {
        id: 'B11',
        name: 'Language',
        spec: 'app-platform › App language',
        bar: { t: 'Language', back: true },
        el: [
          [
            'plainrows',
            [
              ['Use device language', 'Currently English', '✓'],
              ['English', '', ''],
              ['[More languages when added]', '', ''],
            ],
          ],
          ['muted', 'Reports and prescriptions are shown as the hospital issued them.'],
        ],
      },
    ],
  },

  // ───────────────────────────── C. Doctors and branches
  {
    id: 'doctors',
    code: 'C',
    title: 'Find a doctor and branches',
    intro: 'Search across all branches, filter, view a doctor and branch details.',
    screens: [
      {
        id: 'C1',
        name: 'Find a doctor',
        spec: 'doctor-directory › Doctor search',
        tab: 1,
        bar: { t: 'Find a doctor', back: true },
        el: [
          ['search', 'Doctor, specialty or symptom'],
          ['chips', ['Filters (2)', 'Video', 'Central', 'Cardiology'], 0],
          ['muted', '14 cardiologists across 3 branches'],
          [
            'rows',
            [
              ['Dr. Meera Rao', 'Cardiology · MD, DM · Central', 'Today 4:30 PM'],
              ['Dr. Kiran Patil', 'Cardiology · MD · North', 'Tomorrow'],
              ['Dr. S. Iyer', 'Cardiology · DNB · Lakeside', 'Wed', ['Video', 'info']],
            ],
          ],
        ],
      },
      {
        id: 'C2',
        name: 'Filters',
        spec: 'doctor-directory › Search filters',
        tab: 1,
        bar: { t: 'Find a doctor', back: true },
        el: [['img', 'Results (behind sheet)', 300]],
        overlay: {
          title: 'Filters',
          el: [
            ['label', 'Branch'],
            ['chips', ['All', 'Central', 'North', 'Lakeside'], 1],
            ['label', 'Consultation type'],
            ['seg', ['Any', 'In-person', 'Video'], 2],
            ['label', 'Language'],
            ['chips', ['English', 'Hindi', 'Telugu', 'Tamil'], 0],
            ['label', 'Doctor gender'],
            ['seg', ['Any', 'Female', 'Male'], 0],
            ['label', 'Fee'],
            ['chips', ['Under ₹500', '₹500–1,000', 'Over ₹1,000'], null],
            [
              'btns',
              [
                ['Clear', 'ghost'],
                ['Show 6 doctors', ''],
              ],
            ],
          ],
        },
      },
      {
        id: 'C3',
        name: 'No results',
        spec: 'doctor-directory › Doctor search (No results)',
        tab: 1,
        bar: { t: 'Find a doctor', back: true },
        el: [
          ['search', 'knee clicking'],
          ['icon', '?', ''],
          ['text', 'No doctors match "knee clicking".'],
          ['label', 'Try a related specialty'],
          ['chips', ['Orthopaedics', 'Sports medicine', 'Physiotherapy'], null],
        ],
      },
      {
        id: 'C4',
        name: 'Doctor profile',
        spec: 'doctor-directory › Doctor profile',
        tab: 1,
        bar: { t: 'Doctor', back: true },
        el: [
          ['rows', [['Dr. Meera Rao', 'Cardiology · MD, DM · 14 years', '']]],
          [
            'kv',
            [
              ['Languages', 'English, Hindi, Telugu'],
              ['Gender', 'Female'],
            ],
          ],
          ['label', 'Where and fees'],
          [
            'plainrows',
            [
              ['Central branch', 'In-person ₹800 · Video ₹600', ''],
              ['North branch', 'In-person ₹700 (Tue, Thu)', ''],
            ],
          ],
          ['label', 'Next available'],
          ['chips', ['Today 4:30', 'Tomorrow 10:30', 'Thu 9:00'], null],
          ['btn', 'Book appointment'],
        ],
      },
      {
        id: 'C5',
        name: 'Branches',
        spec: 'doctor-directory › Branch information',
        tab: 1,
        bar: { t: 'Our branches', back: true },
        el: [
          [
            'rows',
            [
              ['Central branch', '24×7 emergency · 2.1 km', 'Call'],
              ['North branch', 'Open 8 AM–9 PM · 6.4 km', 'Call'],
              ['Lakeside branch', '24×7 emergency · 11 km', 'Call'],
            ],
          ],
        ],
      },
      {
        id: 'C6',
        name: 'Branch details',
        spec: 'doctor-directory › Branch information (Navigate to branch)',
        tab: 1,
        bar: { t: 'Central branch', back: true },
        el: [
          ['img', 'Map', 110],
          ['text', '[Street address], [City] – [PIN]'],
          [
            'btns',
            [
              ['Directions', ''],
              ['Call', 'secondary'],
            ],
          ],
          ['label', 'Departments'],
          [
            'chips',
            ['Cardiology', 'Paediatrics', 'Orthopaedics', 'Oncology', 'Pharmacy', 'Lab'],
            null,
          ],
          ['label', 'Pharmacy'],
          ['muted', 'Home delivery within 8 km · Pickup 8 AM–10 PM'],
        ],
      },
    ],
  },

  // ───────────────────────────── D. Appointments
  {
    id: 'appointments',
    code: 'D',
    title: 'Appointments',
    intro:
      'Booking in-person and video visits, payment choice, limits, check-in, reschedule, cancel and hospital-made changes.',
    screens: [
      {
        id: 'D1',
        name: 'Choose a slot',
        spec: 'appointment-booking › Book appointment',
        tab: 1,
        bar: { t: 'Book with Dr. Meera Rao', back: true },
        el: [
          ['seg', ['In-person', 'Video'], 0],
          ['select', 'Branch', 'Central branch'],
          ['chips', ['Today', 'Tue 10', 'Wed 11', 'Thu 12', 'Fri 13'], 1],
          ['label', 'Morning'],
          [
            'slots',
            ['9:00', '9:15', '9:30', '9:45', '10:00', '10:15', '10:30', '10:45'],
            6,
            [1, 2, 4],
          ],
          ['label', 'Evening'],
          ['slots', ['4:00', '4:15', '4:30', '4:45'], null, [0]],
          [
            'kv',
            [
              ['Patient', 'Ravi Kumar'],
              ['Fee', '₹800'],
            ],
          ],
          ['btn', 'Continue'],
        ],
      },
      {
        id: 'D2',
        name: 'Review and payment choice',
        spec: 'appointment-booking › Consultation fee at booking (in-person)',
        tab: 1,
        bar: { t: 'Review booking', back: true },
        el: [
          [
            'kv',
            [
              ['Doctor', 'Dr. Meera Rao'],
              ['When', 'Tue 10 Dec, 10:30 AM'],
              ['Where', 'Central branch'],
              ['Patient', 'Ravi Kumar'],
              ['Fee', '₹800'],
            ],
          ],
          ['label', 'How would you like to pay?'],
          ['check', 'Pay now (refundable if cancelled 2+ hours before)', true],
          ['check', 'Pay at the branch on arrival', false],
          ['spacer'],
          ['btn', 'Pay ₹800 and confirm'],
        ],
      },
      {
        id: 'D3',
        name: 'Video slot held',
        spec: 'appointment-booking › Consultation fee at booking (Video booking needs payment) · telehealth › Not-for-emergencies notice',
        tab: 1,
        bar: { t: 'Video consultation', back: true },
        el: [
          [
            'notice',
            'warn',
            'Video consultations are not for emergencies. In an emergency, call an ambulance.',
          ],
          ['emergency'],
          ['muted', 'We are holding your slot. Pay within:'],
          ['timer', '09:42'],
          [
            'kv',
            [
              ['Doctor', 'Dr. Arjun Shah'],
              ['When', 'Fri 4:00 PM'],
              ['Patient', 'Anya Kumar'],
              ['Fee', '₹600'],
            ],
          ],
          ['btn', 'Pay ₹600'],
          ['muted', 'If payment is not completed in 10 minutes, the slot is released.'],
        ],
      },
      {
        id: 'D4',
        name: 'Booking confirmed',
        spec: 'appointment-booking › Book appointment (Successful booking)',
        tab: 1,
        el: [
          ['spacer'],
          ['icon', '✓', 'ok'],
          ['title', 'Appointment confirmed'],
          [
            'kv',
            [
              ['Booking ID', 'AP-77310'],
              ['Doctor', 'Dr. Meera Rao'],
              ['When', 'Tue 10 Dec, 10:30 AM'],
              ['Where', 'Central branch'],
            ],
          ],
          ['muted', 'We will remind you 24 hours and 2 hours before.'],
          [
            'btns',
            [
              ['Add to calendar', 'secondary'],
              ['Done', ''],
            ],
          ],
        ],
      },
      {
        id: 'D5',
        name: 'Slot just taken',
        spec: 'appointment-booking › Book appointment (Slot taken meanwhile)',
        tab: 1,
        bar: { t: 'Book with Dr. Meera Rao', back: true },
        el: [['img', 'Slot picker (behind dialog)', 300]],
        overlay: {
          kind: 'dialog',
          title: 'That slot was just booked',
          el: [
            ['text', 'Here are the next available times:'],
            ['slots', ['10:45', '11:00', '11:30', '12:00'], 0],
            ['btn', 'Book 10:45'],
          ],
        },
      },
      {
        id: 'D6',
        name: 'Booking limit reached',
        spec: 'appointment-booking › Booking limits',
        tab: 1,
        bar: { t: 'Book appointment', back: true },
        el: [['img', 'Booking (behind dialog)', 300]],
        overlay: {
          kind: 'dialog',
          title: 'You have 5 upcoming appointments',
          el: [
            [
              'text',
              'Each profile can have up to 5 upcoming appointments. Cancel or attend one to book another.',
            ],
            ['btn', 'See my appointments'],
            ['link', 'Close'],
          ],
        },
      },
      {
        id: 'D7',
        name: 'My appointments',
        spec: 'appointment-booking › Upcoming and past appointments',
        tab: 1,
        bar: { t: 'Appointments', profile: 'Ravi (you)', r: '+ Book' },
        el: [
          ['seg', ['Upcoming', 'Past'], 0],
          [
            'card',
            {
              t: 'Dr. Meera Rao',
              b: ['Confirmed', 'ok'],
              s: ['Tue 10 Dec, 10:30 AM', 'Central · In-person · Paid'],
            },
          ],
          [
            'card',
            {
              t: 'Dr. N. Reddy',
              b: ['Moved by hospital', 'warn'],
              s: ['Thu 12 Dec, 5:00 PM', 'North · In-person'],
              act: 'Review change',
            },
          ],
          [
            'card',
            {
              t: 'Dr. Arjun Shah',
              b: ['Video', 'info'],
              s: ['Fri 13 Dec, 4:00 PM', 'For Anya Kumar'],
            },
          ],
          ['muted', 'Past shows completed, cancelled and no-show visits.'],
        ],
      },
      {
        id: 'D8',
        name: 'Appointment details (checked in)',
        spec: 'appointment-booking › Check-in status',
        tab: 1,
        bar: { t: 'Appointment', back: true },
        el: [
          [
            'card',
            {
              t: 'Dr. Meera Rao',
              b: ['Checked in', 'ok'],
              s: ['Today 10:30 AM · Central branch · Room 214'],
            },
          ],
          ['label', 'Your queue token'],
          ['timer', 'C-17'],
          ['muted', '4 patients ahead of you'],
          ['hr'],
          [
            'plainrows',
            [
              ['Directions to Central branch', ''],
              ['Call the branch', ''],
            ],
          ],
        ],
      },
      {
        id: 'D9',
        name: 'Reschedule',
        spec: 'appointment-booking › Reschedule appointment',
        tab: 1,
        bar: { t: 'Reschedule', back: true },
        el: [
          ['muted', 'Current: Tue 10 Dec, 10:30 AM'],
          ['chips', ['Wed 11', 'Thu 12', 'Fri 13'], 0],
          ['slots', ['9:00', '9:30', '11:00', '11:30', '4:00', '4:30'], 2],
          ['btn', 'Move to Wed 11:00 AM'],
          ['hr'],
          [
            'notice',
            'warn',
            'Changes are allowed until 2 hours before. After that, call the branch: [branch phone].',
          ],
        ],
      },
      {
        id: 'D10',
        name: 'Cancel appointment',
        spec: 'appointment-booking › Cancel appointment',
        tab: 1,
        bar: { t: 'Appointment', back: true },
        el: [['img', 'Appointment (behind dialog)', 300]],
        overlay: {
          kind: 'dialog',
          title: 'Cancel this appointment?',
          el: [
            ['text', 'Dr. Meera Rao · Tue 10 Dec, 10:30 AM'],
            [
              'notice',
              'info',
              'You paid ₹800. It will be refunded in full to your original payment method.',
            ],
            [
              'btns',
              [
                ['Keep it', 'ghost'],
                ['Cancel visit', 'danger'],
              ],
            ],
          ],
        },
      },
      {
        id: 'D11',
        name: 'Hospital moved your appointment',
        spec: 'appointment-booking › Hospital-initiated changes',
        tab: 1,
        bar: { t: 'Change to your visit', back: true },
        el: [
          ['notice', 'warn', 'Dr. N. Reddy is unavailable at your original time.'],
          [
            'kv',
            [
              ['Was', 'Thu 12 Dec, 11:00 AM'],
              ['Now', 'Thu 12 Dec, 5:00 PM'],
              ['Where', 'North branch'],
            ],
          ],
          ['btn', 'Accept new time'],
          ['btn', 'Cancel with full refund', 'secondary'],
          ['link', 'See other doctors in Orthopaedics'],
          ['muted', 'You can cancel with a full refund even within 2 hours.'],
        ],
      },
      {
        id: 'D12',
        name: 'Missed appointment',
        spec: 'appointment-booking › Patient no-show',
        tab: 1,
        bar: { t: 'Appointment', back: true },
        el: [
          [
            'card',
            { t: 'Dr. Meera Rao', b: ['No-show', 'bad'], s: ['Mon 2 Dec, 9:30 AM · Central'] },
          ],
          ['muted', 'This visit was marked as not attended. The prepaid fee is not refunded.'],
          ['btn', 'Book again'],
        ],
      },
    ],
  },

  // ───────────────────────────── E. Video consultation
  {
    id: 'video',
    code: 'E',
    title: 'Video consultation',
    intro:
      'Consent, device check, waiting room, the call, reconnection, doctor no-show and the outcome.',
    screens: [
      {
        id: 'E1',
        name: 'Before you join',
        spec: 'telehealth › Not-for-emergencies notice, Telemedicine consent',
        bar: { t: 'Video consultation', back: true },
        pb: 'Anya Kumar (daughter)',
        el: [
          [
            'notice',
            'warn',
            'Not for emergencies. If this is an emergency, call an ambulance now.',
          ],
          ['emergency'],
          ['label', 'Telemedicine consent (v1.2)'],
          [
            'muted',
            'I agree to a video consultation with Dr. Arjun Shah. I understand the doctor may not be able to examine the patient physically and may advise an in-person visit.',
          ],
          ['check', 'I consent on behalf of Anya Kumar (my daughter)', true],
          ['btn', 'Agree and continue'],
          ['link', 'I do not agree'],
        ],
      },
      {
        id: 'E2',
        name: 'Device check',
        spec: 'telehealth › Device check',
        bar: { t: 'Check your device', back: true },
        el: [
          ['img', 'Camera preview', 160],
          [
            'plainrows',
            [
              ['Camera', '', '✓'],
              ['Microphone', 'Speak to test', '✓'],
              ['Network', 'Good', '✓'],
            ],
          ],
          ['btn', 'Go to waiting room'],
          [
            'notice',
            'info',
            'If camera or microphone is blocked, we explain why and link to Settings.',
          ],
        ],
      },
      {
        id: 'E3',
        name: 'Waiting room',
        spec: 'telehealth › Join consultation (Join on time)',
        bar: { t: 'Waiting room' },
        el: [
          ['spacer'],
          ['icon', '⏳', 'wait'],
          ['title', 'Dr. Arjun Shah will join shortly'],
          ['muted', 'Scheduled 4:00 PM. Please keep the app open.'],
          ['img', 'Your camera preview', 120],
          ['spacer'],
          ['btn', 'Leave waiting room', 'ghost'],
        ],
      },
      {
        id: 'E4',
        name: 'In call',
        spec: 'telehealth › Secure call, Patient identity confirmation',
        note: 'The doctor (web link) sees name, age, gender, hospital ID and the adult present, and confirms identity.',
        el: [
          ['muted', '🔒 Encrypted · Not recorded · 06:12'],
          ['video', 'Dr. Arjun Shah', 'You'],
          ['callbar', ['Mute', 'Camera', 'Flip', 'End']],
        ],
      },
      {
        id: 'E5',
        name: 'Reconnecting',
        spec: 'telehealth › Reconnection',
        el: [
          ['muted', '🔒 Encrypted · Not recorded'],
          ['video', 'Reconnecting… 0:18 of 1:00'],
          ['muted', 'Your connection dropped. We will keep trying for up to 60 seconds.'],
          ['callbar', ['Mute', 'Camera', 'End']],
        ],
      },
      {
        id: 'E6',
        name: 'Doctor did not join',
        spec: 'telehealth › Doctor no-show',
        bar: { t: 'Video consultation' },
        el: [
          ['icon', '!', 'bad'],
          ['title', 'Sorry, the doctor could not join'],
          ['muted', 'Dr. Arjun Shah did not join within 15 minutes. You will not be charged.'],
          ['btn', 'Reschedule for free'],
          ['btn', 'Get a full refund of ₹600', 'secondary'],
        ],
      },
      {
        id: 'E7',
        name: 'Consultation summary',
        spec: 'telehealth › Consultation outcome',
        bar: { t: 'Consultation summary', back: true },
        pb: 'Anya Kumar (daughter)',
        el: [
          [
            'kv',
            [
              ['Doctor', 'Dr. Arjun Shah'],
              ['Date', 'Fri 13 Dec, 4:00 PM'],
              ['Type', 'Video'],
            ],
          ],
          ['label', 'Doctor notes'],
          ['muted', '[Advice and follow-up from the doctor]'],
          ['label', 'e-Prescription'],
          ['rows', [['Paracetamol syrup 120 mg/5 ml', '5 ml · 3 times a day · 3 days', '']]],
          [
            'btns',
            [
              ['Order medicines', ''],
              ['Add to my medicines', 'secondary'],
            ],
          ],
        ],
      },
    ],
  },

  // ───────────────────────────── F. Medical records
  {
    id: 'records',
    code: 'F',
    title: 'Medical records',
    intro:
      'Reports, prescriptions and visit history from all branches, with download, share and audit.',
    screens: [
      {
        id: 'F1',
        name: 'Records',
        spec: 'medical-records › Lab reports, Prescriptions, Visit history',
        tab: 2,
        bar: { t: 'Records', profile: 'Ravi (you)' },
        el: [
          ['seg', ['Reports', 'Prescriptions', 'Visits'], 0],
          [
            'rows',
            [
              ['Lipid profile', 'Central · 8 Dec', '', ['Final', 'ok']],
              ['Thyroid panel', 'Central · 8 Dec', '', ['Final', 'ok']],
              ['Chest X-ray', 'North · 7 Dec', '', ['Pending', 'warn']],
              ['Biopsy report', 'Lakeside · 2 Dec', '', ['Awaiting doctor review', '']],
              ['Complete blood count', 'Central · Oct', '', ['Final', 'ok']],
            ],
          ],
        ],
      },
      {
        id: 'F2',
        name: 'Report details',
        spec: 'medical-records › Lab reports (View final report), Record access audit',
        tab: 2,
        bar: { t: 'Lipid profile', back: true, r: 'Share' },
        el: [
          ['muted', 'Central branch · Collected 8 Dec · Final'],
          [
            'table',
            ['Test', 'Result', 'Range'],
            [
              ['Total cholesterol', '242 mg/dL', '< 200', '!'],
              ['LDL', '162 mg/dL', '< 100', '!'],
              ['HDL', '48 mg/dL', '> 40'],
              ['Triglycerides', '140 mg/dL', '< 150'],
            ],
          ],
          ['muted', '▲ marks values outside the reference range.'],
          [
            'btns',
            [
              ['Download PDF', 'secondary'],
              ['Book follow-up', ''],
            ],
          ],
        ],
      },
      {
        id: 'F3',
        name: 'Report pending',
        spec: 'medical-records › Lab reports (Report not ready)',
        tab: 2,
        bar: { t: 'Chest X-ray', back: true },
        el: [
          ['icon', '⏳', 'wait'],
          ['title', 'Your report is being prepared'],
          ['muted', 'Expected by tomorrow, 6:00 PM. We will notify you when it is ready.'],
        ],
      },
      {
        id: 'F4',
        name: 'Awaiting doctor review',
        spec: 'medical-records › Sensitive results held for doctor review',
        tab: 2,
        bar: { t: 'Biopsy report', back: true },
        el: [
          ['icon', '🩺', 'wait'],
          ['title', 'Awaiting doctor review'],
          [
            'muted',
            'Your doctor will discuss this result with you. It will appear here once they release it.',
          ],
          ['btn', 'Book a visit with your doctor', 'secondary'],
        ],
      },
      {
        id: 'F5',
        name: 'Prescription',
        spec: 'medical-records › Prescriptions (Refill from prescription)',
        tab: 2,
        bar: { t: 'Prescription', back: true, r: 'Share' },
        el: [
          ['muted', 'Dr. Meera Rao · Central · 2 Dec'],
          [
            'rows',
            [
              ['Atorvastatin 20 mg', '1 at night · 30 days', ''],
              ['Metformin 500 mg', '1 twice a day · 30 days', ''],
            ],
          ],
          ['btn', 'Order from pharmacy'],
          ['btn', 'Add to my medicines', 'secondary'],
          ['link', 'Download PDF'],
        ],
      },
      {
        id: 'F6',
        name: 'Visits and admissions',
        spec: 'medical-records › Visit history',
        tab: 2,
        bar: { t: 'Records', profile: 'Ravi (you)' },
        el: [
          ['seg', ['Reports', 'Prescriptions', 'Visits'], 2],
          [
            'rows',
            [
              ['Cardiology OPD', 'Central · 2 Dec', ''],
              ['Admission: 3 days', 'Lakeside · Aug 2025', 'Discharge summary'],
              ['General medicine OPD', 'North · Jun 2025', ''],
            ],
          ],
        ],
      },
      {
        id: 'F7',
        name: 'Document viewer',
        spec: 'medical-records › Document download and share',
        tab: 2,
        bar: { t: 'Discharge summary', back: true, r: 'Share' },
        el: [
          ['img', 'PDF page 1 of 3', 360],
          [
            'muted',
            'Screenshots are blocked on Android; the screen is hidden in the app switcher.',
          ],
        ],
      },
    ],
  },

  // ───────────────────────────── G. Bills and payments
  {
    id: 'bills',
    code: 'G',
    title: 'Bills and payments',
    intro:
      'Bills from all branches, full and partial payment, deposits, receipts, invoices and refunds.',
    screens: [
      {
        id: 'G1',
        name: 'Bills',
        spec: 'bill-payments › Outstanding bills, Inpatient advance deposits',
        bar: { t: 'Bills and payments', back: true, profile: 'Ravi (you)' },
        el: [
          ['seg', ['Due', 'Paid', 'Refunds'], 0],
          [
            'card',
            {
              t: 'Advance deposit request',
              b: ['Admitted', 'warn'],
              s: ['Lakshmi Devi · Lakeside', '₹20,000 requested'],
              act: 'Pay',
            },
          ],
          [
            'card',
            {
              t: 'Bill WH-B-55120',
              r: '₹3,450',
              s: ['North branch · 5 Dec', 'Insurance covers ₹0'],
              act: 'View',
            },
          ],
          ['card', { t: 'Bill WH-B-55098', r: '₹800', s: ['Central branch · 2 Dec'], act: 'View' }],
        ],
      },
      {
        id: 'G2',
        name: 'Bill details',
        spec: 'bill-payments › Outstanding bills · insurance › Insurance applied to bills',
        bar: { t: 'Bill WH-B-55120', back: true },
        el: [
          ['muted', 'North branch · 5 Dec · Ravi Kumar'],
          [
            'kv',
            [
              ['Consultation', '₹700'],
              ['Lab tests', '₹1,950'],
              ['X-ray', '₹1,200'],
              ['Total', '₹3,850'],
              ['Insurance covers', '– ₹0'],
              ['Paid so far', '– ₹400'],
              ['Amount due', '₹3,450'],
            ],
          ],
          ['btn', 'Pay ₹3,450'],
          ['btn', 'Pay part of it', 'secondary'],
        ],
      },
      {
        id: 'G3',
        name: 'Pay part of a bill',
        spec: 'bill-payments › Partial payment',
        bar: { t: 'Pay part of bill', back: true },
        el: [
          ['input', 'Amount', '₹ 1,500'],
          ['muted', 'Between ₹100 and ₹3,450'],
          ['chips', ['₹500', '₹1,000', '₹1,500', 'Full'], 2],
          ['spacer'],
          ['btn', 'Pay ₹1,500'],
        ],
      },
      {
        id: 'G4',
        name: 'Secure checkout',
        spec: 'bill-payments › Online payment',
        note: 'Hosted by the payment gateway. The app never sees card details.',
        bar: { t: 'Payment', back: true },
        el: [
          ['notice', 'info', 'Secure checkout by the payment gateway'],
          [
            'kv',
            [
              ['Paying', 'Wellness Hospital – North'],
              ['Amount', '₹1,500'],
            ],
          ],
          [
            'plainrows',
            [
              ['UPI', 'Pay with any UPI app'],
              ['Card', 'Debit or credit'],
              ['Net banking', ''],
              ['Wallets', ''],
            ],
          ],
          ['img', "Gateway's own screen", 90],
        ],
      },
      {
        id: 'G5',
        name: 'Payment processing',
        spec: 'bill-payments › Online payment (Unclear payment result)',
        bar: { t: 'Payment' },
        el: [
          ['spacer'],
          ['icon', '⟳', 'wait'],
          ['title', 'Payment processing'],
          [
            'muted',
            'We are confirming your payment with the bank. Do not pay again; this can take a few minutes.',
          ],
          ['btn', 'Pay again', 'disabled'],
          ['spacer'],
          ['link', 'Back to bills'],
        ],
      },
      {
        id: 'G6',
        name: 'Payment successful',
        spec: 'bill-payments › Receipts',
        bar: { t: 'Payment' },
        el: [
          ['spacer'],
          ['icon', '✓', 'ok'],
          ['title', '₹1,500 paid'],
          [
            'kv',
            [
              ['Bill', 'WH-B-55120'],
              ['Still due', '₹1,950'],
              ['Payment ID', 'PAY-9910'],
            ],
          ],
          ['btn', 'Download receipt'],
          ['link', 'Pharmacy orders get a GST tax invoice instead'],
          ['spacer'],
        ],
      },
      {
        id: 'G7',
        name: 'Advance deposit',
        spec: 'bill-payments › Inpatient advance deposits',
        bar: { t: 'Advance deposit', back: true },
        pb: 'Lakshmi Devi (mother)',
        el: [
          [
            'kv',
            [
              ['Patient', 'Lakshmi Devi'],
              ['Admission', 'Lakeside · since 6 Dec'],
              ['Requested', '₹20,000'],
              ['Paid so far', '₹30,000'],
            ],
          ],
          ['muted', 'Deposits are deducted from the final bill.'],
          ['btn', 'Pay ₹20,000'],
          ['btn', 'Pay a different amount', 'secondary'],
        ],
      },
      {
        id: 'G8',
        name: 'Refunds',
        spec: 'bill-payments › Refund status',
        bar: { t: 'Bills and payments', back: true },
        el: [
          ['seg', ['Due', 'Paid', 'Refunds'], 2],
          [
            'rows',
            [
              ['₹800 · Cancelled visit', 'Dr. Meera Rao · 14 Nov', '', ['Refunded 18 Nov', 'ok']],
              ['₹240 · Rejected item', 'Order PH-2201', '', ['Initiated', 'warn']],
              ['₹600 · Doctor no-show', 'Video · 3 Oct', '', ['Failed – contact us', 'bad']],
            ],
          ],
        ],
      },
    ],
  },

  // ───────────────────────────── H. Pharmacy
  {
    id: 'pharmacy',
    code: 'H',
    title: 'Pharmacy orders',
    intro:
      'Search, cart, prescriptions, pickup or delivery, restricted items, substitutes and tracking.',
    screens: [
      {
        id: 'H1',
        name: 'Pharmacy',
        spec: 'pharmacy-orders › Medicine catalog search, Order from prescription',
        tab: 3,
        bar: { t: 'Pharmacy', profile: 'Ravi (you)', r: 'Cart 2' },
        el: [
          ['search', 'Search medicines by brand or generic name'],
          [
            'card',
            {
              t: 'Refill from a prescription',
              s: ['Dr. Meera Rao · 2 Dec · 2 medicines'],
              act: 'Add to cart',
            },
          ],
          ['label', 'Results for "paracetamol"'],
          [
            'rows',
            [
              ['Paracetamol 650 mg', 'Strip of 15 · In stock', '₹32'],
              ['Paracetamol 500 mg', 'Strip of 10 · In stock', '₹18'],
              ['Paracetamol + Codeine', 'Strip of 10 · Rx', '₹96', ['Rx', 'warn']],
            ],
          ],
          ['link', 'My orders'],
        ],
      },
      {
        id: 'H2',
        name: 'Cart',
        spec: 'pharmacy-orders › Fulfilment option, Delivery charges and minimum order',
        tab: 3,
        bar: { t: 'Cart', back: true },
        el: [
          [
            'rows',
            [
              ['Atorvastatin 20 mg', '30 tablets · Rx', '₹285', ['Rx', 'warn']],
              ['Metformin 500 mg', '60 tablets · Rx', '₹120', ['Rx', 'warn']],
            ],
          ],
          ['label', 'How do you want it?'],
          ['seg', ['Home delivery', 'Pickup'], 0],
          ['select', 'Deliver to', 'Home · [address] (Central branch area)'],
          [
            'kv',
            [
              ['Items', '₹405'],
              ['Delivery', '₹40'],
              ['Total', '₹445'],
            ],
          ],
          ['muted', 'Free delivery over ₹500. Minimum order ₹200.'],
          ['btn', 'Continue'],
        ],
      },
      {
        id: 'H3',
        name: 'Attach prescription',
        spec: 'pharmacy-orders › Prescription-only medicines',
        tab: 3,
        bar: { t: 'Prescription needed', back: true },
        el: [
          ['text', '2 items need a valid prescription. A pharmacist checks it before dispatch.'],
          ['label', 'From the hospital'],
          ['rows', [['Dr. Meera Rao · 2 Dec', 'Atorvastatin, Metformin', '✓']]],
          ['label', 'Or upload'],
          [
            'btns',
            [
              ['Take photo', 'secondary'],
              ['Choose file', 'secondary'],
            ],
          ],
          ['spacer'],
          ['btn', 'Continue'],
        ],
      },
      {
        id: 'H4',
        name: 'Restricted medicine',
        spec: 'pharmacy-orders › Restricted medicines',
        tab: 3,
        bar: { t: 'Cart', back: true },
        el: [['img', 'Cart (behind dialog)', 300]],
        overlay: {
          kind: 'dialog',
          title: '1 item cannot be delivered',
          el: [
            [
              'text',
              'Insulin glargine needs cold storage and is pickup only. Bring the original prescription.',
            ],
            ['btn', 'Pick up the whole order'],
            ['btn', 'Split: deliver the rest', 'secondary'],
          ],
        },
      },
      {
        id: 'H5',
        name: 'Outside delivery area',
        spec: 'pharmacy-orders › Fulfilment option (Address outside delivery area)',
        tab: 3,
        bar: { t: 'Cart', back: true },
        el: [
          ['seg', ['Home delivery', 'Pickup'], 1],
          ['notice', 'warn', 'We do not deliver to [address] yet. Pick up at a branch instead.'],
          ['select', 'Pickup at', 'Central branch pharmacy · 8 AM–10 PM'],
          ['btn', 'Continue'],
        ],
      },
      {
        id: 'H6',
        name: 'Order tracking',
        spec: 'pharmacy-orders › Order tracking, Order cancellation',
        tab: 3,
        bar: { t: 'Order PH-2231', back: true },
        el: [
          [
            'steps',
            ['Placed', 'Prescription verified', 'Packed', 'Out for delivery', 'Delivered'],
            3,
          ],
          [
            'kv',
            [
              ['Delivering to', 'Home'],
              ['Total paid', '₹445'],
            ],
          ],
          ['btn', 'Cancel order', 'disabled'],
          ['muted', 'Orders can be cancelled until they are packed.'],
          ['link', 'Download GST invoice'],
        ],
      },
      {
        id: 'H7',
        name: 'Ready for pickup',
        spec: 'pharmacy-orders › Order tracking (Ready for pickup)',
        tab: 3,
        bar: { t: 'Order PH-2240', back: true },
        el: [
          ['icon', '✓', 'ok'],
          ['title', 'Ready for pickup'],
          ['muted', 'Central branch pharmacy · open until 10 PM'],
          ['label', 'Pickup code'],
          ['timer', '4 8 2 9'],
          ['btn', 'Directions', 'secondary'],
        ],
      },
      {
        id: 'H8',
        name: 'Approve a substitute',
        spec: 'pharmacy-orders › Out-of-stock substitution',
        tab: 3,
        bar: { t: 'Order PH-2231', back: true },
        el: [
          ['notice', 'warn', 'Atorvastatin 20 mg (Brand A) is out of stock.'],
          [
            'card',
            {
              t: 'Suggested: Atorvastatin 20 mg (Brand B)',
              s: ['Same composition and strength', '30 tablets · ₹262 (₹23 less)'],
            },
          ],
          ['btn', 'Approve substitute'],
          ['btn', 'Remove item and refund', 'secondary'],
          ['muted', 'If you do not respond in 24 hours, the item is removed and refunded.'],
        ],
      },
      {
        id: 'H9',
        name: 'Prescription rejected',
        spec: 'pharmacy-orders › Prescription-only medicines (Pharmacist rejects)',
        tab: 3,
        bar: { t: 'Order PH-2245', back: true },
        el: [
          [
            'card',
            {
              t: 'Order on hold',
              b: ['Action needed', 'bad'],
              s: ['Pharmacist: prescription is older than 6 months.'],
            },
          ],
          ['muted', '₹96 for the affected item is being refunded.'],
          ['btn', 'Upload a new prescription'],
          ['btn', 'Book a visit to renew it', 'secondary'],
        ],
      },
    ],
  },

  // ───────────────────────────── I. My medicines
  {
    id: 'medicines',
    code: 'I',
    title: 'My medicines',
    intro:
      'Medication list, dose reminders that work offline, adherence, refills and allergy warnings.',
    screens: [
      {
        id: 'I1',
        name: 'My medicines',
        spec: 'medication-management › Medication list, Refill alert',
        bar: { t: 'My medicines', back: true, profile: 'Ravi (you)', r: '+ Add' },
        el: [
          ['label', 'Today'],
          [
            'rows',
            [
              ['Metformin 500 mg', '8:00 AM', '', ['Taken', 'ok']],
              ['Atorvastatin 20 mg', '9:00 PM', '', ['Due', 'info']],
              ['Metformin 500 mg', '8:00 PM', '', ['Due', 'info']],
            ],
          ],
          [
            'card',
            {
              t: 'Atorvastatin running low',
              b: ['3 days left', 'warn'],
              s: ['Reorder before you run out'],
              act: 'Order now',
            },
          ],
          ['label', 'All medicines'],
          [
            'plainrows',
            [
              ['Atorvastatin 20 mg', 'Night · until 1 Jan'],
              ['Metformin 500 mg', 'Twice a day · ongoing'],
            ],
          ],
        ],
      },
      {
        id: 'I2',
        name: 'Add a medicine',
        spec: 'medication-management › Medication list (Manual entry)',
        bar: { t: 'Add medicine', back: true },
        el: [
          ['input', 'Medicine name', 'e.g. Amlodipine'],
          ['input', 'Dose', '5 mg · 1 tablet'],
          ['seg', ['Once', 'Twice', '3 times', 'Custom'], 0],
          ['chips', ['8:00 AM', '+ time'], 0],
          ['input', 'Start and end', '10 Dec → no end date'],
          ['input', 'Tablets on hand (for refill alerts)', '30'],
          ['toggle', 'Remind me on this phone', true],
          ['btn', 'Save'],
        ],
      },
      {
        id: 'I3',
        name: 'Allergy warning',
        spec: 'medication-management › Drug allergy warning',
        bar: { t: 'Add medicine', back: true },
        el: [['img', 'Form (behind dialog)', 300]],
        overlay: {
          kind: 'dialog',
          title: 'Possible allergy',
          el: [
            [
              'notice',
              'danger',
              'Amoxicillin contains penicillin. Ravi has a recorded penicillin allergy.',
            ],
            ['text', 'Check with your doctor before taking it.'],
            [
              'btns',
              [
                ['Do not add', ''],
                ['Add anyway', 'ghost'],
              ],
            ],
          ],
        },
      },
      {
        id: 'I4',
        name: 'Medicine details',
        spec: 'medication-management › Dose log, Refill alert',
        bar: { t: 'Atorvastatin 20 mg', back: true, r: 'Edit' },
        el: [
          [
            'kv',
            [
              ['Dose', '1 tablet at 9:00 PM'],
              ['Course', 'until 1 Jan'],
              ['Left', '3 tablets'],
            ],
          ],
          ['label', 'Last 30 days · 87% taken'],
          [
            'bars',
            [
              80, 80, 80, 0, 80, 80, 80, 80, 80, 0, 80, 80, 80, 80, 80, 80, 80, 0, 80, 80, 80, 80,
              80, 80, 80, 0, 80, 80, 80, 80,
            ],
          ],
          ['muted', 'Grey = missed or skipped'],
          ['btn', 'Order a refill'],
          ['btn', 'Stop this medicine', 'ghost'],
        ],
      },
      {
        id: 'I5',
        name: 'Dose reminder',
        spec: 'medication-management › Dose reminders',
        note: 'Local notification: works with no network. Shows profile, medicine and dose only.',
        lock: true,
        el: [
          ['clock', '9:00'],
          ['muted', 'Tuesday, 10 December'],
          ['spacer'],
          [
            'notif',
            'WELLNESS CONNECT · now',
            'Ravi: Atorvastatin 20 mg · 1 tablet',
            ['Taken', 'Skip'],
          ],
          ['spacer'],
        ],
      },
    ],
  },

  // ───────────────────────────── J. Insurance
  {
    id: 'insurance',
    code: 'J',
    title: 'Insurance',
    intro: 'Policies, verification, coverage, cashless and reimbursement claims, documents.',
    screens: [
      {
        id: 'J1',
        name: 'My insurance',
        spec: 'insurance-details › Add insurance policy, Policy verification status',
        bar: { t: 'Insurance', back: true, profile: 'Ravi (you)', r: '+ Add' },
        el: [
          [
            'card',
            {
              t: '[Insurer A] Family Floater',
              b: ['Verified', 'ok'],
              s: ['Policy ••••4471 · till Mar 2026'],
              act: 'Coverage',
            },
          ],
          [
            'card',
            {
              t: '[Insurer B] Corporate',
              b: ['Expired', 'bad'],
              s: ['Policy ••••0932 · ended Oct 2025'],
              act: 'Update',
            },
          ],
          ['label', 'Claims'],
          [
            'card',
            {
              t: 'Claim CL-8812',
              b: ['Query raised', 'warn'],
              s: ['Cashless · Lakeside admission'],
              act: 'Respond',
            },
          ],
        ],
      },
      {
        id: 'J2',
        name: 'Add a policy',
        spec: 'insurance-details › Add insurance policy',
        bar: { t: 'Add policy', back: true },
        el: [
          ['select', 'Insurer or TPA', 'Choose'],
          ['input', 'Policy number', ''],
          ['input', 'Policyholder name', ''],
          ['input', 'Valid from – to', 'DD/MM/YYYY – DD/MM/YYYY'],
          [
            'btns',
            [
              ['Card front', 'secondary'],
              ['Card back', 'secondary'],
            ],
          ],
          ['btn', 'Save and send for verification'],
        ],
      },
      {
        id: 'J3',
        name: 'Insurer not empanelled',
        spec: 'insurance-details › Add insurance policy (Insurer not empanelled)',
        bar: { t: 'Add policy', back: true },
        el: [
          ['icon', 'i', 'wait'],
          ['title', 'Policy saved'],
          [
            'notice',
            'warn',
            '[Insurer C] is not empanelled with Wellness Hospital Group. Cashless treatment is not available; you can claim reimbursement.',
          ],
          ['btn', 'Done'],
        ],
      },
      {
        id: 'J4',
        name: 'Coverage',
        spec: 'insurance-details › Coverage summary',
        bar: { t: 'Coverage', back: true },
        el: [
          ['muted', '[Insurer A] Family Floater · Verified'],
          [
            'kv',
            [
              ['Sum insured', '₹5,00,000'],
              ['Balance', '₹3,85,000'],
              ['Co-pay', '10%'],
              ['Room rent limit', '₹5,000/day'],
            ],
          ],
          ['muted', 'Last updated by the insurance desk on 2 Dec.'],
        ],
      },
      {
        id: 'J5',
        name: 'Claim details',
        spec: 'insurance-details › Claims and pre-authorization tracking, Claim document upload',
        bar: { t: 'Claim CL-8812', back: true },
        el: [
          ['chips', ['Cashless'], 0],
          ['steps', ['Submitted', 'Query raised', 'Approved', 'Settled'], 1],
          [
            'notice',
            'warn',
            'Insurer query: please upload the previous consultation papers for this condition.',
          ],
          ['btn', 'Upload document'],
          ['muted', 'The insurance desk is notified when you upload.'],
        ],
      },
      {
        id: 'J6',
        name: 'Reimbursement documents',
        spec: 'insurance-details › Reimbursement claim documents',
        bar: { t: 'Claim documents', back: true },
        el: [
          ['text', 'Everything your insurer needs for a reimbursement claim, in one PDF:'],
          ['check', 'Final bill', true],
          ['check', 'Payment receipts', true],
          ['check', 'Discharge summary', true],
          ['check', 'Reports and prescriptions', true],
          ['spacer'],
          ['btn', 'Download claim documents'],
        ],
      },
    ],
  },

  // ───────────────────────────── K. Profile, family and privacy
  {
    id: 'profile',
    code: 'K',
    title: 'Profile, family and privacy',
    intro:
      'Personal details, family members, access control, consents, data export and account deletion.',
    screens: [
      {
        id: 'K1',
        name: 'Profile',
        spec: 'patient-accounts › Profile management',
        tab: 4,
        bar: { t: 'Profile' },
        el: [
          ['rows', [['Ravi Kumar', 'WH-100234 · +91 98xxx x4321', 'Edit']]],
          [
            'plainrows',
            [
              ['Family members', '3 members'],
              ['My medicines', ''],
              ['Bills and payments', '₹4,250 due'],
              ['Insurance', '1 verified'],
              ['Notifications', ''],
              ['Privacy and consents', ''],
              ['App lock', 'Fingerprint'],
              ['Language', 'English'],
              ['Help and support', ''],
            ],
          ],
          ['link', 'Sign out'],
        ],
      },
      {
        id: 'K2',
        name: 'Edit my details',
        spec: 'patient-accounts › Profile management',
        bar: { t: 'My details', back: true, r: 'Save' },
        el: [
          ['input', 'Mobile number', '+91 98xxx x4321 · Change (needs OTP)'],
          ['input', 'Email', ''],
          ['input', 'Address', ''],
          ['select', 'Blood group', 'B+'],
          ['input', 'Allergies', 'Penicillin  ×   + Add'],
          ['input', 'Emergency contact', 'Priya Kumar · Wife · +91 ...'],
        ],
      },
      {
        id: 'K3',
        name: 'Family members',
        spec: 'family-profiles › Add family member, Shared family members, Dependent turns 18',
        tab: 4,
        bar: { t: 'Family', back: true, r: '+ Add' },
        el: [
          [
            'rows',
            [
              ['Anya Kumar', 'Daughter · 9 years', '', ['Shared with Priya', 'info']],
              ['Lakshmi Devi', 'Mother · 68 years', ''],
              ['Rohan Kumar', 'Son · turns 18 on 3 Jan', '', ['Needs consent', 'warn']],
            ],
          ],
          ['muted', '3 of 6 family members'],
          [
            'notice',
            'info',
            'When Rohan turns 18, he has 90 days to agree to keep sharing his records with you.',
          ],
        ],
      },
      {
        id: 'K4',
        name: 'Add family member',
        spec: 'family-profiles › Add family member, Link adult family member with consent',
        bar: { t: 'Add family member', back: true },
        el: [
          ['input', 'Full name', ''],
          ['input', 'Date of birth', 'DD / MM / YYYY'],
          ['seg', ['Female', 'Male', 'Other'], null],
          ['select', 'Relationship', 'Mother'],
          ['input', 'Their mobile number (adults)', '+91'],
          ['muted', 'Adults with their own number must approve with an OTP sent to them.'],
          ['btn', 'Add'],
        ],
      },
      {
        id: 'K5',
        name: 'Waiting for their approval',
        spec: 'family-profiles › Link adult family member with consent',
        bar: { t: 'Add family member', back: true },
        el: [
          ['icon', '⏳', 'wait'],
          ['title', 'Waiting for Lakshmi to approve'],
          ['muted', 'We sent a code to +91 97xxx x1180. Ask them to read it out to you.'],
          ['otp', 6],
          ['timer', '08:41'],
          ['muted', 'The request expires in 10 minutes.'],
          ['btn', 'Link record'],
        ],
      },
      {
        id: 'K6',
        name: 'Who can see my data',
        spec: 'family-profiles › Member revokes access',
        bar: { t: 'Who can see my data', back: true },
        el: [
          ['text', 'These accounts can see your records, appointments and bills:'],
          [
            'rows',
            [
              ['Ravi Kumar', 'Son · since Mar 2025', 'Revoke'],
              ['Priya Kumar', 'Daughter-in-law · since Jun 2025', 'Revoke'],
            ],
          ],
          ['muted', 'Revoking takes effect immediately. They are notified.'],
        ],
      },
      {
        id: 'K7',
        name: 'Turning 18: keep sharing?',
        spec: 'family-profiles › Dependent turns 18',
        note: "The member's own view, after OTP on their own phone.",
        bar: { t: 'Your records' },
        el: [
          ['title', 'You are now 18'],
          ['text', 'Ravi Kumar has managed your hospital records. Do you want him to keep access?'],
          ['btn', 'Yes, keep sharing'],
          ['btn', 'No, stop sharing', 'secondary'],
          [
            'muted',
            'If you do nothing, sharing stops on 3 Apr and we will invite you to create your own account.',
          ],
        ],
      },
      {
        id: 'K8',
        name: 'Privacy and consents',
        spec: 'patient-accounts › Consent withdrawal, Personal data export',
        tab: 4,
        bar: { t: 'Privacy and consents', back: true },
        el: [
          ['label', 'Required'],
          [
            'plainrows',
            [
              ['Terms of use v3.1', 'Accepted 12 Mar 2025', 'Withdraw'],
              ['Privacy policy v2.4', 'Accepted 12 Mar 2025', 'Withdraw'],
            ],
          ],
          ['label', 'Optional'],
          ['toggle', 'Health tips and offers', false],
          ['hr'],
          [
            'plainrows',
            [
              ['Download my data', 'Ready within 72 hours'],
              ['Delete my account', ''],
            ],
          ],
        ],
      },
      {
        id: 'K9',
        name: 'Download my data',
        spec: 'patient-accounts › Personal data export',
        bar: { t: 'Download my data', back: true },
        el: [
          [
            'card',
            {
              t: 'Your export is ready',
              b: ['Expires in 6 days', 'warn'],
              s: [
                'Profile, consents, appointments, payments, medicines and dose logs, for you and your dependants',
              ],
            },
          ],
          ['btn', 'Verify with OTP and download'],
          ['muted', 'Hospital reports stay available in Records.'],
        ],
      },
      {
        id: 'K10',
        name: 'Delete account',
        spec: 'patient-accounts › Account deletion',
        bar: { t: 'Delete account', back: true },
        el: [
          ['notice', 'danger', 'This will sign you out and close your app account.'],
          ['label', 'What will happen'],
          [
            'plainrows',
            [
              ['1 upcoming appointment', 'Cancelled, ₹800 refunded', ''],
              ['1 open pharmacy order', 'Cancelled and refunded', ''],
              ['3 family members', 'Unlinked from your account', ''],
            ],
          ],
          [
            'muted',
            'Hospital medical records are kept as the law requires. App data is erased after 30 days.',
          ],
          ['btn', 'Delete my account', 'danger'],
        ],
      },
    ],
  },
];
