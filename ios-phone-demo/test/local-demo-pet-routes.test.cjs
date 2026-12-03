const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const path = require('node:path');
const { connect } = require('./helpers/local-database.cjs');
const { screenModule } = require('./helpers/render-screen.cjs');
const { createLocalStorage, DEMO_PET_ID } = require('../.test-dist/local/storage.js');
const { demoPetRoutes, DEMO_HOUSEHOLD_ID } = screenModule('src/local/demoPetRoutes.ts', null);
const at = Date.parse('2026-06-20T12:00:00Z');
function routes(repo) {
  return (method, endpoint, body, key) => {
    const [path, search] = endpoint.split('?');
    return demoPetRoutes(repo, method, path, new URLSearchParams(search), body, key);
  };
}

test('adding the demo to a legacy cache preserves the selected pet, notes, weight, and fixture dates; retry does not reset Baku', async t => {
  const db = connect();
  t.after(db.close);
  const repo = await createLocalStorage(db, () => at), request = routes(repo);
  const pet = await repo.createPet('先前的宠物');
  await repo.saveCare(pet.id, { kind: 'care', text: '旧的护理笔记', eventAt: at - 90000000 });
  await repo.saveCare(pet.id, { kind: 'weight', text: '旧的称重', weightKg: 8.2, eventAt: at });
  await Promise.all([repo.ensureDemoPet(), repo.ensureDemoPet()]);
  assert.equal(await repo.getSelectedPetId(), pet.id);
  const listed = (await request('GET', '/pets')).items;
  assert.equal(listed.length, 2);
  assert.equal(listed.find(item => item.id === pet.id).weight_kg, 8.2);
  const old = '/pets/' + pet.id;
  const notes = (await request('GET', old + '/care-records?type=note')).items;
  assert.deepEqual(notes.map(row => row.value.text), ['旧的护理笔记']);
  assert.equal((await request('GET', '/care-records/' + notes[0].id)).recorded_at, new Date(at-90000000).toISOString());
  assert.equal((await request('GET', old + '/overview')).device, null);
  assert.deepEqual((await request('GET', old + '/health-observations')).items, []);
  assert.deepEqual(await repo.listFixtures(pet.id), []);
  const demo = '/pets/' + DEMO_PET_ID, overview = await request('GET', demo + '/overview');
  assert.ok(overview.care_records.some(row => row.type === 'note' && row.value.text.includes('Demo')));
  const nutrition = await request('GET', demo + '/nutrition/daily');
  assert.equal(nutrition.known_kcal, 198);
  assert.equal(nutrition.target_kcal, 450);
  const summary = await request('GET', demo + '/trends?metric=weight_kg&from=2026-05-22&to=2026-06-21&limit=30');
  assert.equal(summary.items.length, 30);
  assert.equal(summary.items.reduce((count, row) => count + row.synthetic_count, 0), 1000);
  assert.ok(summary.items.every(row => row.sources.join() === 'synthetic'));
  await request('PATCH', demo, { name: '我的 Baku' });
  await repo.ensureDemoPet();
  assert.equal((await request('GET', demo)).name, '我的 Baku');
  assert.equal((await request('GET', '/pets')).items.length, 2);
});

test('profile, note, weight and meal edits use the original read paths and persist across SQLite reopen and request replay', async t => {
  const directory = mkdtempSync(path.join(__dirname, '../.test-dist/pawch-original-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'offline.db'), first = connect(file);
  let request, pet, note, weight, meal;
  const recordAt = new Date(at).toISOString();
  try {
    const repo = await createLocalStorage(first, () => at);
    request = routes(repo);
    const body = { household_id: DEMO_HOUSEHOLD_ID, name: 'Mika', species: 'cat', timezone: 'America/New_York', weight_kg: 3.5 };
    await assert.rejects(request('POST', '/pets', { ...body, weight_kg: -1 }), /体重/);
    assert.equal((await request('GET', '/pets')).items.length, 0);
    pet = await request('POST', '/pets', body, 'create');
    assert.equal(pet.species, 'cat');
    assert.equal((await request('POST', '/pets', body, 'create')).id, pet.id);
    assert.equal((await request('PATCH', '/pets/' + pet.id, { name: 'Mika Li' })).name, 'Mika Li');
    note = { pet_id: pet.id, type: 'note', value: { text: 'After lunch: resting.' }, recorded_at: recordAt };
    weight = { pet_id: pet.id, type: 'weight', value: { weight: 8, unit: 'lb' }, recorded_at: new Date(at + 3600000).toISOString() };
    const [firstNote, repeatedNote] = await Promise.all([request('POST', '/care-records', note, 'note-1'), request('POST', '/care-records', note, 'note-1')]);
    assert.equal(firstNote.id, repeatedNote.id);
    await assert.rejects(request('POST', '/care-records', { ...note, value: { text: 'changed' } }, 'note-1'), /不同的输入/);
    const savedWeight = await request('POST', '/care-records', weight, 'weight-1');
    assert.equal((await request('GET', '/care-records/' + savedWeight.id)).value.weight_kg, 8 * 0.45359237);
    meal = await request('POST', '/care-records', { pet_id: pet.id, type: 'feeding', recorded_at: recordAt,
      value: { schema_version: 'feeding-v1', food_name: 'Pouch', category: 'wet', amount: 75, unit: 'g', meal_type: 'meal', label_energy: null } }, 'meal-1');
    const petPath = '/pets/' + pet.id;
    const before = await request('GET', petPath + '/nutrition/daily');
    assert.equal(before.known_kcal, null);
    assert.equal(before.unknown_energy_count, 1);
    await request('PATCH', '/care-records/' + meal.id, { value: { ...meal.value, label_energy: { source: 'Package', kcal: 0, per_amount: 100, unit: 'g' } } }, 'meal-edit');
    assert.equal((await request('GET', petPath + '/nutrition/daily')).known_kcal, 0);
    assert.equal((await request('GET', '/care-records/' + meal.id + '/history')).revisions[0].record.value.label_energy, null);
    await request('POST', '/care-records/' + meal.id + '/withdraw', { reason: 'Duplicate' }, 'withdraw');
    assert.equal((await request('GET', petPath + '/nutrition/daily')).record_count, 0);
    const checkIn = { expected_version: 0, values: { appetite: 'ate normally' } };
    const bodyAt = petPath + '/body-check-ins?date=2026-06-20&timezone=America%2FNew_York';
    const results = await Promise.allSettled([request('PUT', bodyAt, checkIn, 'first'), request('PUT', bodyAt, checkIn, 'conflicting')]);
    assert.deepEqual(results.map(r => r.status), ['fulfilled', 'rejected']);
    assert.equal((await request('PUT', bodyAt, checkIn, 'first')).version, 1);
    const goals = { effective_date: '2026-06-20', expected_version: 0, targets: { active_minutes: 20, steps: null, intake_kcal: 200 } };
    await request('PUT', petPath + '/goals', goals, 'goal-1');
    assert.equal((await request('GET', petPath + '/goals?date=2026-06-22')).goals.targets.intake_kcal, 200);
    assert.equal((await request('GET', petPath + '/goals?date=2026-06-22')).effective_date_version, 0);
  } finally { first.close(); }
  const second = connect(file);
  try {
    const repo = await createLocalStorage(second, () => at);
    request = routes(repo);
    const petPath = '/pets/' + pet.id, noteRow = await request('POST', '/care-records', note, 'note-1');
    assert.equal((await request('GET', petPath + '/care-records?type=note')).items.length, 1);
    assert.equal((await request('GET', petPath + '/overview')).care_records.find(row => row.id === noteRow.id).value.text, note.value.text);
    assert.equal((await request('GET', petPath)).weight_kg, 8 * 0.45359237);
    const lastWeight = await request('POST', '/care-records', weight, 'weight-1');
    await request('POST', '/care-records/' + lastWeight.id + '/withdraw', { reason: 'Same weigh-in' });
    assert.equal((await request('GET', petPath)).weight_kg, 3.5);
    const trend = await request('GET', petPath + '/trends?from=2026-06-20&to=2026-06-21&timezone=America%2FNew_York&metric=weight_kg');
    assert.deepEqual(trend.items.map(row => [row.value, row.manual_count, row.synthetic_count]), [[3.5, 1, 0]]);
    assert.equal((await request('GET', petPath + '/care-records?type=feeding&status=withdrawn')).items[0].id, meal.id);
    assert.equal((await request('GET', petPath + '/body-check-ins')).values.appetite, 'ate normally');
  } finally { second.close(); }
});
