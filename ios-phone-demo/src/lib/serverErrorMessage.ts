export type ServerErrorBody = { code?: string; message?: string | string[]; issues?: { path?: (string | number)[]; message?: string }[] };

export function serverErrorMessage(_status: number, body: ServerErrorBody) {
  const message = Array.isArray(body.message) ? body.message.join('；') : body.message ?? '请求未完成';
  return body.code ? `${message} (${body.code})` : message;
}
