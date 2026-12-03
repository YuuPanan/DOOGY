import { ApiClient, ApiError, type RequestOptions } from '../lib/client';
import type { Row } from '../types';
import { DEMO_ACCOUNT, DEMO_PET_ID, type LocalStorage } from './storage';
import { DEMO_HOUSEHOLD_ID, DEMO_TIMEZONE, demoPetRoutes } from './demoPetRoutes';
import { demoCollar, demoPageRoutes } from './demoPageRoutes';

const household = { id: DEMO_HOUSEHOLD_ID, name: 'Pawch 演示家庭', timezone: DEMO_TIMEZONE, role: 'owner' };
const profile = { id: DEMO_ACCOUNT.id, email: DEMO_ACCOUNT.email, display_name: DEMO_ACCOUNT.name, profile_version: 0, consent: null };
const preferences = { geofence: true, battery: true, offline: true, location: true };

function unavailable(): never {
  throw new ApiError(501, 'LOCAL_DEMO_UNAVAILABLE', '本机演示未提供此操作。需要在线服务时，请退出演示并使用其他账号。');
}
function checkVersion(expected: unknown, current: number) {
  if (expected !== current) throw new ApiError(409, 'VERSION_CONFLICT', '本机记录已更新，请重新读取后再保存。');
}

async function onboarding(repo: LocalStorage) {
  const saved = await repo.readDemoSetting('onboarding');
  if (saved) return saved;
  const petId = await repo.getSelectedPetId();
  const guide = { pet_id: petId, collar_choice: petId ? 'skipped' : null, completed_at: petId ? new Date().toISOString() : null,
    next_step: petId ? 'done' : 'create_or_select_pet', binding: null, version: 0 };
  return petId ? repo.updateDemoSetting('onboarding', previous => previous ?? guide) : guide;
}

async function accountRoutes(repo: LocalStorage, method: string, path: string, query: URLSearchParams, body: Row) {
  if (path === '/auth/me') {
    if (method === 'GET') return (await repo.readDemoSetting('profile')) ?? profile;
    if (method === 'PATCH') return repo.updateDemoSetting('profile', previous => {
      const current = previous ?? profile;
      checkVersion(body.expected_version, current.profile_version);
      return { ...current, display_name: body.display_name === undefined ? current.display_name : body.display_name,
        consent: body.consent ? { terms_version: body.consent.terms_version, privacy_version: body.consent.privacy_version,
          source: 'local_demo', accepted_at: new Date().toISOString() } : current.consent,
        profile_version: current.profile_version + 1 };
    });
  }
  if (path === '/auth/onboarding') {
    if (method === 'GET') return onboarding(repo);
    if (method === 'PATCH') {
      const guide = await onboarding(repo);
      const petId = body.pet_id ?? guide.pet_id;
      if (!(await repo.listPets()).some(pet => pet.id === petId)) throw new Error('请先选择本机宠物。');
      return repo.updateDemoSetting('onboarding', previous => {
        const current = previous ?? guide;
        checkVersion(body.expected_version, current.version);
        const switched = petId !== current.pet_id;
        const choice = body.collar_choice === undefined ? (switched ? null : current.collar_choice) : body.collar_choice;
        if (choice === 'completed' || (body.completed && choice !== 'skipped')) throw new Error('演示账号可以跳过项圈后完成引导。');
        const completed = body.completed ? new Date().toISOString() : (switched || body.completed === false || !choice) ? null : current.completed_at;
        return { ...current, pet_id: petId, collar_choice: choice, completed_at: completed,
          next_step: completed ? 'done' : choice === 'skipped' ? 'finish' : 'connect_collar', version: current.version + 1 };
      });
    }
  }
  if (path === '/notification-preferences') {
    if (method === 'GET') return (await repo.readDemoSetting('notification-preferences')) ?? preferences;
    if (method === 'PATCH') return repo.updateDemoSetting('notification-preferences', previous => {
      const next = { ...preferences, ...previous };
      for (const field of Object.keys(preferences) as (keyof typeof preferences)[]) {
        if (typeof body[field] === 'boolean') next[field] = body[field];
      }
      return next;
    });
  }
  if (method !== 'GET') return;
  if (path === '/health') return { status: 'ok', mode: 'offline', database: 'local SQLite', demo: true };
  if (path === '/households') return { items: [household] };
  if (path === `/households/${household.id}/members`) return { items: [{ user_id: DEMO_ACCOUNT.id, email: DEMO_ACCOUNT.email, role: household.role }] };
  if (path === '/devices' || path === `/households/${household.id}/operations`) {
    const sample = (await repo.listPets()).find(pet => pet.id === DEMO_PET_ID);
    const collar = sample && demoCollar(sample.id, sample.createdAt);
    const devices = sample && collar ? [{ ...collar, device_id: collar.id,
      pet_id: sample.id, pet_name: sample.name, binding_status: 'bound', source: 'local_demo' }] : [];
    if (path === '/devices') return { items: devices, next_cursor: null };
    const hours = Number(query.get('hours') ?? 24), at = Date.now();
    if (!Number.isInteger(hours) || hours < 1 || hours > 168) throw new Error('请选择 1 到 168 小时的范围。');
    return { household_id: household.id, mode: 'local_demo', generated_at: new Date(at).toISOString(),
      window: { from: new Date(at - hours * 3600000).toISOString(), to: new Date(at).toISOString(), hours }, devices,
      totals: { devices: devices.length, online: 0, offline: devices.length, low_battery: 0 },
      telemetry: { source: '本机仅保存演示快照' } };
  }
  if (path === `/households/${household.id}/retention`) return { household_id: household.id, enabled: false,
    telemetry_days: 90, activity_days: 365, safety_days: 365, updated_at: null, last_run_at: null, source: 'local_demo' };
  if (path === '/notifications' || path === '/support/tickets') return { items: [], next_cursor: null };
}

export class DemoApi extends ApiClient {
  constructor(private repository: LocalStorage) {
    // Even inherited client methods have no credentials, network transport, or shared native export cache.
    super('https://local-demo.invalid', { read: async () => null, write: async () => {} }, undefined, async () => unavailable());
    this.accessToken = DEMO_ACCOUNT.id;
  }
  override async request<T = any>(endpoint: string, options: RequestOptions = {}): Promise<T> {
    const epoch = this.sessionEpoch;
    this.requireEpoch(epoch);
    if (options.responseType === 'response') unavailable();
    if (!endpoint.startsWith('/') || endpoint.startsWith('//')) unavailable();
    const [rawPath, search = ''] = endpoint.split('?');
    const path = rawPath.replace(/^\/api\/v1\//, '/');
    const method = options.method?.toUpperCase() ?? 'GET', query = new URLSearchParams(search);
    let response = await accountRoutes(this.repository, method, path, query, options.body ?? {});
    if (response === undefined) response = await demoPetRoutes(this.repository, method, path, query, options.body, options.key);
    if (response === undefined) response = await demoPageRoutes(this.repository, method, path, query, options.body);
    this.requireEpoch(epoch);
    if (response === undefined) unavailable();
    return response as T;
  }
  override url(_path: string): never { return unavailable(); }
  override async upload(..._args: Parameters<ApiClient['upload']>): Promise<never> { return unavailable(); }
  async download(_path: string, _filename: string): Promise<never> { return unavailable(); }
  async exportAccount(): Promise<never> { return unavailable(); }
  override async logout() { await this.clear(); }
}
