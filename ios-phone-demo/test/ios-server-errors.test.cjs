const test = require('node:test');
const assert = require('node:assert/strict');
const { screenModule } = require('./helpers/render-screen.cjs');

function clientFor(platform, status, body) {
  const overrides = platform === 'ios' ? { './serverErrorMessage': screenModule('src/lib/serverErrorMessage.ios.ts', null) } : {};
  const { ApiClient } = screenModule('src/lib/client.ts', null, overrides, platform);
  return new ApiClient('https://example.invalid', {}, undefined, async () => Response.json(body, { status }));
}

test('iOS translates server failures by code and keeps the status, request ID and validation details', async () => {
  const body = { code: 'ATTACHMENT_TOO_LARGE', message: '附件最多为5MiB', request_id: 'request-42' };
  await assert.rejects(clientFor('ios', 413, body).get('/health'), {
    message: 'Attachments must be 5 MiB or smaller. (ATTACHMENT_TOO_LARGE)',
    code: 'ATTACHMENT_TOO_LARGE', status: 413, requestId: 'request-42',
  });
  const validation = { code: 'VALIDATION_ERROR', message: '请求参数不正确', issues: [
    { path: ['recipients', 1, 'email'], message: 'Invalid email address' }, { path: ['pet_id'], message: '字段不正确' },
    { path: ['comment'], message: '请填写反馈说明' },
  ] };
  await assert.rejects(clientFor('ios', 400, validation).get('/health'), error => {
    assert.match(error.message, /recipients\.1\.email: Invalid email address/);
    assert.match(error.message, /pet_id: Check this value/);
    assert.match(error.message, /comment: Enter a feedback comment/);
    assert.doesNotMatch(error.message, /\p{Script=Han}/u);
    return true;
  });
});

test('iOS handles unknown Chinese errors and keeps existing English server text', async () => {
  for (const [body, expected] of [
    [{ message: '服务暂时不可用', code: 'NEW_SERVICE_CODE' }, 'The server could not complete the request. Reload to check its status. (NEW_SERVICE_CODE)'],
    [{ message: '服务暂时不可用' }, 'The server could not complete the request. Reload to check its status. (HTTP_503)'],
    [{ message: 'Envelope rejected by the archive service.', code: 'INTERNAL_ERROR' }, 'Envelope rejected by the archive service. (INTERNAL_ERROR)'],
    [{ message: 'The server is undergoing maintenance.' }, 'The server is undergoing maintenance.'],
    [{ message: ['Capacity exceeded', '服务暂时不可用'], code: 'SERVER_BUSY' }, 'Capacity exceeded; The server could not complete the request. Reload to check its status. (SERVER_BUSY)'],
  ]) await assert.rejects(clientFor('ios', 503, body).get('/health'), { message: expected });
});

test('successful content passes through unchanged and non-iOS errors retain the original server text', async () => {
  const content = { display_name: '小王', pet: '豆豆', note: '今天喝水了', message: '已发布的照护指南正文' };
  for (const platform of ['ios', 'android', 'web']) {
    assert.deepEqual(await clientFor(platform, 200, content).get('/health'), content);
  }
  for (const platform of ['android', 'web']) {
    await assert.rejects(clientFor(platform, 400, { code: 'VALIDATION_ERROR', message: ['参数无效', '请重新填写'] }).get('/health'),
      { message: '参数无效；请重新填写 (VALIDATION_ERROR)', code: 'VALIDATION_ERROR' });
  }
});
