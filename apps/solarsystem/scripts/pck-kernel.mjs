// Reader for NAIF text kernels (issue #116): the assignments between \begindata and \begintext,
// as described in NAIF's Kernel Required Reading, and the "Body Numbers and Names" table of
// pck00011.tpc.

/** Every `NAME = value` or `NAME = ( values )` in the data sections, as arrays of numbers. */
export function parseKernel(text) {
  const vars = {};
  const parts = text.split(/\\begindata|\\begintext/);
  // The text before the first \begindata is a comment; sections then alternate data, comment.
  let inData = false;
  const markers = text.match(/\\begindata|\\begintext/g) || [];
  for (let i = 0; i < parts.length; i++) {
    if (i > 0) inData = markers[i - 1] === '\\begindata';
    if (!inData) continue;
    const re = /([A-Z0-9_]+)\s*=\s*(\(([^)]*)\)|([^\s(]+))/g;
    let m;
    while ((m = re.exec(parts[i]))) {
      const raw = m[3] !== undefined ? m[3] : m[4];
      vars[m[1]] = raw.trim().split(/[\s,]+/).filter(Boolean).map((s) => Number(s.replace(/[dD]/, 'E')));
    }
  }
  return vars;
}

/** The kernel's "Body Numbers and Names" table: [{id, label, name}], name without "Comet "/"Asteroid ". */
export function kernelBodyNames(text) {
  const start = text.indexOf('Body Numbers and Names');
  const end = text.indexOf('Orientation Constants for the Sun and Planets', start);
  const section = text.slice(start, end);
  const out = [];
  const re = /(\d{1,7}) +((?:\S+ )*?\S+)(?= {2,}\d| *$)/gm;
  let m;
  while ((m = re.exec(section))) {
    const label = m[2];
    out.push({ id: Number(m[1]), label, name: label.replace(/^(Comet|Asteroid) /, '') });
  }
  return out;
}
