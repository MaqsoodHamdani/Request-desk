// Every number the ranking uses. Starting values, to be tuned with the firm.

export const LEVELS = ['emergency', 'urgent', 'normal', 'low'];

export const FACTOR_POINTS = {
  lossOfService: 20,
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

// How long a request may stay on hold before someone is alerted.
export const HOLD_HOURS = 24;
