// The way of the simulation date from one instant to another during a camera flight (`goto Artemis II Launch`).
//
// The camera flies in Earth's own turning frame, so a date that changed at once would turn and move everything it
// sees, and one that ran through the months would spin the Earth hundreds of times. The date goes in whole days
// instead: at the same hour the same side of the Earth is lit, and only the season moves the light. The difference
// in the hour, of half a day at most, is added little by little. Whole years between the two dates are left out,
// since the Sun and the Earth are then at nearly the same places.
const DAY = 86400000, YEAR_DAYS = 365.2425;
const smooth = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

/** The instant (ms) at a part of the way, 0 to 1. */
export function dateSweep(fromMs, toMs) {
    const total = Math.round((toMs - fromMs) / DAY), hours = toMs - fromMs - total * DAY;
    const days = total - Math.round(Math.round(total / YEAR_DAYS) * YEAR_DAYS);
    return function (part) {
        if (part <= 0) return fromMs;
        if (part >= 1) return toMs;
        const done = smooth(part);
        return toMs - (days - Math.round(days * done)) * DAY - hours * (1 - done);
    };
}
