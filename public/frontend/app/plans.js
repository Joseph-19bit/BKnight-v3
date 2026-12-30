import { apiClient } from '../services/api_client.js';
import { store } from './store.js';

const plans = new Map(), photos = new Map();
store.subscribe(what => { if (what === 'state') plans.clear(); });

/** Sơ đồ của một phòng bất kỳ. Phòng chính đã có sẵn trong trạng thái chung, phòng khác thì hỏi máy chủ một lần. */
export async function planOf(roomId) {
  const s = store.state;
  if (!plans.has(roomId)) plans.set(roomId, (async () => { const from = s.room?.id === roomId ? s : await apiClient.getState(roomId); return { room: from.room, zones: from.zones, objects: from.objects, sensors: from.sensors, caregivers: from.caregivers, elderly: from.elderly, recentEvents: from.recentEvents }; })());
  try { const plan = await plans.get(roomId); return { ...plan, background: await photoOf(plan.room) }; } catch (err) { plans.delete(roomId); throw err; }
}
/** Ảnh nền phòng đi qua API có đăng nhập, chia làm nhiều phần nhỏ. */
export async function photoOf(room) {
  if (!room?.background_image) return null;
  if (!photos.has(room.background_image)) photos.set(room.background_image, (async () => {
    const url = '/api/rooms/' + encodeURIComponent(room.id) + '/background', first = await apiClient.get(url + '?part=0'); let data = first.data_part, bytes = atob(data);
    for (let i = 1; i < first.parts; i++) bytes += atob((await apiClient.get(url + '?part=' + i)).data_part);
    return `data:image/${first.type};base64,` + btoa(bytes);
  })().catch(() => null));
  return photos.get(room.background_image);
}
