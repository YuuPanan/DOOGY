import type { LocalDatabase, LocalStorage } from './storage';
import { DEMO_ACCOUNT, DEMO_PET_ID } from './storage';
import { demoDateAt, demoDayActivity, demoMidnight, demoSafetyOverview } from './demoPageRoutes';

type Row = Record<string, any>;
export const DEMO_HOUSEHOLD_ID = 'local-household';
export const DEMO_TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
const iso = (time: number) => new Date(time).toISOString();
const shift = (day: string, offset: number) => iso(Date.parse(day + 'T00:00:00Z') + offset * 86400000).slice(0, 10);

function calendarDate(value: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value) || !Number.isFinite(Date.parse(value)) || shift(value, 0) !== value) throw new Error('日期无效');
  return value;
}
function instant(value: string) {
  const at = Date.parse(value);
  if (!/(Z|[+-]\d\d:\d\d)$/i.test(value) || !Number.isFinite(at)) throw new Error('请填写含时区的实际时间');
  return at;
}
function positive(value: unknown, maximum: number, label: string) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > maximum) throw new Error(label + '无效');
  return value;
}
function take(query: URLSearchParams) {
  const limit = Number(query.get('limit') || 20);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('分页大小无效');
  return limit;
}

const petSelect = `SELECT p.*,
  (SELECT weight_kg FROM local_care WHERE pet_id=p.id AND kind='weight' AND withdrawn_at IS NULL
    ORDER BY event_at DESC, created_at DESC, id DESC LIMIT 1) AS manual_weight,
  (SELECT value FROM local_samples WHERE pet_id=p.id AND source='synthetic'
    ORDER BY event_at DESC, id DESC LIMIT 1) AS example_weight
  FROM local_pets p`;
function presentPet(row: Row): Row {
  const profile = JSON.parse(row.profile);
  return { id: row.id, name: row.name, species: 'dog', breed: null, birth_date: null, timezone: null, ...profile,
    household_id: DEMO_HOUSEHOLD_ID, effective_timezone: profile.timezone ?? DEMO_TIMEZONE,
    created_at: iso(row.created_at), updated_at: profile.updated_at ?? iso(row.created_at),
    weight_kg: row.manual_weight ?? row.example_weight, weight_source: row.manual_weight != null ? 'manual' : row.example_weight != null ? 'synthetic' : null, avatar: null };
}
async function getPet(db: LocalDatabase, id: string) {
  const row = await db.getFirstAsync<Row>(petSelect + ' WHERE p.id = ?', id);
  if (!row) throw new Error('找不到本地宠物');
  return presentPet(row);
}
function careRecord(row: Row): Row {
  const isWeight = row.kind === 'weight';
  const details = row.details ? JSON.parse(row.details) : {};
  return { type: isWeight ? 'weight' : 'note', value: isWeight ? { weight: row.weight_kg, weight_kg: row.weight_kg, unit: 'kg' } : { text: row.note },
    notes: isWeight ? row.note : '', source: 'owner', custom_type: null, withdrawal_reason: null,
    created_by: DEMO_ACCOUNT.id, updated_at: iso(row.created_at), ...details, id: row.id, pet_id: row.pet_id,
    recorded_at: iso(row.event_at), created_at: iso(row.created_at), withdrawn_at: row.withdrawn_at == null ? null : iso(row.withdrawn_at), attachments: [] };
}
async function getRecord(db: LocalDatabase, id: string) {
  const row = await db.getFirstAsync<Row>('SELECT * FROM local_care WHERE id = ?', id);
  if (!row) throw new Error('找不到本地照护记录');
  return careRecord(row);
}
async function listRecords(db: LocalDatabase, petId: string, query: URLSearchParams, maximum?: number) {
  const clauses = ['pet_id = ?'], args: (string | number)[] = [petId];
  const type = query.get('type'), status = query.get('status') || 'active';
  if (type) {
    clauses.push("COALESCE(json_extract(details, '$.type'), CASE kind WHEN 'weight' THEN 'weight' ELSE 'note' END) = ?");
    args.push(type);
  }
  if (status !== 'all') clauses.push(status === 'withdrawn' ? 'withdrawn_at IS NOT NULL' : 'withdrawn_at IS NULL');
  for (const [param, operator] of [['from', '>='], ['to', '<']]) {
    const date = query.get(param);
    if (date) { clauses.push('event_at ' + operator + ' ?'); args.push(instant(date)); }
  }
  const cursor = query.get('cursor');
  if (cursor) {
    const row = await db.getFirstAsync<{ event_at: number }>('SELECT event_at FROM local_care WHERE pet_id=? AND id=?', petId, cursor);
    if (!row) throw new Error('分页游标不存在');
    clauses.push('(event_at, id) < (?, ?)'); args.push(row.event_at, cursor);
  }
  const limit = maximum ?? take(query);
  const rows = await db.getAllAsync<Row>(`SELECT * FROM local_care WHERE ${clauses.join(' AND ')}
    ORDER BY event_at DESC, id DESC LIMIT ?`, ...args, limit + 1);
  return { items: rows.slice(0, limit).map(careRecord), next_cursor: rows.length > limit ? rows[limit - 1].id : null };
}

function mealEnergy(value: Row) {
  const label = value.label_energy;
  if (value.schema_version !== 'feeding-v1' || !label) return { kcal: null, source: null, estimated: null };
  const portion = value.amount * (value.unit === 'kg' ? 1000 : 1);
  const base = label.per_amount * (label.unit === 'kg' ? 1000 : 1);
  const hundredths = Math.round(portion / base * label.kcal * 100);
  if (!Number.isSafeInteger(hundredths)) throw new Error('标签能量超过有效范围');
  return { kcal: hundredths / 100, source: label.source, estimated: true };
}
function validateCare(record: Row): number | null {
  const { type, value } = record;
  if (!value || typeof value !== 'object') throw new Error('记录内容无效');
  if (type === 'weight') {
    const raw = value.weight ?? value.weight_kg;
    if (value.unit != null && !['kg', 'lb'].includes(value.unit)) throw new Error('体重单位无效');
    const kg = positive(typeof raw === 'number' ? raw * (value.unit === 'lb' ? 0.45359237 : 1) : raw, 300, '体重');
    value.weight_kg = kg;
    return kg;
  }
  if (type === 'feeding' && value.schema_version === 'feeding-v1') {
    const units = ['g', 'kg', 'ml', 'portion'];
    if (!value.food_name?.trim() || !value.category?.trim() || !units.includes(value.unit) || !['meal', 'snack'].includes(value.meal_type)) throw new Error('请填写食物、分类、餐次与单位');
    positive(value.amount, 1000000, '餐食份量');
    const label = value.label_energy;
    if (label) {
      if (!label.source?.trim() || !Number.isFinite(label.kcal) || label.kcal < 0 || label.kcal > 1000000) throw new Error('食品标签能量或来源无效');
      positive(label.per_amount, 1000000, '标签基准数量');
      if (label.unit !== value.unit && !([label.unit, value.unit].every(unit => ['g', 'kg'].includes(unit)))) throw new Error('食品标签与餐食份量的单位不相符');
      mealEnergy(value);
    }
  }
  if (type === 'note' && !value.text?.trim()) throw new Error('请输入照护记录');
  if (type === 'custom' && !record.custom_type?.trim()) throw new Error('请输入自定义照护名称');
  if (type === 'toileting' && !['both', 'urination', 'defecation'].includes(value.kind)) throw new Error('排泄类型无效');
  if (!['note', 'feeding', 'grooming', 'medication', 'toileting', 'custom'].includes(type)) throw new Error('不支持此照护类型');
  return null;
}
async function saveRecord(db: LocalDatabase, input: Row, at: number, previous?: Row) {
  const record = { ...previous, ...input, value: { ...(input.value ?? previous?.value) } } as Row;
  const eventAt = instant(record.recorded_at), kg = validateCare(record);
  const kind = kg == null ? 'care' : 'weight', text = record.value.text ?? record.value.food_name ?? record.notes ?? '';
  const details = JSON.stringify({ type: record.type, value: record.value, notes: record.notes ?? '',
    source: record.source ?? 'owner', custom_type: record.custom_type ?? null, updated_at: iso(at) });
  let id: string;
  if (previous) {
    id = previous.id;
    if (previous.withdrawn_at) throw new Error('已撤回的记录不能编辑');
    await db.runAsync('INSERT INTO local_care_revisions VALUES (?,?)', id, JSON.stringify(previous));
    await db.runAsync('UPDATE local_care SET note=?,weight_kg=?,event_at=?,details=? WHERE id=?', text, kg, eventAt, details, id);
  } else {
    const row = await db.getFirstAsync<{ id: string }>(`INSERT INTO local_care (id,pet_id,kind,note,weight_kg,event_at,created_at,details)
      VALUES (lower(hex(randomblob(16))),?,?,?,?,?,?,?) RETURNING id`, record.pet_id, kind, text, kg, eventAt, at, details);
    id = row!.id;
  }
  if (kg != null) await db.runAsync(`INSERT INTO local_samples(id,pet_id,metric,value,unit,source,event_at,created_at)
    VALUES (?,?,'weight',?,'kg','manual',?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value,event_at=excluded.event_at`, id, record.pet_id, kg, eventAt, at);
  return getRecord(db, id);
}
async function savePet(db: LocalDatabase, body: Row, at: number, id?: string) {
  const previous = id ? await getPet(db, id) : null;
  if (!id && body.household_id !== DEMO_HOUSEHOLD_ID) throw new Error('本地家庭不存在');
  const next = { ...previous, ...body }, name = next.name?.trim();
  if (!name || name.length > 100) throw new Error('请输入宠物名称（最多100字）');
  if (next.birth_date) calendarDate(next.birth_date);
  if (next.timezone) demoDateAt(at, next.timezone);
  const species = next.species ?? 'dog';
  if (!['cat', 'dog', 'other'].includes(species)) throw new Error('宠物类型无效');
  const profile = JSON.stringify({ species, breed: next.breed ?? null, birth_date: next.birth_date ?? null, timezone: next.timezone ?? null, updated_at: iso(at) });
  if (id) await db.runAsync('UPDATE local_pets SET name=?,profile=? WHERE id=?', name, profile, id);
  else {
    id = (await db.getFirstAsync<{ id: string }>(`INSERT INTO local_pets(id,name,created_at,profile)
      VALUES (lower(hex(randomblob(16))),?,?,?) RETURNING id`, name, at, profile))!.id;
    await db.runAsync('INSERT INTO local_selection VALUES (1,?) ON CONFLICT(singleton) DO UPDATE SET pet_id=excluded.pet_id', id);
  }
  if (body.weight_kg != null) await saveRecord(db, { pet_id: id, type: 'weight', recorded_at: iso(at), value: { weight: body.weight_kg, unit: 'kg' } }, at);
  if (body.weight_kg === null && previous?.weight_source === 'manual') throw new Error('请先撤回有效称重记录');
  if (body.weight_kg === null && previous?.weight_source === 'synthetic') throw new Error('当前显示本机演示样本，记录一次实际称重即可替代');
  return getPet(db, id);
}
async function effectiveGoal(db: LocalDatabase, id: string, day: string) {
  const row = await db.getFirstAsync<{ data: string }>(`SELECT data FROM local_day_entries WHERE pet_id=? AND kind='goals'
    AND day<=? ORDER BY day DESC LIMIT 1`, id, day);
  return row ? JSON.parse(row.data) : null;
}
async function dayEntry(db: LocalDatabase, method: string, kind: 'goals' | 'body', id: string, day: string, zone: string, body: Row, at: number) {
  const timezone = kind === 'body' ? zone : '';
  const row = await db.getFirstAsync<{ data: string }>('SELECT data FROM local_day_entries WHERE pet_id=? AND kind=? AND day=? AND timezone=?', id, kind, day, timezone);
  const current = row ? JSON.parse(row.data) : null, version = current?.version ?? 0;
  if (method === 'GET') {
    if (kind === 'body') return current ?? { id: null, pet_id: id, local_date: day, timezone, version: 0, values: { energy: null, appetite: null, movement: null, stool: null }, observed_at: null, notes: '', toileting_record_id: null };
    const goals = current ?? await effectiveGoal(db, id, day), activity: Row = demoDayActivity(id, day, zone);
    const progress = Object.fromEntries(['steps', 'active_minutes'].map(metric => {
      const actual = activity[metric], target = goals?.targets?.[metric] ?? null;
      return [metric, { actual, target, percent: actual == null || target == null ? null : Math.round(actual / target * 10000) / 100 }];
    }));
    return { pet_id: id, local_date: day, timezone: zone, effective_date_version: version, goals, progress };
  }
  if (body.expected_version !== version) throw new Error('本地版本已改变，请重读后保存');
  let data: Row;
  if (kind === 'body') {
    const observed = body.observed_at ? instant(body.observed_at) : at;
    if (observed > at || demoDateAt(observed, zone) !== day) throw new Error('观察时间须在选择的本地日期内且不能晚于当前');
    if (body.toileting_record_id) {
      const linked = await getRecord(db, body.toileting_record_id);
      if (linked.pet_id !== id || linked.withdrawn_at || linked.type !== 'toileting' || !['both', 'defecation'].includes(linked.value.kind) || demoDateAt(instant(linked.recorded_at), zone) !== day) throw new Error('排便引用须属于本宠物当天的有效记录');
    }
    data = { local_date: day, timezone, values: body.values, observed_at: iso(observed), notes: body.notes ?? '', toileting_record_id: body.toileting_record_id ?? null };
  } else {
    for (const [key, max] of Object.entries({ active_minutes: 1440, steps: 1000000, intake_kcal: 100000 })) {
      if (body.targets?.[key] != null) positive(body.targets[key], max, key);
    }
    if (body.plan && (!body.plan.name?.trim() || !body.plan.content_version?.trim() || ['walk_minutes','play_minutes','training_minutes'].some(key => !Number.isFinite(body.plan[key]) || body.plan[key] < 0) || body.plan.walk_minutes + body.plan.play_minutes + body.plan.training_minutes > 1440)) throw new Error('请填写有效的计划名称、版本与时长');
    data = { effective_date: day, targets: body.targets, plan: body.plan ?? null, source: body.source ?? 'user_provided' };
  }
  Object.assign(data, { id: [id, kind, day, timezone, version + 1].join(':'), pet_id: id, version: version + 1, created_by: DEMO_ACCOUNT.id, created_at: iso(at) });
  await db.runAsync(`INSERT INTO local_day_entries VALUES (?,?,?,?,?) ON CONFLICT(pet_id,kind,day,timezone) DO UPDATE SET data=excluded.data`,
    id, kind, day, timezone, JSON.stringify(data));
  return data;
}

async function trends(db: LocalDatabase, petId: string, timezone: string, query: URLSearchParams) {
  const from = calendarDate(query.get('from') ?? ''), to = calendarDate(query.get('to') ?? '');
  const count = (Date.parse(to) - Date.parse(from)) / 86400000;
  if (count < 1 || count > 31) throw new Error('趋势单次读取1至31个自然日');
  const metric = query.get('metric') || 'weight_kg', limit = take(query);
  const start = query.get('cursor') ? calendarDate(query.get('cursor')!) : from;
  if (start < from || start >= to) throw new Error('趋势分页超出范围');
  const dates = [];
  for (let day = start; day < to && dates.length < limit; day = shift(day, 1)) dates.push(day);
  const ends = [...dates, shift(dates[dates.length - 1], 1)].map(day => Date.parse(demoMidnight(day, timezone)));
  const unit = ({ weight_kg: 'kg', steps: 'steps', active_minutes: 'min', sleep_minutes: 'min', distance_m: 'm' } as Record<string,string>)[metric];
  if (!unit) throw new Error('未知趋势类型');
  let items: Row[];
  if (metric === 'weight_kg') {
    const rows = await db.getAllAsync<{ day: string; value: number | null; manual_count: number; synthetic_count: number }>(
      `WITH windows(day,start,end) AS (VALUES ${dates.map(() => '(?,?,?)').join(',')})
      SELECT day, COALESCE(AVG(CASE WHEN source='manual' THEN value END), AVG(value)) AS value,
        COUNT(CASE WHEN source='manual' THEN 1 END) AS manual_count,
        COUNT(CASE WHEN source='synthetic' THEN 1 END) AS synthetic_count
      FROM windows LEFT JOIN local_samples s ON s.pet_id=? AND s.metric='weight' AND s.event_at>=start AND s.event_at<end
      GROUP BY day ORDER BY day`, ...dates.flatMap((day, i) => [day, ends[i], ends[i+1]]), petId);
    items = rows.map((r, i) => ({ local_date: r.day, period_start: iso(ends[i]), period_end: iso(ends[i+1]), value: r.value,
      manual_count: r.manual_count, synthetic_count: r.synthetic_count, sample_count: r.manual_count + r.synthetic_count,
      data_status: r.value == null ? 'missing' : 'recorded', sources: [...(r.manual_count ? ['manual'] : []), ...(r.synthetic_count ? ['synthetic'] : [])] }));
  } else {
    items = dates.map((day, i) => {
      const summary: Row = demoDayActivity(petId, day, timezone);
      return { local_date: day, period_start: iso(ends[i]), period_end: iso(ends[i+1]), value: summary[metric] ?? null,
        data_status: summary.data_status, sources: summary.sources, estimated: summary.estimated };
    });
  }
  return { pet_id: petId, metric, timezone, unit, items, next_cursor: shift(dates[dates.length-1], 1) < to ? shift(dates[dates.length-1], 1) : null };
}

async function observation(db: LocalDatabase, at: number, acknowledge: boolean) {
  const baku = await getPet(db, DEMO_PET_ID);
  const id = 'demo-activity-observation', zone = baku.effective_timezone;
  const day = shift(demoDateAt(Date.parse(baku.created_at), zone), -1);
  if (acknowledge) await db.runAsync('INSERT INTO local_demo_settings VALUES (?,?) ON CONFLICT(key) DO NOTHING', id, JSON.stringify(iso(at)));
  const read = await db.getFirstAsync<{ data: string }>('SELECT data FROM local_demo_settings WHERE key=?', id);
  return { id, pet_id: baku.id, local_date: day, timezone: zone, generated_at: baku.created_at,
    finding_count: 1, source: 'demo_fixture', read_at: read ? JSON.parse(read.data) : null, superseded: false,
    assessment: { observations: [{ metric: 'active_minutes', text: 'Demo · This example shows how a recorded activity observation appears in the journal.', evidence_ids: ['demo-activity'] }],
      evidence: [{ id: 'demo-activity', metric: 'active_minutes', observed: demoDayActivity(baku.id, day, zone).active_minutes, baseline_median: null }] } };
}

const supportedPetSections = new Set(['', 'overview', 'trends', 'care-records', 'goals', 'body-check-ins', 'nutrition/daily', 'health-observations', 'observations', 'observations/current']);
export async function demoPetRoutes(repo: LocalStorage, method: string, path: string, query: URLSearchParams, body: any, key?: string): Promise<any | undefined> {
  const match = /^\/pets\/([^/]+)(?:\/(.+))?$/.exec(path);
  const petId = match && decodeURIComponent(match[1]), section = match?.[2] ?? '';
  const detail = /^\/care-records\/([^/]+)(?:\/(withdraw|history))?$/.exec(path);
  const health = /^\/health-observations\/demo-activity-observation(\/read)?$/.exec(path);
  if (path !== '/pets' && path !== '/care-records' && !detail && !health && (!petId || !supportedPetSections.has(section))) return undefined;
  const receipt = key && method !== 'GET' ? { key: JSON.stringify([method, path, key]), request: JSON.stringify([query.toString(), body ?? null]) } : undefined;
  return repo.withDemoTransaction(async (db, at) => {
    if (path === '/pets' && method === 'GET') return { items: (await db.getAllAsync<Row>(petSelect + ' ORDER BY p.created_at, p.id')).map(presentPet) };
    if (path === '/pets' && method === 'POST') return savePet(db, body, at);
    if (path === '/care-records' && method === 'POST') return saveRecord(db, { ...body, source: body.source ?? 'owner' }, at);
    if (health && ((!health[1] && method === 'GET') || (health[1] && method === 'PATCH'))) return observation(db, at, method === 'PATCH');
    if (detail) {
      const id = decodeURIComponent(detail[1]), previous = await getRecord(db, id);
      if (!detail[2] && method === 'GET') return previous;
      if (!detail[2] && method === 'PATCH') return saveRecord(db, { value: body.value ?? previous.value, notes: body.notes ?? previous.notes,
        custom_type: body.custom_type ?? previous.custom_type, recorded_at: body.recorded_at ?? previous.recorded_at }, at, previous);
      if (detail[2] === 'history' && method === 'GET') {
        const rows = await db.getAllAsync<{ snapshot: string }>('SELECT snapshot FROM local_care_revisions WHERE record_id=? ORDER BY rowid', id);
        return { current: previous, revisions: rows.map(row => ({ record: JSON.parse(row.snapshot) })) };
      }
      if (detail[2] === 'withdraw' && method === 'POST') {
        const reason = body.reason?.trim();
        if (!reason) throw new Error('请填写撤回理由');
        if (previous.withdrawn_at) {
          if (reason !== previous.withdrawal_reason) throw new Error('此记录已按其他理由撤回');
          return previous;
        }
        await db.runAsync('INSERT INTO local_care_revisions VALUES (?,?)', id, JSON.stringify(previous));
        const details = { type: previous.type, value: previous.value, custom_type: previous.custom_type, source: previous.source,
          notes: previous.notes, withdrawal_reason: reason, updated_at: iso(at) };
        await db.runAsync('UPDATE local_care SET withdrawn_at=?,details=? WHERE id=?', at, JSON.stringify(details), id);
        if (previous.type === 'weight') await db.runAsync("DELETE FROM local_samples WHERE id=? AND source='manual'", id);
        return getRecord(db, id);
      }
      return undefined;
    }
    if (!petId) return undefined;
    if (section === '' && method === 'PATCH') return savePet(db, body, at, petId);
    const pet = await getPet(db, petId);
    if (section === '' && method === 'GET') return pet;
    const timezone = query.get('timezone') || pet.effective_timezone;
    const day = calendarDate(query.get('date') || demoDateAt(at, timezone));
    if (section === 'trends' && method === 'GET') return trends(db, petId, timezone, query);
    if (section === 'care-records' && method === 'GET') return listRecords(db, petId, query);
    if ((section === 'goals' || section === 'body-check-ins') && (method === 'GET' || method === 'PUT')) {
      return dayEntry(db, method, section === 'goals' ? 'goals' : 'body', petId,
        section === 'goals' && method === 'PUT' ? calendarDate(body.effective_date) : day, timezone, body, at);
    }
    if (method !== 'GET') return undefined;
    const start = demoMidnight(day, timezone), end = demoMidnight(shift(day, 1), timezone);
    if (section === 'overview') {
      const recent = await listRecords(db, petId, new URLSearchParams({ from: start, to: end }), 10);
      return { pet, activity: demoDayActivity(pet.id, day, timezone), ...demoSafetyOverview(pet.id, Date.parse(pet.created_at)), care_records: recent.items };
    }
    if (section === 'nutrition/daily') {
      const meals = await db.getAllAsync<Row>(`SELECT * FROM local_care WHERE pet_id=? AND withdrawn_at IS NULL
        AND json_extract(details,'$.type')='feeding' AND event_at>=? AND event_at<? ORDER BY event_at,id`, petId, Date.parse(start), Date.parse(end));
      const items = meals.map(row => { const item = careRecord(row); return { ...item, energy: mealEnergy(item.value) }; });
      const known = items.filter(item => item.energy.kcal !== null), goals = await effectiveGoal(db, petId, day);
      return { pet_id: petId, local_date: day, timezone, period_start: start, period_end: end, items,
        known_kcal: known.length ? Math.round(known.reduce((sum, item) => sum + item.energy.kcal!, 0) * 100) / 100 : null,
        target_kcal: goals?.targets?.intake_kcal ?? null, goal_id: goals?.id ?? null, goal_version: goals?.version ?? null,
        record_count: items.length, known_energy_count: known.length, unknown_energy_count: items.length - known.length,
        completeness: !items.length ? 'missing' : known.length === items.length ? 'complete' : 'partial', completeness_scope: 'recorded_feeding_only' };
    }
    if (section === 'health-observations') {
      const row = petId === DEMO_PET_ID ? await observation(db, at, false) : null;
      const status = query.get('read_status');
      const visible = row && !(row.read_at && status === 'unread') && !(!row.read_at && status === 'read')
        && (!query.get('timezone') || row.timezone === query.get('timezone'))
        && (!query.get('from') || Date.parse(row.generated_at) >= instant(query.get('from')!)) && (!query.get('to') || Date.parse(row.generated_at) < instant(query.get('to')!));
      return { items: visible ? [row] : [], next_cursor: null };
    }
    if (section === 'observations/current') return { pet_id: petId, local_date: day, timezone,
      as_of: iso(at), generated_at: iso(at), status: 'insufficient_data', source: 'local_demo',
      comparisons: [], observations: [], evidence: [], insufficient_reasons: ['No live activity or comparable measured baseline in the offline demo.'] };
    if (section === 'observations') {
      if (Date.parse(end) > at) return { pet_id: petId, local_date: day, timezone, status: 'day_in_progress' };
      const saved = petId === DEMO_PET_ID ? await observation(db, at, false) : null;
      if (saved?.local_date === day && saved?.timezone === timezone) return saved;
      throw new Error('这个日期没有缓存评估。本机演示可以读取已保存的示例。');
    }
    return undefined;
  }, receipt);
}
