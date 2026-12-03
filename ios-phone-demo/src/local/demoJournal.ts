import { ApiError } from '../lib/client';
import { DEMO_ACCOUNT, type LocalStorage } from './storage';
import { demoLibrary } from './demoLibrary';

type Row = Record<string, any>;
const progressKey = 'learning-progress';
const recordsKey = (petId: string) => 'behavior-records/' + petId;

export async function learningProgress(repo: LocalStorage): Promise<Row> {
  return await repo.readDemoSetting(progressKey) ?? {};
}
export async function saveProgress(repo: LocalStorage, id: string, body: Row) {
  const lesson = demoLibrary.find(row => row.id === id && row.kind === 'lesson');
  if (!lesson) throw new ApiError(404, 'CONTENT_NOT_FOUND', '未找到本机示例课程。');
  if (body.content_version !== lesson.content_version) throw new ApiError(409, 'CONTENT_VERSION_CHANGED', '课程版本已变化，请重新读取。');
  const steps = body.completed_step_ids;
  if (!Array.isArray(steps) || new Set(steps).size !== steps.length || typeof body.learned !== 'boolean'
    || !steps.every(id => lesson.lesson?.steps.some(item => item.id === id))) throw new Error('课程进度或步骤无效。');
  const saved = await repo.updateDemoSetting(progressKey, previous => {
    const old = previous?.[id], version = old?.version ?? 0;
    if (body.expected_version !== version) throw new ApiError(409, 'VERSION_CONFLICT', '学习进度已更新，请重新读取。');
    const at = new Date().toISOString();
    return { ...previous, [id]: { content_id: id, content_version: lesson.content_version, version: version + 1,
      completed_step_ids: [...steps], learned: body.learned, learned_at: body.learned ? old?.learned_at ?? at : null, updated_at: at } };
  });
  return saved[id];
}

export async function writtenRecords(repo: LocalStorage, petId: string): Promise<Row[]> {
  return (await repo.readDemoSetting(recordsKey(petId)))?.items ?? [];
}
export async function saveWrittenRecord(repo: LocalStorage, petId: string, body: Row) {
  if (body.media_id != null) throw new Error('本机书面观察不能关联已上传媒体。');
  const labels: unknown = body.labels ?? [], notes: unknown = body.notes ?? '';
  if (!Array.isArray(labels) || labels.length > 10 || !labels.every(label => typeof label === 'string' && label.trim().length > 0 && label.trim().length <= 100)
    || typeof notes !== 'string' || notes.length > 4000) throw new Error('请检查观察标签及正文长度。');
  const tags = labels.map(label => label.trim());
  if (new Set(tags).size !== tags.length) throw new Error('标签不能重复。');
  const start = Date.parse(body.start_at), end = Date.parse(body.end_at), at = Date.now();
  if (![body.start_at, body.end_at].every(value => typeof value === 'string' && /(Z|[+-]\d\d:\d\d)$/i.test(value)) ||
    !Number.isFinite(start) || !Number.isFinite(end) || start >= end || end > at || end - start > 31 * 86400000) throw new Error('请检查观察的起止时间与时区。');
  const saved = await repo.updateDemoSetting(recordsKey(petId), previous => {
    const items: Row[] = previous?.items ?? [];
    return { items: [{ id: 'local-observation-' + petId + '-' + (items.length + 1), pet_id: petId, media_id: null,
      start_at: new Date(start).toISOString(), end_at: new Date(end).toISOString(), created_at: new Date(at).toISOString(),
      created_by: DEMO_ACCOUNT.id, source: 'owner_annotation', labels: tags, notes }, ...items] };
  });
  return saved.items[0] as Row;
}
