function markdownFences(lines) {
  const fences = [];
  let open = null;
  for (const [index, line] of lines.entries()) {
    const match = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(line);
    if (!match) continue;
    const [, indent, marker, info] = match;
    if (open) {
      if (marker[0] === open.marker[0] && marker.length >= open.marker.length && !info.trim()) {
        fences.push({ ...open, end: index });
        open = null;
      }
    } else if (marker[0] !== "`" || !info.includes("`")) {
      open = { start: index, marker, info: info.trim(), indent };
    }
  }
  if (open) fences.push({ ...open, end: lines.length });
  return fences;
}

function outsideFences(lines, fences = markdownFences(lines)) {
  const outside = Array(lines.length).fill(true);
  for (const { start, end } of fences) outside.fill(false, start, end + 1);
  return outside;
}

const taskMarker = /^([ \t]*(?:>[ \t]*)*(?:[-+*]|\d{1,9}[.)])[ \t]+)\[([ xX])\](?=[ \t]|$)/;
