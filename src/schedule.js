/**
 * Calcul du direct : la position dans la grille est déduite de l'heure,
 * aucun encodeur n'est nécessaire. Le lecteur ouvre le MP4 au bon décalage.
 */

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 0];
const MIN_DURATION = 1;
const DAY_MS = 86_400_000;

export function durationOf(program) {
  return Math.max(MIN_DURATION, Number(program.duration) || 3600);
}

export function normalizeDays(days) {
  if (!Array.isArray(days) || days.length === 0) return [...ALL_DAYS];
  const clean = [...new Set(days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))];
  return clean.length ? clean.sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)) : [...ALL_DAYS];
}

export function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function parseStart(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || ''));
  if (!match) return null;
  return { hours: Number(match[1]), minutes: Number(match[2]) };
}

function slot(program, start, end) {
  return { program, start, end, duration: Math.max(1, (end - start) / 1000) };
}

function gridOccurrences(programs, from, to) {
  const occurrences = [];
  const firstDay = startOfDay(from);
  firstDay.setDate(firstDay.getDate() - 1);
  const lastDay = startOfDay(to);
  lastDay.setDate(lastDay.getDate() + 1);

  for (let day = new Date(firstDay); day <= lastDay; day.setDate(day.getDate() + 1)) {
    for (const program of programs) {
      const parsed = parseStart(program.start);
      if (!parsed) continue;
      if (!normalizeDays(program.days).includes(day.getDay())) continue;
      const start = new Date(day);
      start.setHours(parsed.hours, parsed.minutes, 0, 0);
      const end = new Date(start.getTime() + durationOf(program) * 1000);
      occurrences.push(slot(program, start, end));
    }
  }

  return occurrences.sort((a, b) => a.start - b.start || String(a.program.id).localeCompare(String(b.program.id)));
}

function playingFromSlot(entry, at) {
  const offset = Math.min(entry.duration, Math.max(0, (at - entry.start) / 1000));
  const program = entry.program;
  return {
    programId: program.id,
    title: program.title,
    kind: program.kind || 'video',
    start: entry.start.toISOString(),
    end: entry.end.toISOString(),
    duration: entry.duration,
    offset,
    progress: entry.duration > 0 ? Math.min(1, offset / entry.duration) : 0,
    mediaId: program.mediaId || null,
    mediaName: null,
    poster: program.poster ? `/art/${program.poster}` : null,
    isFiller: false
  };
}

function fillerSlot(at, until, title = 'Mire technique') {
  const end = until && until > at ? until : new Date(at.getTime() + 3600_000);
  const duration = Math.max(1, (end - at) / 1000);
  return {
    programId: null,
    title,
    kind: 'mire',
    start: at.toISOString(),
    end: end.toISOString(),
    duration,
    offset: 0,
    progress: 0,
    mediaId: null,
    mediaName: null,
    poster: null,
    isFiller: true
  };
}

function weatherSlot(at) {
  return {
    programId: null,
    title: 'MétéoStar 4000 · en continu',
    kind: 'weather',
    start: at.toISOString(),
    end: null,
    duration: 0,
    offset: 0,
    progress: 0,
    mediaId: null,
    mediaName: null,
    poster: null,
    isFiller: false,
    live: true
  };
}

function sequenceCursor(programs, anchor, at) {
  const total = programs.reduce((sum, p) => sum + durationOf(p), 0);
  if (total <= 0) return null;
  const anchorMs = anchor && !Number.isNaN(anchor.getTime()) ? anchor.getTime() : at.getTime();
  let elapsedMs = (at.getTime() - anchorMs) % (total * 1000);
  if (elapsedMs < 0) elapsedMs += total * 1000;

  let cursor = 0;
  for (let index = 0; index < programs.length; index += 1) {
    const seconds = durationOf(programs[index]);
    if (elapsedMs < (cursor + seconds) * 1000 || index === programs.length - 1) {
      const offset = Math.min(seconds, Math.max(0, elapsedMs / 1000 - cursor));
      const start = new Date(at.getTime() - offset * 1000);
      return { index, offset, start, seconds, total, programs };
    }
    cursor += seconds;
  }
  return null;
}

function sequenceNow(channel, programs, at) {
  const anchor = channel.anchor ? new Date(channel.anchor) : at;
  const cursor = sequenceCursor(programs, anchor, at);
  if (!cursor) return { playing: fillerSlot(at), next: null };

  const program = programs[cursor.index];
  const start = cursor.start;
  const end = new Date(start.getTime() + cursor.seconds * 1000);
  const playing = {
    programId: program.id,
    title: program.title,
    kind: program.kind || 'video',
    start: start.toISOString(),
    end: end.toISOString(),
    duration: cursor.seconds,
    offset: cursor.offset,
    progress: Math.min(1, cursor.offset / cursor.seconds),
    mediaId: program.mediaId || null,
    poster: program.poster ? `/art/${program.poster}` : null,
    isFiller: false
  };

  const nextProgram = programs[(cursor.index + 1) % programs.length];
  const nextStart = end;
  const next = {
    programId: nextProgram.id,
    title: nextProgram.title,
    kind: nextProgram.kind || 'video',
    start: nextStart.toISOString(),
    end: new Date(nextStart.getTime() + durationOf(nextProgram) * 1000).toISOString(),
    duration: durationOf(nextProgram),
    isFiller: false
  };

  return { playing, next };
}

function gridNow(programs, at) {
  const occurrences = gridOccurrences(programs, at, new Date(at.getTime() + DAY_MS));
  const currentIndex = occurrences.findIndex((entry) => entry.start <= at && at < entry.end);
  const next = occurrences.find((entry) => entry.start > at);

  if (currentIndex >= 0) {
    const current = occurrences[currentIndex];
    const upcoming = occurrences[currentIndex + 1] || null;
    return {
      playing: playingFromSlot(current, at),
      next: upcoming ? {
        programId: upcoming.program.id,
        title: upcoming.program.title,
        kind: upcoming.program.kind || 'video',
        start: upcoming.start.toISOString(),
        end: upcoming.end.toISOString(),
        duration: upcoming.duration,
        isFiller: false
      } : null
    };
  }

  return {
    playing: fillerSlot(at, next ? next.start : null),
    next: next ? {
      programId: next.program.id,
      title: next.program.title,
      kind: next.program.kind || 'video',
      start: next.start.toISOString(),
      end: next.end.toISOString(),
      duration: next.duration,
      isFiller: false
    } : null
  };
}

export function channelNow(channel, at = new Date()) {
  if (channel.type === 'weather') {
    return { playing: weatherSlot(at), next: null };
  }
  const programs = (channel.programs || []).filter((p) => p && p.title);
  if (programs.length === 0) {
    return { playing: fillerSlot(at), next: null };
  }
  if (channel.mode === 'sequence') {
    return sequenceNow(channel, programs, at);
  }
  return gridNow(programs, at);
}

/** Grille des programmes sur `hours` heures, à partir de `from`. */
export function channelEpg(channel, from = new Date(), hours = 12, limit = 40) {
  if (channel.type === 'weather') {
    return [{
      title: 'MétéoStar 4000 · en continu',
      kind: 'weather',
      start: from.toISOString(),
      end: null,
      duration: 0,
      live: true
    }];
  }

  const programs = (channel.programs || []).filter((p) => p && p.title);
  if (programs.length === 0) return [];

  const until = new Date(from.getTime() + hours * 3600_000);
  const out = [];

  if (channel.mode === 'sequence') {
    const anchor = channel.anchor ? new Date(channel.anchor) : from;
    const cursor = sequenceCursor(programs, anchor, from);
    if (!cursor) return [];
    let index = cursor.index;
    let start = cursor.start;
    for (let guard = 0; guard < limit * 4 && start < until; guard += 1) {
      const program = programs[index];
      const duration = durationOf(program);
      const end = new Date(start.getTime() + duration * 1000);
      if (end > from) {
        out.push({
          programId: program.id,
          title: program.title,
          kind: program.kind || 'video',
          start: start.toISOString(),
          end: end.toISOString(),
          duration,
          poster: program.poster ? `/art/${program.poster}` : null
        });
      }
      if (out.length >= limit) break;
      start = end;
      index = (index + 1) % programs.length;
    }
    return out;
  }

  const occurrences = gridOccurrences(programs, from, until).filter((entry) => entry.end > from);
  for (const entry of occurrences) {
    if (entry.start >= until || out.length >= limit) break;
    out.push({
      programId: entry.program.id,
      title: entry.program.title,
      kind: entry.program.kind || 'video',
      start: entry.start.toISOString(),
      end: entry.end.toISOString(),
      duration: entry.duration,
      poster: entry.program.poster ? `/art/${entry.program.poster}` : null
    });
  }
  return out;
}
