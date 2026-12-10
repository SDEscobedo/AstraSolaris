// Date parsing shared by the terminal (`date ...`), the date controls and the ?date= link.

/** Parse an ISO-like UTC date ("2035-01-01", "2035-01-01T12:00", "...Z"); NaN if invalid. */
export function parseUtc(text){
    const t = String(text).trim();
    if (!/^[+-]?\d{4,6}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?Z?$/.test(t)) return NaN;
    let iso = t.replace(' ', 'T');
    if (iso.length <= 10 || /^[+-]\d{6}-\d{2}-\d{2}$/.test(iso)) iso += 'T00:00:00';
    if (!iso.endsWith('Z')) iso += 'Z';
    return Date.parse(iso);
}
