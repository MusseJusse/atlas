const formats = {
  short: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }),
  long: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }),
};

export function formatUtcDate(value: string, month: keyof typeof formats = 'short') {
  // en-GB abbreviates September as "Sept"; match the three-letter form of every other month.
  return formats[month].format(new Date(value)).replace(/\bSept\b/, 'Sep');
}

/** Drop the year from a formatted date when it's the year of `now`, so only older dates carry one. */
export function withoutYear(date: string, now: string) {
  return date.replace(` ${now.slice(0, 4)}`, '');
}
