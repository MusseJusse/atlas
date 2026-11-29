const shortDateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const longDateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

function formatDateObj(date: Date, month: 'short' | 'long') {
  // en-GB abbreviates September as "Sept"; match the three-letter form of every other month.
  return (month === 'short' ? shortDateFormat : longDateFormat).format(date).replace(/\bSept\b/, 'Sep');
}

export function formatUtcDate(value: string, month: 'short' | 'long' = 'long') {
  return formatDateObj(new Date(value), month);
}

export function formatUtcDateTime(value: string, month: 'short' | 'long' = 'long') {
  const date = new Date(value);
  return `${formatDateObj(date, month)}, ${date.toISOString().slice(11, 16)} UTC`;
}
