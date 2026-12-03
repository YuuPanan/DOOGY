const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const path = require('node:path');
const { connect } = require('./helpers/local-database.cjs');
const { createLocalStorage, DEMO_ACCOUNT, LOCAL_FIXTURE_VERSION } = require('../.test-dist/local/storage.js');

test('empty file stays empty, and two pets, selected pet and manual history survive closing and reopening', async t => {
  const directory = mkdtempSync(path.join(__dirname, '../.test-dist/doogy-local-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'validation.db');
  const first = connect(file);
  let firstPet, secondPet;
  try {
    const storage = await createLocalStorage(first, () => new Date(2026, 11, 2, 12).getTime());
    assert.equal(await storage.isDemoSignedIn(), false);
    await storage.setDemoSignedIn(true);
    assert.deepEqual(await storage.listPets(), []);
    assert.equal(await storage.getSelectedPetId(), null);
    firstPet = await storage.createPet('  阿福  ');
    secondPet = await storage.createPet('小花');
    assert.notEqual(firstPet.id, secondPet.id);
    assert.equal(await storage.getSelectedPetId(), secondPet.id);
    assert.deepEqual(await storage.listFixtures(firstPet.id), []);
    await storage.saveCare(firstPet.id, { kind: 'care', text: ' 喂食 ' });
    await storage.saveCare(firstPet.id, { kind: 'weight', text: '', weightKg: 8.2 });
    await storage.saveCare(secondPet.id, { kind: 'care', text: '散步' });
    await storage.selectPet(firstPet.id);
  } finally {
    first.close();
  }
  const second = connect(file);
  try {
    const storage = await createLocalStorage(second, () => new Date(2026, 11, 2, 12).getTime());
    assert.equal(await storage.isDemoSignedIn(), true);
    await storage.setDemoSignedIn(false);
    assert.deepEqual((await storage.listPets()).map(row => row.name).sort(), ['小花', '阿福']);
    assert.equal(await storage.getSelectedPetId(), firstPet.id);
    assert.deepEqual((await storage.listHistory(firstPet.id)).items.map(row => row.text).sort(), ['', '喂食']);
    assert.deepEqual((await storage.listHistory(secondPet.id)).items.map(row => row.text), ['散步']);
    assert.equal((await storage.trend(firstPet.id, 7)).at(-1).value, 8.2);
    assert.equal((await storage.trend(secondPet.id, 30)).at(-1).value, null);
    await assert.rejects(storage.selectPet('missing'), /FOREIGN KEY/);
    assert.equal(await storage.getSelectedPetId(), firstPet.id);
  } finally {
    second.close();
  }
  const third = connect(file);
  try {
    const storage = await createLocalStorage(third);
    assert.equal(await storage.isDemoSignedIn(), false);
    await storage.setDemoSignedIn(true);
    assert.equal(await storage.getSelectedPetId(), firstPet.id);
    assert.equal((await storage.listHistory(firstPet.id)).items.length, 2);
  } finally {
    third.close();
  }
});

test('a failed trend insert rolls back its care row before concurrent history can read it', async t => {
  const database = connect();
  t.after(database.close);
  const storage = await createLocalStorage(database);
  const pet = await storage.createPet('阿福');
  await database.execAsync(`CREATE TRIGGER fail_sample BEFORE INSERT ON local_samples
    BEGIN SELECT RAISE(ABORT, 'test write failure'); END;`);
  const failed = storage.saveCare(pet.id, { kind: 'weight', text: '失败记录', weightKg: 8.2 });
  const reading = storage.listHistory(pet.id);
  await assert.rejects(failed, /test write failure/);
  assert.deepEqual((await reading).items, []);
  await assert.rejects(storage.saveCare('foreign pet', { kind: 'care', text: '隔离' }), /FOREIGN KEY/);
  await storage.saveCare(pet.id, { kind: 'care', text: "O'Hara 的复查" });
  assert.deepEqual((await storage.listHistory(pet.id)).items.map(row => row.text), ["O'Hara 的复查"]);
});

function createVersionOne(database) {
  return database.execAsync(`CREATE TABLE local_pets (id TEXT PRIMARY KEY, name TEXT, created_at INTEGER);
    CREATE TABLE local_selection (singleton INTEGER PRIMARY KEY, pet_id TEXT REFERENCES local_pets(id));
    CREATE TABLE local_care (id TEXT PRIMARY KEY, pet_id TEXT REFERENCES local_pets(id), kind TEXT,
      note TEXT, weight_kg REAL, event_at INTEGER, created_at INTEGER);
    PRAGMA user_version = 1;`);
}

test('migration from version one keeps selected pet and history and backfills weight exactly once', async t => {
  const database = connect();
  t.after(database.close);
  await createVersionOne(database);
  const at = new Date(2026, 11, 2, 9).getTime();
  await database.runAsync('INSERT INTO local_pets VALUES (?, ?, ?)', 'old', '阿福', at);
  await database.runAsync('INSERT INTO local_selection VALUES (?, ?)', 1, 'old');
  await database.runAsync('INSERT INTO local_care VALUES (?, ?, ?, ?, ?, ?, ?)', 'weight', 'old', 'weight', '旧体重', 8.5, at, at + 5000);
  await database.runAsync('INSERT INTO local_care VALUES (?, ?, ?, ?, ?, ?, ?)', 'care', 'old', 'care', '旧照护', null, at + 1, at + 5000);
  const storage = await createLocalStorage(database, () => at);
  const items = (await storage.listHistory('old')).items;
  assert.deepEqual(items.map(row => [row.id, row.text, row.eventAt, row.createdAt]), [
    ['care', '旧照护', at + 1, at + 5000], ['weight', '旧体重', at, at + 5000],
  ]);
  assert.equal(await storage.getSelectedPetId(), 'old');
  assert.equal((await storage.trend('old', 7)).at(-1).value, 8.5);
  await createLocalStorage(database, () => at);
  assert.equal((await database.getFirstAsync('SELECT COUNT(*) AS total FROM local_samples')).total, 1);
  assert.equal((await database.getFirstAsync('PRAGMA user_version')).user_version, 4);
});

test('version two cache belongs to the fixed demo account and survives explicit sign-in and sign-out', async t => {
  const database = connect();
  t.after(database.close);
  await createVersionOne(database);
  await database.execAsync(`CREATE TABLE local_fixture_batches (pet_id TEXT REFERENCES local_pets(id), id TEXT,
      size INTEGER, PRIMARY KEY(pet_id, id));
    CREATE TABLE local_samples (id TEXT PRIMARY KEY, pet_id TEXT REFERENCES local_pets(id), metric TEXT,
      value REAL, unit TEXT, source TEXT, fixture_batch_id TEXT, event_at INTEGER, created_at INTEGER,
      FOREIGN KEY(pet_id, fixture_batch_id) REFERENCES local_fixture_batches(pet_id, id) ON DELETE CASCADE);
    INSERT INTO local_pets VALUES ('first', '阿福', 10), ('second', '小花', 20);
    INSERT INTO local_selection VALUES (1, 'second');
    INSERT INTO local_care VALUES ('measurement', 'second', 'weight', '称重', 8.5, 30, 31);
    INSERT INTO local_fixture_batches VALUES ('second', 'weight-v1-1000', 1000);
    INSERT INTO local_samples VALUES ('measurement', 'second', 'weight', 8.5, 'kg', 'manual', NULL, 30, 31),
      ('example', 'second', 'weight', 9, 'kg', 'synthetic', 'weight-v1-1000', 25, 26);
    PRAGMA user_version = 2;`);
  const storage = await createLocalStorage(database, () => 100);
  assert.deepEqual(DEMO_ACCOUNT, { id: 'local-demo', name: 'Pawch 演示账号', email: 'demo@pawch.example' });
  assert.equal(await storage.isDemoSignedIn(), false);
  await storage.setDemoSignedIn(true);
  await storage.setDemoSignedIn(false);
  const reopened = await createLocalStorage(database, () => 100);
  assert.equal(await reopened.isDemoSignedIn(), false);
  await reopened.setDemoSignedIn(true);
  assert.deepEqual((await reopened.listPets()).map(p => [p.id, p.name, p.createdAt]),
    [['first', '阿福', 10], ['second', '小花', 20]]);
  assert.equal(await reopened.getSelectedPetId(), 'second');
  assert.deepEqual(await reopened.listFixtures('second'), [1000]);
  assert.deepEqual((await reopened.listHistory('second')).items.map(i => [i.id, i.text, i.source, i.eventAt, i.createdAt]),
    [['measurement', '称重', 'manual', 30, 31], ['example', '', 'synthetic', 25, 26]]);
  const day = (await reopened.trend('second', 7)).at(-1);
  assert.deepEqual([day.value, day.manualCount, day.syntheticCount], [8.5, 1, 1]);
  assert.equal((await database.getFirstAsync('PRAGMA user_version')).user_version, 4);
});

test('trend uses local calendar days through DST and preserves a measured zero and missing independently', async t => {
  const originalZone = process.env.TZ;
  process.env.TZ = 'America/New_York';
  t.after(() => {
    if (originalZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalZone;
  });
  const database = connect();
  t.after(database.close);
  const now = Date.parse('2026-03-09T16:00:00Z');
  const storage = await createLocalStorage(database, () => now);
  const pet = await storage.createPet('切换夏令时');
  for (const [eventAt, weightKg] of [
    ['2026-03-08T04:59:59.999Z', 8], ['2026-03-08T05:00:00.000Z', 0], ['2026-03-09T03:59:59.999Z', 0],
    ['2026-03-09T04:00:00.000Z', 9],
  ]) await storage.saveCare(pet.id, { kind: 'weight', text: '', weightKg, eventAt: Date.parse(eventAt) });
  const trend = await storage.trend(pet.id, 7);
  assert.equal(trend.length, 7);
  assert.deepEqual(trend.slice(-4).map(({ day, value, manualCount }) => [day, value, manualCount]), [
    ['2026-03-06', null, 0], ['2026-03-07', 8, 1], ['2026-03-08', 0, 2], ['2026-03-09', 9, 1],
  ]);
});

test('versioned 1,000 and 10,000 fixtures are deterministic, page without duplicates and clear by pet and batch', async t => {
  const database = connect();
  t.after(database.close);
  let current = new Date(2026, 11, 2, 12).getTime();
  const storage = await createLocalStorage(database, () => current);
  const pet = await storage.createPet('阿福');
  const other = await storage.createPet('小花');
  assert.equal(LOCAL_FIXTURE_VERSION, 'weight-v1');
  await storage.loadFixture(pet.id, 1000);
  await storage.loadFixture(pet.id, 10000);
  await storage.loadFixture(other.id, 1000);
  const first = await storage.listHistory(pet.id);
  const next = await storage.listHistory(pet.id, first.next);
  assert.equal(first.items.length, 20);
  assert.equal(next.items.length, 20);
  assert.equal(new Set([...first.items, ...next.items].map(item => item.id)).size, 40);
  assert.ok(first.items.every(item => item.source === 'synthetic'));
  const columns = await database.getFirstAsync(`SELECT value, fixture_batch_id AS batch FROM local_samples WHERE id = ?`,
    `${pet.id}:weight-v1-10000:9999`);
  assert.equal(columns.value, 8.596);
  assert.equal(columns.batch, 'weight-v1-10000');
  const trend = await storage.trend(pet.id, 30);
  assert.equal(trend.length, 30);
  assert.equal(trend.reduce((sum, row) => sum + row.syntheticCount, 0), 11000);
  assert.equal(trend.at(-1).syntheticCount, 366);
  assert.equal((await storage.trend(pet.id, 7)).reduce((sum, row) => sum + row.syntheticCount, 0), 2562);
  assert.deepEqual(await storage.listFixtures(pet.id), [1000, 10000]);

  const originally = current;
  current = new Date(2026, 11, 3, 12).getTime();
  await Promise.all([storage.loadFixture(pet.id, 10000), storage.loadFixture(pet.id, 1000)]);
  assert.deepEqual(await storage.listHistory(pet.id), first);
  current = originally;
  await storage.saveCare(pet.id, { kind: 'weight', text: '手工留存', weightKg: 0 });
  assert.equal((await storage.trend(pet.id, 7)).at(-1).value, 0);
  await storage.clearFixture(pet.id, 10000);
  assert.deepEqual(await storage.listFixtures(pet.id), [1000]);
  assert.deepEqual(await storage.listFixtures(other.id), [1000]);
  assert.equal((await storage.trend(pet.id, 30)).reduce((sum, row) => sum + row.syntheticCount, 0), 1000);
  await storage.clearFixture(pet.id, 1000);
  assert.deepEqual((await storage.listHistory(pet.id)).items.map(row => [row.text, row.weightKg]), [['手工留存', 0]]);
  assert.equal((await storage.trend(other.id, 30)).reduce((sum, row) => sum + row.syntheticCount, 0), 1000);
  assert.equal((await database.getFirstAsync('SELECT COUNT(*) AS total FROM local_samples')).total, 1001);
});
