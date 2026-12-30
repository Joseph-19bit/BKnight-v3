const fs = require('node:fs/promises');
const path = require('node:path');

const tokenPath = path.resolve(__dirname, '../../.local/zalo-tokens.json');
let current, refreshing;

async function getOaToken() {
  if (!process.env.ZALO_REFRESH_TOKEN && !current) return (process.env.ZALO_OA_ACCESS_TOKEN || '').trim();
  if (current?.expiresAt > Date.now() + 60000) return current.accessToken;
  if (!refreshing) refreshing = refresh().finally(() => { refreshing = null; });
  return refreshing;
}

async function refresh() {
  if (!current) {
    try { current = JSON.parse(await fs.readFile(tokenPath, 'utf8')); }
    catch (err) {
      if (err.code !== 'ENOENT') throw new Error('Không đọc được tệp token Zalo');
      current = { refreshToken: process.env.ZALO_REFRESH_TOKEN };
    }
  }
  if (!current.refreshToken || !process.env.ZALO_APP_ID || !process.env.ZALO_APP_SECRET) {
    throw new Error('Thiếu cấu hình làm mới token Zalo');
  }
  const res = await fetch('https://oauth.zaloapp.com/v4/oa/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', secret_key: process.env.ZALO_APP_SECRET },
    body: new URLSearchParams({ app_id: process.env.ZALO_APP_ID, grant_type: 'refresh_token', refresh_token: current.refreshToken }),
    signal: AbortSignal.timeout(15000)
  });
  const data = await res.json();
  if (!res.ok || !data.access_token || !data.refresh_token || !(Number(data.expire_in) > 0)) {
    throw new Error('Zalo từ chối làm mới token. Kiểm tra ủy quyền OA.');
  }
  current = { accessToken: data.access_token, refreshToken: data.refresh_token, expiresAt: Date.now() + Number(data.expire_in) * 1000 };
  await fs.mkdir(path.dirname(tokenPath), { recursive: true, mode: 0o700 });
  await fs.writeFile(tokenPath + '.tmp', JSON.stringify(current), { mode: 0o600 });
  await fs.rename(tokenPath + '.tmp', tokenPath);
  return current.accessToken;
}

module.exports = { getOaToken };
