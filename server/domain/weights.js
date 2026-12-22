// Every number the ranking uses. Starting values, to be tuned with the firm.

export const LEVELS = ['emergency', 'urgent', 'normal', 'low'];

export const FACTOR_POINTS = {
  lossOfService: 25, // enough to make any request Urgent, whatever its category
  vulnerability: 15,
  repeat: 15,
};

export const REPEAT_WINDOW_DAYS = 30;

// Level from the base score (everything except waiting time).
export const THRESHOLDS = { urgent: 45, normal: 20 };

export const WAITING = { pointsPerHour: 2, max: 24 };

// Time limits by operating mode: the firm is busier in some seasons than others. A request
// keeps the mode it arrived in. Emergency and Urgent are the same in every mode.
// targets: time to start work. `hours` runs continuously; `workingDays` counts Mon–Fri in the property's timezone.
// finishHours: counted from the moment the request arrived, on a continuous clock.
// holdHours: how long a request may stay on hold before someone is alerted.
// decisionHours: how long someone may wait for a decision before someone is alerted.
const mode = ({ label, normalDays, lowDays, normalFinishDays, lowFinishDays, holdHours, waitHours }) => ({
  label,
  targets: { emergency: { hours: 1 }, urgent: { hours: 4 }, normal: { workingDays: normalDays }, low: { workingDays: lowDays } },
  finishHours: { emergency: 24, urgent: 3 * 24, normal: normalFinishDays * 24, low: lowFinishDays * 24 },
  holdHours,
  decisionHours: { emergency: 1, urgent: 4, normal: waitHours, low: waitHours },
});

// Staff scale with the work, so a season does not change what a tenant is promised: Normal is the same in every mode.
// Peak only lets Low (cosmetic) jobs wait until the rush is over, and gives vendors and the one team lead longer
// before an alert. That is a choice for each firm. A slow month needs no mode of its own: Standard already fits it.
// Placeholders, to be tuned with the firm.
export const MODES = {
  standard: mode({ label: 'Standard', normalDays: 2, lowDays: 5, normalFinishDays: 7, lowFinishDays: 14, holdHours: 24, waitHours: 24 }),
  peak: mode({ label: 'Peak', normalDays: 2, lowDays: 10, normalFinishDays: 7, lowFinishDays: 21, holdHours: 48, waitHours: 48 }),
};

// Below this, AI counts as not sure and a person is asked to check. In two runs over 144 test
// messages AI was right 233 times out of 263 at 70% or more, and 18 out of 25 below it.
export const CONFIDENCE_LIMIT = 70;

// How long an unsure priority may wait for a person to look at it. Emergencies already have to start within the hour.
export const CHECK_HOURS = 1;

// Field work. Zones the field team drives between, and minutes from one to another: the same zone, or another
// zone in the same city. Nobody drives between cities for a visit. Placeholders, to be tuned with the firm.
export const ZONES = {
  'lis-centre': { label: 'Lisbon centre', city: 'Lisboa' },
  'lis-east': { label: 'Lisbon east', city: 'Lisboa' },
  'lis-west': { label: 'Lisbon west', city: 'Lisboa' },
  'lis-north': { label: 'Lisbon north', city: 'Lisboa' },
};
export const TRAVEL_MINUTES = { sameZone: 15, otherZone: 45 };

// A small Low job waiting for more work in its area goes at least this many days before it is due.
export const HOLD_SPARE_DAYS = 2;
// Changing the plan by hand: people were told when someone comes. A fixed visit's window was agreed with the tenant
// or guest, so it can change until a day before it opens; flexible work until the evening before its day.
// Never once someone is on site. Placeholders to tune with the firm.
export const CHANGE_FIXED_HOURS = 24;
// How long a visit should take: the middle of the last ESTIMATE_OVER finished visits of its kind (on site to done),
// once there are ESTIMATE_FROM of them. Until then a set length. Placeholders to tune.
export const ESTIMATE_FROM = 3;
export const ESTIMATE_OVER = 10;
export const CHANGE_FLEXIBLE_BY = '18:00';

// An Emergency someone is sent to: they must be there within this many hours of it arriving.
export const ON_SITE_HOURS = 2;
