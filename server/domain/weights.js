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

// Time to start work. `hours` runs continuously; `workingDays` counts Mon–Fri
// in the property's timezone.
export const TARGETS = {
  emergency: { hours: 1 },
  urgent: { hours: 4 },
  normal: { workingDays: 2 },
  low: { workingDays: 5 },
};

// Finish limits, counted from the moment the request arrived. Continuous clock.
export const FINISH_HOURS = { emergency: 24, urgent: 3 * 24, normal: 7 * 24, low: 14 * 24 };

// Below this, AI counts as not sure and a person is asked to check. In two runs over 144 test
// messages AI was right 233 times out of 263 at 70% or more, and 18 out of 25 below it.
export const CONFIDENCE_LIMIT = 70;

// How long an unsure priority may wait for a person to look at it. Emergencies already have to start within the hour.
export const CHECK_HOURS = 1;

// How long a request may stay on hold before someone is alerted.
export const HOLD_HOURS = 24;

// How long someone may wait for a decision before someone is alerted.
export const DECISION_HOURS = { emergency: 1, urgent: 4, normal: 24, low: 24 };
