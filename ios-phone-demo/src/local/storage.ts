type SqlValue = string | number | null;

export interface LocalDatabase {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, ...parameters: SqlValue[]): Promise<unknown>;
  getFirstAsync<T>(sql: string, ...parameters: SqlValue[]): Promise<T | null>;
  getAllAsync<T>(sql: string, ...parameters: SqlValue[]): Promise<T[]>;
  withTransactionAsync(work: () => Promise<void>): Promise<void>;
}

export type LocalPet = { id: string; name: string; createdAt: number };
type CareKind = 'care' | 'weight';
type CareInput = { kind: CareKind; text: string; weightKg?: number; eventAt?: number };
export type HistoryCursor = { id: string; eventAt: number };
export type HistoryItem = HistoryCursor & {
  kind: CareKind;
  text: string;
  weightKg: number | null;
  createdAt: number;
  source: 'manual' | 'synthetic';
};
export type HistoryPage = { items: HistoryItem[]; next: HistoryCursor | null };
export type TrendDay = { day: string; value: number | null; manualCount: number; syntheticCount: number };
export type FixtureSize = 1000 | 10000;
export const DEMO_ACCOUNT = { id: 'local-demo', name: 'Pawch 演示账号', email: 'demo@pawch.example' } as const;
export const DEMO_PET_ID = 'local-demo-baku';
export const LOCAL_FIXTURE_VERSION = 'weight-v1';
const FIXTURE_SEED = 20261202;
const FIXTURE_DAYS = 30;
const HISTORY_PAGE_SIZE = 20;

const migrations = [
  `CREATE TABLE local_pets (
    id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE local_selection (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    pet_id TEXT NOT NULL REFERENCES local_pets(id)
  );
  CREATE TABLE local_care (
    id TEXT PRIMARY KEY NOT NULL,
    pet_id TEXT NOT NULL REFERENCES local_pets(id),
    kind TEXT NOT NULL CHECK (kind IN ('care', 'weight')),
    note TEXT NOT NULL,
    weight_kg REAL CHECK (weight_kg >= 0),
    event_at INTEGER NOT NULL, created_at INTEGER NOT NULL,
    CHECK ((kind = 'weight') = (weight_kg IS NOT NULL))
  );
  CREATE INDEX local_care_history ON local_care(pet_id, event_at DESC, id DESC);
  PRAGMA user_version = 1;`,
  `CREATE TABLE local_fixture_batches (
    pet_id TEXT NOT NULL REFERENCES local_pets(id), id TEXT NOT NULL,
    size INTEGER NOT NULL CHECK (size IN (1000, 10000)),
    PRIMARY KEY(pet_id, id)
  );
  CREATE TABLE local_samples (
    id TEXT PRIMARY KEY NOT NULL,
    pet_id TEXT NOT NULL REFERENCES local_pets(id),
    metric TEXT NOT NULL CHECK (metric = 'weight'),
    value REAL NOT NULL CHECK (value >= 0), unit TEXT NOT NULL CHECK (unit = 'kg'),
    source TEXT NOT NULL CHECK (source IN ('manual', 'synthetic')),
    fixture_batch_id TEXT,
    event_at INTEGER NOT NULL, created_at INTEGER NOT NULL,
    CHECK ((source = 'synthetic') = (fixture_batch_id IS NOT NULL)),
    FOREIGN KEY(pet_id, fixture_batch_id) REFERENCES local_fixture_batches(pet_id, id) ON DELETE CASCADE
  );
  CREATE INDEX local_samples_trend ON local_samples(pet_id, metric, event_at);
  CREATE INDEX local_samples_history ON local_samples(pet_id, event_at DESC, id DESC) WHERE source = 'synthetic';
  CREATE INDEX local_samples_fixture ON local_samples(pet_id, fixture_batch_id) WHERE fixture_batch_id IS NOT NULL;
  INSERT INTO local_samples (id, pet_id, metric, value, unit, source, event_at, created_at)
    SELECT id, pet_id, 'weight', weight_kg, 'kg', 'manual', event_at, created_at
    FROM local_care WHERE kind = 'weight';
  PRAGMA user_version = 2;`,
  // This database belongs to one local account, including pets and records created before sign-in existed.
  `CREATE TABLE local_demo_account (
    id TEXT PRIMARY KEY NOT NULL CHECK (id = '${DEMO_ACCOUNT.id}'),
    signed_in INTEGER NOT NULL CHECK (signed_in IN (0, 1))
  );
  INSERT INTO local_demo_account (id, signed_in) VALUES ('${DEMO_ACCOUNT.id}', 0);
  PRAGMA user_version = 3;`,
  `ALTER TABLE local_pets ADD COLUMN profile TEXT NOT NULL DEFAULT '{}';
  ALTER TABLE local_care ADD COLUMN details TEXT;
  ALTER TABLE local_care ADD COLUMN withdrawn_at INTEGER;
  CREATE TABLE local_care_revisions (record_id TEXT NOT NULL REFERENCES local_care(id), snapshot TEXT NOT NULL);
  CREATE INDEX local_care_revisions_record ON local_care_revisions(record_id);
  CREATE TABLE local_day_entries (
    pet_id TEXT NOT NULL REFERENCES local_pets(id), kind TEXT NOT NULL, day TEXT NOT NULL,
    timezone TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(pet_id, kind, day, timezone)
  );
  CREATE TABLE local_demo_settings (key TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL);
  CREATE TABLE local_demo_receipts (key TEXT PRIMARY KEY NOT NULL, request TEXT NOT NULL, response TEXT NOT NULL);
  PRAGMA user_version = 4;`,
];

function localDays(timestamp: number, count: number) {
  const today = new Date(timestamp);
  today.setHours(0, 0, 0, 0);
  const boundary = new Date(today);
  boundary.setDate(today.getDate() - count + 1);
  boundary.setHours(0, 0, 0, 0);
  return Array.from({ length: count }, () => {
    const year = boundary.getFullYear();
    const month = String(boundary.getMonth() + 1).padStart(2, '0');
    const date = String(boundary.getDate()).padStart(2, '0');
    const start = boundary.getTime();
    boundary.setDate(boundary.getDate() + 1);
    boundary.setHours(0, 0, 0, 0);
    return { day: `${year}-${month}-${date}`, start, end: boundary.getTime() };
  });
}

const fixtureBatchId = (size: FixtureSize) => `${LOCAL_FIXTURE_VERSION}-${size}`;

export async function createLocalStorage(db: LocalDatabase, now = Date.now) {
  await db.execAsync('PRAGMA foreign_keys = ON;');
  await db.withTransactionAsync(async () => {
    const version = (await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))!.user_version;
    if (version > migrations.length) throw new Error('本地数据来自较新版本，请使用新版预览包');
    for (const migration of migrations.slice(version)) await db.execAsync(migration);
  });

  // Expo transactions use this connection, so keep every read and write out of other operations' transactions.
  let pending: Promise<unknown> = Promise.resolve();
  function enqueue<T>(work: () => Promise<T>) {
    const next = pending.then(work);
    pending = next.catch(() => undefined);
    return next;
  }

  function selectPet(petId: string) {
    return db.runAsync(`INSERT INTO local_selection (singleton, pet_id) VALUES (1, ?)
      ON CONFLICT(singleton) DO UPDATE SET pet_id = excluded.pet_id`, petId);
  }

  function transaction<T>(work: (database: LocalDatabase, at: number) => Promise<T>, receipt?: { key: string; request: string }): Promise<T> {
    return enqueue(async () => {
      let result!: T;
      await db.withTransactionAsync(async () => {
        if (receipt) {
          const previous = await db.getFirstAsync<{ request: string; response: string }>(
            'SELECT request,response FROM local_demo_receipts WHERE key=?', receipt.key);
          if (previous) {
            if (previous.request !== receipt.request) throw new Error('此请求标识已用于不同的输入');
            result = JSON.parse(previous.response);
            return;
          }
        }
        result = await work(db, now());
        if (receipt && result !== undefined) await db.runAsync('INSERT INTO local_demo_receipts VALUES (?,?,?)',
          receipt.key, receipt.request, JSON.stringify(result));
      });
      return result;
    });
  }

  async function readSetting(key: string): Promise<Record<string, any> | null> {
    const row = await db.getFirstAsync<{ data: string }>('SELECT data FROM local_demo_settings WHERE key = ?', key);
    return row ? JSON.parse(row.data) : null;
  }

  async function insertFixture(petId: string, size: FixtureSize, createdAt: number) {
    const batchId = fixtureBatchId(size);
    const inserted = await db.getFirstAsync<{ id: string }>(`INSERT INTO local_fixture_batches (pet_id, id, size)
      VALUES (?, ?, ?) ON CONFLICT(pet_id, id) DO NOTHING RETURNING id`, petId, batchId, size);
    if (!inserted) return;
    const windows = localDays(createdAt, FIXTURE_DAYS);
    await db.runAsync(`WITH RECURSIVE sample_indices(n) AS (
      VALUES (0) UNION ALL SELECT n + 1 FROM sample_indices WHERE n + 1 < ?
    ), days(day_index, start) AS (VALUES ${windows.map(() => '(?, ?)').join(', ')})
    INSERT INTO local_samples (id, pet_id, metric, value, unit, source, fixture_batch_id, event_at, created_at)
      SELECT ? || ':' || ? || ':' || n, ?, 'weight', (7000 + ((n * 48271 + ?) % 2001)) / 1000.0,
        'kg', 'synthetic', ?, MIN(?, start + (n / 30) * 1000), ?
      FROM sample_indices JOIN days ON day_index = n % 30`,
    size, ...windows.flatMap(({ start }, index) => [index, start]), petId, batchId, petId, FIXTURE_SEED,
    batchId, createdAt, createdAt);
  }

  return {
    withDemoTransaction: transaction,
    readDemoSetting: (key: string) => enqueue(() => readSetting(key)),
    updateDemoSetting: (key: string, update: (previous: Record<string, any> | null) => Record<string, any>) =>
      transaction(async () => {
        const changed = update(await readSetting(key));
        await db.runAsync(`INSERT INTO local_demo_settings VALUES (?, ?)
          ON CONFLICT(key) DO UPDATE SET data = excluded.data`, key, JSON.stringify(changed));
        return changed;
      }),
    ensureDemoPet: () => transaction(async (_, at) => {
      if (await db.getFirstAsync('SELECT id FROM local_pets WHERE id = ?', DEMO_PET_ID)) return;
      const previousPet = await db.getFirstAsync<{ id: string }>('SELECT id FROM local_pets ORDER BY created_at, id LIMIT 1');
      const id = DEMO_PET_ID, day = localDays(at, 1)[0].day;
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
      await db.runAsync('INSERT INTO local_pets(id, name, created_at, profile) VALUES (?, ?, ?, ?)',
        id, 'Baku', at, JSON.stringify({ species: 'dog', timezone }));
      if (!(await db.getFirstAsync('SELECT pet_id FROM local_selection WHERE singleton = 1'))) {
        await selectPet(previousPet?.id ?? id);
      }
      await insertFixture(id, 1000, at);
      const note = 'Demo · Baku enjoyed a quiet walk after breakfast.';
      const meal = { schema_version: 'feeding-v1', food_name: 'Demo · breakfast kibble', category: 'dry food',
        amount: 55, unit: 'g', meal_type: 'meal', label_energy: { kcal: 360, per_amount: 100, unit: 'g', source: 'Demo food label' } };
      for (const [recordId, type, text, value] of [
        ['demo-breakfast', 'feeding', meal.food_name, meal], ['demo-care-note', 'note', note, { text: note }],
      ] as const) {
        await db.runAsync(`INSERT INTO local_care(id,pet_id,kind,note,event_at,created_at,details)
          VALUES (?,?,'care',?,?,?,?)`, recordId, id, text, at, at, JSON.stringify({ type, value, source: 'demo_fixture' }));
      }
      const goals = { id: 'demo-goals', pet_id: id, effective_date: day, version: 1, source: 'demo_fixture',
        targets: { active_minutes: 45, steps: 4800, intake_kcal: 450 }, plan: null };
      const body = { id: 'demo-body', pet_id: id, local_date: day, timezone, version: 1, observed_at: new Date(at).toISOString(),
        values: { appetite: 'Demo · ate breakfast', energy: 'Demo · playful', movement: null, stool: null }, notes: '', toileting_record_id: null };
      await db.runAsync('INSERT INTO local_day_entries VALUES (?,?,?,?,?), (?,?,?,?,?)',
        id, 'goals', day, '', JSON.stringify(goals), id, 'body', day, timezone, JSON.stringify(body));
    }),
    isDemoSignedIn: () => enqueue(async () => (await db.getFirstAsync<{ signed_in: number }>(
      'SELECT signed_in FROM local_demo_account WHERE id = ?', DEMO_ACCOUNT.id,
    ))!.signed_in === 1),
    setDemoSignedIn: (signedIn: boolean) => enqueue(async () => {
      await db.runAsync('UPDATE local_demo_account SET signed_in = ? WHERE id = ?', signedIn ? 1 : 0, DEMO_ACCOUNT.id);
    }),
    listPets: () => enqueue(() => db.getAllAsync<LocalPet>(`SELECT id, name, created_at AS createdAt FROM local_pets
      ORDER BY created_at, id`)),
    getSelectedPetId: () => enqueue(async () => (await db.getFirstAsync<{ petId: string }>(
      'SELECT pet_id AS petId FROM local_selection WHERE singleton = 1',
    ))?.petId ?? null),
    selectPet: (petId: string) => enqueue(async () => { await selectPet(petId); }),
    createPet: (name: string) => enqueue(async () => {
      const cleaned = name.trim();
      if (!cleaned) throw new Error('请输入宠物名称');
      let pet!: LocalPet;
      await db.withTransactionAsync(async () => {
        pet = (await db.getFirstAsync<LocalPet>(`INSERT INTO local_pets (id, name, created_at)
          VALUES (lower(hex(randomblob(16))), ?, ?) RETURNING id, name, created_at AS createdAt`, cleaned, now()))!;
        await selectPet(pet.id);
      });
      return pet;
    }),
    saveCare: (petId: string, input: CareInput) => enqueue(async () => {
      const createdAt = now();
      const eventAt = input.eventAt ?? createdAt;
      const note = input.text.trim();
      if (!Number.isSafeInteger(eventAt)) throw new Error('记录时间无效');
      if (input.kind === 'care' && !note) throw new Error('请输入照护记录');
      const weight = input.kind === 'weight' ? input.weightKg : null;
      if (weight !== null && (weight === undefined || !Number.isFinite(weight) || weight < 0)) {
        throw new Error('请输入有效的体重');
      }
      await db.withTransactionAsync(async () => {
        const row = (await db.getFirstAsync<{ id: string }>(`INSERT INTO local_care
          (id, pet_id, kind, note, weight_kg, event_at, created_at)
          VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?) RETURNING id`,
          petId, input.kind, note, weight ?? null, eventAt, createdAt))!;
        if (weight !== null) {
          await db.runAsync(`INSERT INTO local_samples (id, pet_id, metric, value, unit, source, event_at, created_at)
            VALUES (?, ?, 'weight', ?, 'kg', 'manual', ?, ?)`, row.id, petId, weight ?? null, eventAt, createdAt);
        }
      });
    }),
    listHistory: (petId: string, before?: HistoryCursor) => enqueue(async (): Promise<HistoryPage> => {
      const cursor = before ? 'AND (event_at, id) < (?, ?)' : '';
      const limit = HISTORY_PAGE_SIZE + 1;
      const parameters = before ? [petId, before.eventAt, before.id, limit] : [petId, limit];
      const rows = await db.getAllAsync<HistoryItem>(`WITH manual AS (
        SELECT id, kind, note AS text, weight_kg AS weightKg, event_at AS eventAt,
          created_at AS createdAt, 'manual' AS source
        FROM local_care WHERE pet_id = ? AND withdrawn_at IS NULL ${cursor} ORDER BY event_at DESC, id DESC LIMIT ?
      ), synthetic AS (
        SELECT id, 'weight' AS kind, '' AS text, value AS weightKg, event_at AS eventAt,
          created_at AS createdAt, source
        FROM local_samples WHERE pet_id = ? AND source = 'synthetic' ${cursor}
        ORDER BY event_at DESC, id DESC LIMIT ?
      )
      SELECT * FROM manual UNION ALL SELECT * FROM synthetic ORDER BY eventAt DESC, id DESC LIMIT ?`,
      ...parameters, ...parameters, limit);
      const items = rows.slice(0, HISTORY_PAGE_SIZE);
      const last = items.at(-1);
      return { items, next: rows.length === limit && last ? { id: last.id, eventAt: last.eventAt } : null };
    }),
    trend: (petId: string, days: 7 | 30) => enqueue(() => {
      const windows = localDays(now(), days);
      return db.getAllAsync<TrendDay>(`WITH days(day, start, end) AS (VALUES ${windows.map(() => '(?, ?, ?)').join(', ')})
        SELECT days.day AS day,
          COALESCE(AVG(CASE WHEN source = 'manual' THEN value END), AVG(value)) AS value,
          COUNT(CASE WHEN source = 'manual' THEN 1 END) AS manualCount,
          COUNT(CASE WHEN source = 'synthetic' THEN 1 END) AS syntheticCount
        FROM days LEFT JOIN local_samples AS sample
          ON sample.pet_id = ? AND sample.metric = 'weight'
          AND sample.event_at >= days.start AND sample.event_at < days.end
        GROUP BY days.day ORDER BY days.day`,
      ...windows.flatMap(({ day, start, end }) => [day, start, end]), petId);
    }),
    listFixtures: (petId: string) => enqueue(async () => (await db.getAllAsync<{ size: FixtureSize }>(
      'SELECT size FROM local_fixture_batches WHERE pet_id = ? ORDER BY size', petId,
    )).map(row => row.size)),
    loadFixture: (petId: string, size: FixtureSize) => transaction((_, at) => insertFixture(petId, size, at)),
    clearFixture: (petId: string, size: FixtureSize) => enqueue(async () => {
      await db.runAsync('DELETE FROM local_fixture_batches WHERE pet_id = ? AND id = ?', petId, fixtureBatchId(size));
    }),
  };
}

export type LocalStorage = Awaited<ReturnType<typeof createLocalStorage>>;

let opening: Promise<LocalStorage> | undefined;
export function openLocalValidation() {
  opening ??= Promise.resolve().then(async () => {
    // Include SQLite in Metro's initial bundle so first entry also works offline.
    const { openDatabaseAsync } = require('expo-sqlite') as typeof import('expo-sqlite');
    const database = await openDatabaseAsync('doogy-local-validation.db', { useNewConnection: true });
    try {
      return await createLocalStorage(database);
    } catch (error) {
      await database.closeAsync().catch(() => undefined);
      throw error;
    }
  }).catch(error => {
    opening = undefined;
    throw error;
  });
  return opening;
}
