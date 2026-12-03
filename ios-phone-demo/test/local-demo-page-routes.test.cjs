const { test } = require('node:test');
const assert = require('node:assert/strict');
const { React, screenModule, render, change } = require('./helpers/render-screen.cjs');
const { DatabaseSync } = require('node:sqlite');

const { demoPageRoutes, demoSafetyOverview, demoDayActivity } = screenModule('src/local/demoPageRoutes.ts', null);
const sampleId = 'local-demo-baku';
function setup() {
  const at = Date.now();
  let selected = sampleId;
  const settings = new Map();
  const repo = {
    listPets: async () => [{ id: sampleId, createdAt: at }, { id: 'manual-pet', createdAt: at }],
    getSelectedPetId: async () => selected,
    readDemoSetting: async key => settings.get(key) ?? null,
    updateDemoSetting: async (key, update) => {
      const saved = update(settings.get(key) ?? null);
      settings.set(key, saved);
      return saved;
    },
  };
  const read = async (url, method = 'GET', body = {}) => {
    const [path, query] = url.split('?');
    return demoPageRoutes(repo, method, path, new URLSearchParams(query), body);
  };
  return { at, read, select: id => { selected = id; } };
}

test('Safety, Understand and Ask AI list links reread the same scoped cached records', async () => {
  const { read, at, select } = setup();
  const root = '/pets/' + sampleId;
  const overview = demoSafetyOverview(sampleId, at);
  assert.deepEqual(await read(root + '/location/latest'), overview.location);
  assert.equal(overview.location.usable_for_tracking, false);
  assert.equal((await read(root + '/geofences')).items[0].geometry.radius_m, 120);
  const events = await read(root + '/safety-events?limit=1');
  const next = await read(root + '/safety-events?limit=1&cursor=' + events.next_cursor);
  const exit = next.items[0];
  assert.equal(exit.type, 'geofence.exited');
  assert.deepEqual(await read('/safety-events/' + exit.id), exit);
  const records = await read(root + '/behavior-records');
  const observation = await read('/behavior-records/' + records.items[0].id);
  assert.equal(observation.media_id, null);
  assert.match(observation.notes, /bicycle/);
  const task = (await read(root + '/interpretations')).items[0];
  assert.equal((await read('/interpretations/' + task.id)).behavior_record_id, observation.id);
  const thread = (await read(root + '/assistant-conversations')).items[0];
  const answer = (await read('/assistant-conversations/' + thread.id + '/messages')).items[0];
  assert.equal((await read('/assistant-messages/' + answer.id)).context.behavior_record_id, observation.id);
  assert.equal(answer.execution_source, 'offline_demo');
  assert.deepEqual((await read(root + '/media')).items, []);
  const outside = new Date(at + 86400000).toISOString();
  assert.deepEqual((await read(root + '/behavior-records?from=' + outside)).items, []);
  select('manual-pet');
  assert.equal(await read('/assistant-messages/' + answer.id), undefined);
  assert.equal(await read('/behavior-records/' + observation.id), undefined);
  assert.equal(await read('/pets/manual-pet/location/latest'), null);
  assert.deepEqual((await read('/pets/manual-pet/assistant-conversations')).items, []);
  await assert.rejects(read('/pets/manual-pet/assistant-conversations', 'POST'), /在线服务/);
  assert.equal(await read('/safety-events/' + exit.id + '/ack', 'POST'), undefined);
});

test('demo exercise, library and journal filters preserve natural days and content versions', async () => {
  const { read } = setup();
  const day = demoDayActivity(sampleId, '2026-03-08', 'America/New_York');
  assert.equal(Date.parse(day.period_end) - Date.parse(day.period_start), 23 * 3600000);
  assert.ok(day.active_minutes > 0);
  const week = await read('/pets/' + sampleId + '/activity/weekly?timezone=America/New_York&date=2026-03-08');
  assert.deepEqual(week.days.at(-1), day);
  assert.equal(week.days.length, 7);
  assert.equal(demoDayActivity('manual-pet', day.local_date, day.timezone).active_minutes, null);
  const lesson = (await read('/lessons?limit=1')).items[0];
  assert.match((await read('/content/' + lesson.id + '?version=1')).body, /Baku/);
  assert.equal(await read('/content/' + lesson.id + '?version=999'), undefined);
  for (const [kind, category] of [['tip', 'behavior'], ['plan', 'exercise'], ['guidance', 'nutrition'], ['guidance', 'health']]) {
    const row = (await read('/content?kind=' + kind + '&category=' + category)).items[0];
    assert.match(row.title, /Demo/);
    assert.ok((await read('/content/' + row.id)).sources.length);
  }
  assert.deepEqual((await read('/content?q=unknown-term')).items, []);
  assert.equal((await read('/learning-progress')).counts.available_count, 2);
});

test('original Learn and Ask AI controls display the packaged lesson and cached conversation', async () => {
  const { read } = setup();
  const pet = { id: sampleId, name: 'Baku', effective_timezone: 'UTC', household_id: 'local-household' };
  const state = { pet, user: { id: 'local-demo' }, api: { baseUrl: 'local-demo', get: read, put: (url, body) => read(url, 'PUT', body) } };
  const { PawchLearnScreen } = screenModule('src/pawch/LearnFlow.tsx', state, {
    './assets': { Asset: props => React.createElement('StaticAsset', props) },
  });
  const visits = [];
  const navigation = { addListener() {}, navigate: (...args) => visits.push(args), push: (...args) => visits.push(args) };
  const press = (tree, label) => change(() => tree.root.findByProps({ accessibilityLabel: label }).props.onPress());
  const lesson = await render(PawchLearnScreen, { screenId: '48', navigation });
  try {
    assert.match(JSON.stringify(lesson.toJSON()), /Read a moment in context/);
    await press(lesson, 'Start today’s lesson');
    assert.equal(visits.at(-1)[1].contentId, 'demo-lesson-field-notes');
  } finally { await change(() => lesson.unmount()); }
  const article = await render(PawchLearnScreen, { screenId: '49', route: { params: visits.at(-1)[1] }, navigation });
  try {
    assert.match(JSON.stringify(article.toJSON()), /Describe the setting/);
    await change(() => article.root.findByProps({ accessibilityLabel: 'Complete step: Describe the setting' }).props.onValueChange(true));
    await press(article, 'Save my learning progress');
    assert.deepEqual((await read('/content/demo-lesson-field-notes')).progress.completed_step_ids, ['setting']);
  }
  finally { await change(() => article.unmount()); }
  const chat = await render(PawchLearnScreen, { screenId: '51', navigation });
  try {
    await press(chat, 'Context & conversations');
    await press(chat, 'Choose a conversation');
    await press(chat, 'Demo · What happened on the garden walk?');
    assert.match(JSON.stringify(chat.toJSON()), /Baku paused at a gate/);
    assert.match(JSON.stringify(chat.toJSON()), /SYNTHETIC FIXED DEMO/);
    await press(chat, 'Read this message');
  } finally { await change(() => chat.unmount()); }
});

test('writing and reopening a local behavior note and learning progress uses SQLite, rejects stale progress and separates pets', async () => {
  const { createLocalStorage } = screenModule('src/local/storage.ts', null);
  const db = new DatabaseSync(':memory:');
  const database = {
    execAsync: async sql => db.exec(sql), runAsync: async (sql, ...params) => db.prepare(sql).run(...params),
    getFirstAsync: async (sql, ...params) => db.prepare(sql).get(...params) ?? null,
    getAllAsync: async (sql, ...params) => db.prepare(sql).all(...params),
    withTransactionAsync: async work => {
      db.exec('BEGIN');
      try { await work(); db.exec('COMMIT'); } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
  };
  try {
    let repo = await createLocalStorage(database);
    await repo.ensureDemoPet();
    const own = await repo.createPet('Felix');
    const api = (method, path, body) => demoPageRoutes(repo, method, path, new URLSearchParams(), body);
    const note = { labels: ['walk'], start_at: '2025-05-01T01:00:00Z', end_at: '2025-05-01T01:03:00Z', notes: 'Walked by the pond.', media_id: null };
    const saved = await api('POST', '/pets/' + own.id + '/behavior-records', note);
    const progress = { expected_version: 0, content_version: 1, learned: true, completed_step_ids: ['setting', 'sequence'] };
    await api('PUT', '/lessons/demo-lesson-field-notes/progress', progress);
    await assert.rejects(api('PUT', '/lessons/demo-lesson-field-notes/progress', progress), error => error.status === 409);
    await assert.rejects(api('POST', '/pets/' + own.id + '/behavior-records', { ...note, end_at: note.start_at }), /时间/);
    repo = await createLocalStorage(database);
    assert.equal((await api('GET', '/behavior-records/' + saved.id)).notes, note.notes);
    assert.deepEqual((await api('GET', '/pets/' + own.id + '/behavior-records')).items.map(row => row.id), [saved.id]);
    assert.equal((await api('GET', '/learning-progress')).counts.learned_count, 1);
    assert.equal((await api('GET', '/content/demo-lesson-field-notes')).progress.version, 1);
    await repo.selectPet(sampleId);
    assert.equal(await api('GET', '/behavior-records/' + saved.id), undefined);
  } finally { db.close(); }
});

test('original Safety and Understand screens open seeded details and reread an explicitly saved local observation', async () => {
  const { read, at } = setup();
  const pet = { id: sampleId, name: 'Baku', effective_timezone: 'UTC', household_id: 'local-household' };
  const state = {
    pet, user: { id: 'local-demo' }, households: [{ id: pet.household_id, role: 'owner' }],
    api: {
      baseUrl: 'local-demo', get: path => path.endsWith('/overview') ? Promise.resolve({ pet, ...demoSafetyOverview(pet.id, at) }) : read(path),
      post: (path, body) => read(path, 'POST', body),
    },
  };
  let params;
  const navigation = { addListener: () => () => {}, push: (_, next) => { params = next; }, navigate: (_, next) => { params = next; } };
  const mocks = { './assets': { Asset: props => React.createElement('StaticAsset', props) }, '../ui/MediaCapture': { MediaCapture: () => null } };
  const { PawchSafetyScreen } = screenModule('src/pawch/SafetyFlow.tsx', state, mocks);
  const { PawchBehaviorScreen } = screenModule('src/pawch/BehaviorFlow.tsx', state, mocks);
  const press = (tree, label) => change(() => tree.root.findByProps({ accessibilityLabel: label }).props.onPress());
  async function visit(Screen, id, action) {
    const tree = await render(Screen, { screenId: id, route: { params }, navigation });
    try { await action(tree); } finally { await change(() => tree.unmount()); }
  }
  await visit(PawchSafetyScreen, '28', tree => press(tree, 'Safety history'));
  await visit(PawchSafetyScreen, params.screenId, tree => press(tree, 'Outside home zone'));
  await visit(PawchSafetyScreen, params.screenId, async tree => {
    await press(tree, 'Review event evidence & acknowledgement');
    assert.match(JSON.stringify(tree.toJSON()), /walk across the garden boundary/);
  });
  await visit(PawchBehaviorScreen, '42', tree => press(tree, 'Today’s behavior'));
  await visit(PawchBehaviorScreen, params.screenId, async tree => {
    await press(tree, 'Demo · sniff walk · pause at the gate');
    assert.match(JSON.stringify(tree.toJSON()), /passing bicycle/);
    await press(tree, 'Write an observation');
    await change(() => tree.root.findByProps({ accessibilityLabel: 'Context and observations' }).props.onChangeText('Noted by the person testing.'));
    await press(tree, 'Save observation');
  });
  assert.match(params.recordId, /^local-observation-/);
  await visit(PawchBehaviorScreen, params.screenId, tree => assert.match(JSON.stringify(tree.toJSON()), /Noted by the person testing/));
});
