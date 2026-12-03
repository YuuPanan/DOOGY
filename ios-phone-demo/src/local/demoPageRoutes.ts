import { DEMO_PET_ID, type LocalStorage } from './storage';
import { demoLibrary } from './demoLibrary';
import { learningProgress, saveProgress, saveWrittenRecord, writtenRecords } from './demoJournal';
import { ApiError } from '../lib/client';

const source = 'Local demo · cached example';
const dayMs = 86_400_000;
const shiftDay = (date: string, offset: number) => new Date(Date.parse(date + 'T00:00:00Z') + offset * dayMs).toISOString().slice(0, 10);
const formatDate = (timezone: string) => new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
function calendarDate(at: number, formatter: Intl.DateTimeFormat) {
  const parts = formatter.formatToParts(new Date(at));
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)!.value).join('-');
}
export const demoDateAt = (at: number, timezone: string) => calendarDate(at, formatDate(timezone));
// A local day can span 23 or 25 hours. Cache adjacent boundaries for the 90-day trend screen.
const boundaries = new Map<string, string>();
export function demoMidnight(date: string, timezone: string) {
  const key = timezone + '/' + date, cached = boundaries.get(key);
  if (cached) return cached;
  const formatter = formatDate(timezone), center = Date.parse(date + 'T00:00:00Z');
  if (!Number.isFinite(center) || shiftDay(date, 0) !== date) throw new Error('Invalid demo calendar date.');
  let low = center - 36 * 3600000, high = center + 36 * 3600000;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (calendarDate(middle, formatter) < date) low = middle + 1;
    else high = middle;
  }
  if (calendarDate(low, formatter) !== date) throw new Error('Date does not exist in this timezone.');
  const start = new Date(low).toISOString();
  if (boundaries.size >= 256) boundaries.clear();
  boundaries.set(key, start);
  return start;
}

export function demoDayActivity(petId: string, date: string, timezone: string) {
  const sample = petId === DEMO_PET_ID, index = new Date(date + 'T00:00:00Z').getUTCDay();
  return {
    pet_id: petId, local_date: date, timezone, period_start: demoMidnight(date, timezone),
    period_end: demoMidnight(shiftDay(date, 1), timezone), data_status: sample ? 'partial' : 'missing',
    active_minutes: sample ? [34, 28, 41, 32, 36, 42, 39][index] : null,
    sleep_minutes: sample ? [535, 510, 525, 542, 515, 520, 540][index] : null,
    steps: sample ? 3200 + index * 110 : null, distance_m: sample ? 1850 + index * 65 : null,
    sample_count: sample ? 3 : 0, coverage_seconds: sample ? 36000 : 0, estimated: false,
    sources: sample ? [source] : [],
  };
}

export function demoCollar(petId: string, at: number) {
  if (petId !== DEMO_PET_ID) return null;
  return {
    id: 'demo-collar', serial_no: 'LOCAL-DEMO-01', model: 'Demo · cached collar', vendor: 'Pawch demo',
    connection_status: 'offline', battery_pct: 76, low_battery: false, last_seen_at: new Date(at).toISOString(),
    reporting: { status: 'unconfigured', execution_source: source, desired: { mode: 'home_active', interval_seconds: 120 },
      desired_version: 1, applied_version: null, lost_mode: { enabled: false } },
  };
}

export function demoSafetyOverview(petId: string, at: number) {
  const device = demoCollar(petId, at), stamp = (offset: number) => new Date(at - offset * 60000).toISOString();
  const location = device ? {
    id: 'demo-location-gate', pet_id: petId, device_id: device.id, lat: 0.0004, lon: 0.0007, accuracy_m: 12,
    device_ts: stamp(0), received_at: stamp(0), source, freshness: 'stale', usable_for_tracking: false,
    quality_flags: ['synthetic_coordinates'], last_usable_location: null,
  } : null;
  const fence = device ? {
    id: 'demo-garden-fence', pet_id: petId, name: 'Demo · garden boundary', enabled: true, version: 1,
    geometry: { type: 'circle', lat: 0.0005, lon: 0.0007, radius_m: 120 },
    state: { effective_status: 'unknown', last_ts: stamp(0) },
  } : null;
  const events = location ? [
    { id: 'demo-entered', type: 'geofence.entered', occurred_at: stamp(0), location },
    { id: 'demo-exited', type: 'geofence.exited', occurred_at: stamp(12),
      location: { ...location, id: 'demo-location-outside', lat: 0.0021, device_ts: stamp(12), received_at: stamp(12) } },
  ].map(event => ({ ...event, pet_id: petId, status: 'closed', geofence_id: fence!.id,
    details: { cause: 'Cached demo of a walk across the garden boundary.' } })) : [];
  return {
    device, location, geofences: { items: fence ? [fence] : [] }, safety_events: events,
    attention: { open_event_count: 0, unacknowledged_open_event_count: 0, unacknowledged_open_events: [], unread_notification_count: 0, unread_notifications: [] },
    data_gaps: { activity_period: device ? ['activity_partial'] : ['activity_missing'],
      current_state: device ? ['device_offline', 'location_unusable', 'geofence_state_unknown'] : ['device_unbound', 'location_missing'] },
  };
}

function journal(at: number) {
  const stamp = (minutes: number) => new Date(at - minutes * 60000).toISOString();
  const records = [
    { id: 'demo-pause', labels: ['Demo · sniff walk', 'pause at the gate'], start_at: stamp(14), end_at: stamp(12),
      notes: 'Baku paused at the gate, looked toward a passing bicycle, then continued walking.' },
    { id: 'demo-rest', labels: ['Demo · rest after play'], start_at: stamp(95), end_at: stamp(90),
      notes: 'After a short game indoors, Baku settled on the mat. The note records the sequence without assigning an emotion.' },
  ].map(row => ({ ...row, pet_id: DEMO_PET_ID, source, media_id: null }));
  const interpretation = {
    id: 'demo-interpretation', pet_id: DEMO_PET_ID, behavior_record_id: records[0].id, media_id: null,
    created_at: stamp(11), status: 'succeeded', captured_mode: 'offline', execution_source: 'offline_demo', attempt: 1,
    result: { text: 'Cached written example · The note describes a pause near a bicycle. The surroundings provide context. No recording or model was used.' },
  };
  const conversation = { id: 'demo-conversation', pet_id: DEMO_PET_ID, title: 'Demo · What happened on the garden walk?',
    created_at: stamp(10), updated_at: stamp(8) };
  const message = {
    id: 'demo-walk-answer', pet_id: DEMO_PET_ID, conversation_id: conversation.id, question: 'What did the walk journal record?',
    result: { text: 'The sample note says Baku paused at a gate, looked toward a bicycle, then continued walking. It records what was visible without interpreting the dog’s mood.' },
    context: { kind: 'behavior', behavior_record_id: records[0].id }, status: 'succeeded', error_code: null,
    captured_mode: 'offline', execution_source: 'offline_demo', attempt: 1, created_at: stamp(8),
  };
  return { records, interpretation, conversation, message };
}

type Row = Record<string, any>;
function page<T extends Row>(rows: T[], query: URLSearchParams) {
  const cursor = query.get('cursor'), index = cursor ? rows.findIndex(row => row.id === cursor) : -1;
  if (cursor && index < 0) throw new Error('Invalid local demo cursor.');
  const limit = Number(query.get('limit') ?? 20);
  if (!Number.isInteger(limit) || limit < 1) throw new Error('Invalid page size.');
  const items = rows.slice(index + 1, index + 1 + limit);
  return { items, next_cursor: index + 1 + limit < rows.length ? items.at(-1)!.id : null };
}
function inRange(time: string, query: URLSearchParams) {
  const from = query.get('from'), to = query.get('to'), at = Date.parse(time);
  return (!from || at >= Date.parse(from)) && (!to || at < Date.parse(to));
}

function intervals(petId: string, query: URLSearchParams) {
  const from = query.get('from'), to = query.get('to'), bucket = query.get('bucket') || 'hour';
  const start = Date.parse(from ?? ''), end = Date.parse(to ?? ''), limit = Number(query.get('limit') ?? 12);
  const timezone = query.get('timezone') || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
  let at = Date.parse(query.get('cursor') || from || '');
  if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(at) || start > at || at >= end
    || end - start > 31 * dayMs || !Number.isInteger(limit) || limit < 1 || !['hour', 'day'].includes(bucket)) throw new Error('活动时段范围无效。');
  const items = [];
  while (at < end && items.length < limit) {
    const day = demoDayActivity(petId, demoDateAt(at, timezone), timezone);
    const next = Math.min(end, bucket === 'hour' ? at + 3600000 : Date.parse(day.period_end));
    const wholeDay = at === Date.parse(day.period_start) && next === Date.parse(day.period_end);
    items.push(wholeDay ? day : {
      pet_id: petId, local_date: day.local_date, timezone, period_start: new Date(at).toISOString(), period_end: new Date(next).toISOString(),
      active_minutes: null, sleep_minutes: null, steps: null, distance_m: null, coverage_seconds: 0, sample_count: 0,
      data_status: 'missing', sources: [], reason: 'Local demo caches daily totals only.',
    });
    at = next;
  }
  return { pet_id: petId, timezone, from, to, bucket, items, next_cursor: at < end ? new Date(at).toISOString() : null };
}

export async function demoPageRoutes(repo: LocalStorage, method: string, path: string, query: URLSearchParams, body: any): Promise<any | undefined> {
  const [, resource, id, subpath, tail] = path.split('/');
  if (method === 'PUT' && resource === 'lessons' && id && subpath === 'progress' && !tail) return saveProgress(repo, id, body ?? {});
  if (method === 'POST' && resource === 'pets' && id && subpath === 'behavior-records' && !tail) {
    if (!(await repo.listPets()).some(row => row.id === id)) throw new Error('未找到本机宠物。');
    return saveWrittenRecord(repo, id, body ?? {});
  }
  if (method === 'POST' && (subpath === 'assistant-conversations' || resource === 'assistant-conversations' || subpath === 'interpretations')) {
    throw new ApiError(501, 'LOCAL_DEMO_UNAVAILABLE', '本机可查看缓存的演示问答及解释。生成新回复或分析媒体需要在线服务。');
  }
  if (method !== 'GET') return undefined;
  if (resource === 'content' || resource === 'lessons') {
    const kind = resource === 'lessons' ? 'lesson' : query.get('kind');
    const progress = await learningProgress(repo);
    const catalog = demoLibrary.map(content => ({ ...content, progress: progress[content.id] ?? null }));
    if (id) return !subpath ? catalog.find(row => row.id === id && (!kind || row.kind === kind)
      && (!query.get('version') || String(row.content_version) === query.get('version'))) : undefined;
    const category = query.get('category'), search = (query.get('q') ?? '').toLowerCase();
    return page(catalog.filter(row => (!kind || row.kind === kind) && (!category || row.category === category) && row.title.toLowerCase().includes(search)), query);
  }
  if (path === '/learning-progress') {
    const saved = await learningProgress(repo), lessons = demoLibrary.filter(row => row.kind === 'lesson');
    const rows = lessons.filter(row => saved[row.id]).map(row => ({ ...saved[row.id], id: row.id, title: row.title }));
    return { ...page(rows, query), counts: { learned_count: rows.filter(row => row.learned).length, available_count: lessons.length }, completion_basis: 'user_declared_learned' };
  }
  if (path === '/households/local-household/contacts') {
    const contact = { id: 'demo-walking-buddy', household_id: 'local-household', name: 'Demo · walking buddy',
      purpose: 'Sample contact preview', role_description: 'Fictional caregiver', email: 'walking-buddy@example.invalid',
      phone: null, version: 1, is_primary: false, consent: { status: 'unknown' } };
    return { ...page([contact], query), primary_contact_id: null };
  }
  if (resource === 'pets' && id) {
    const pet = (await repo.listPets()).find(row => row.id === id);
    if (!pet) return undefined;
    const sample = pet.id === DEMO_PET_ID;
    if (subpath === 'activity' && tail === 'intervals') return intervals(id, query);
    if (subpath === 'activity' && (tail === 'daily' || tail === 'weekly')) {
      const timezone = query.get('timezone') || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
      const date = query.get('date') || demoDateAt(Date.now(), timezone);
      if (tail === 'daily') return demoDayActivity(id, date, timezone);
      const days = Array.from({ length: 7 }, (_, i) => demoDayActivity(id, shiftDay(date, i - 6), timezone));
      return { pet_id: id, timezone, days, from_date: days[0].local_date, to_date: date };
    }
    if (['media', 'contact-alerts', 'configuration-history', 'location-shares', 'telemetry-failures'].includes(subpath) && !tail) return page([], query);
    const safety = demoSafetyOverview(id, pet.createdAt);
    if (subpath === 'location' && tail === 'latest') return safety.location;
    if (tail) return undefined;
    if (subpath === 'geofences') return page(safety.geofences.items, query);
    if (subpath === 'locations') return page(safety.safety_events.map(row => row.location).filter(row => inRange(row.device_ts, query)), query);
    if (subpath === 'safety-events') return page(safety.safety_events.filter(row => inRange(row.occurred_at, query)), query);
    const { records, interpretation, conversation } = journal(pet.createdAt);
    if (subpath === 'assistant-conversations') return page(sample ? [conversation] : [], query);
    if (subpath === 'behavior-records') {
      const rows = [...await writtenRecords(repo, id), ...(sample ? records : [])], from = query.get('from'), to = query.get('to');
      return page(rows.filter(row => (!to || Date.parse(row.start_at) < Date.parse(to)) && (!from || Date.parse(row.end_at) > Date.parse(from))
        && !query.get('media_id') && (!query.get('label') || row.labels.includes(query.get('label'))))
        .sort((a, b) => b.start_at.localeCompare(a.start_at) || b.id.localeCompare(a.id)), query);
    }
    if (subpath === 'interpretations') return page(sample && inRange(interpretation.created_at, query) && !query.get('media_id')
      && (!query.get('status') || interpretation.status === query.get('status')) ? [interpretation] : [], query);
    return undefined;
  }
  if (!['behavior-records', 'interpretations', 'safety-events', 'assistant-conversations', 'assistant-messages'].includes(resource) || tail) return undefined;
  const selected = await repo.getSelectedPetId();
  if (selected && resource === 'behavior-records' && !subpath && id?.startsWith('local-observation-')) {
    return (await writtenRecords(repo, selected)).find(row => row.id === id);
  }
  const pet = (await repo.listPets()).find(row => row.id === DEMO_PET_ID);
  if (!pet || selected !== pet.id) return undefined;
  const { records, interpretation, conversation, message } = journal(pet.createdAt);
  if (resource === 'assistant-conversations' && subpath === 'messages' && id === conversation.id) return page([message], query);
  if (resource === 'interpretations' && subpath === 'feedback' && id === interpretation.id) return page([], query);
  if (subpath) return undefined;
  if (resource === 'assistant-messages' && id === message.id) return message;
  if (resource === 'behavior-records') return records.find(row => row.id === id);
  if (resource === 'interpretations' && id === interpretation.id) return interpretation;
  if (resource === 'safety-events') return demoSafetyOverview(pet.id, pet.createdAt).safety_events.find(row => row.id === id);
  return undefined;
}
