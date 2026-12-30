const { randomUUID } = require('node:crypto');
const { RadarLink, probe } = require('./radar_link');
const { scan } = require('./discover');
const { DeviceRegistry } = require('./device_registry');
const log = require('../services/logger');

/** Chạy song song mọi radar trong sổ thiết bị, mỗi radar đổ dữ liệu vào đúng phòng của nó. */
class DevicePool {
  constructor({ app, registry, onFrame = () => {}, scanner = scan }) { Object.assign(this, { app, registry, onFrame, scanner }); this.links = new Map(); this.status = new Map(); }

  start() {
    const { repo } = this.app;
    for (const d of this.registry.list()) {
      if (!d.roomId || !repo.getRoomContext(d.roomId)) { // thiết bị từ bản 2.1 chưa ghi phòng: gắn vào phòng đang theo dõi
        const room = repo.getDevice(d.id)?.room_id || this.app.pipeline.activeRoomId;
        if (!room || this.registry.list().some(o => o.id !== d.id && o.roomId === room)) continue;
        this.registry.update(d.id, { roomId: room });
      }
      this.connect(this.registry.get(d.id));
    }
  }
  stop() { for (const l of this.links.values()) l.stop(); this.links.clear(); }

  connect(device) {
    this.links.get(device.id)?.stop();
    const { repo, pipeline } = this.app;
    repo.provisionDevice(device.id, device.roomId); pipeline.refresh(); pipeline.monitor(device.roomId);
    const link = new RadarLink({ device, locate: d => this.locate(d),
      onFrame: f => { const snapshot = pipeline.ingestFrame({ roomId: device.roomId, tsMs: f.tsMs, targets: f.targets, rssiDbm: this.rssi?.get(device.id) }); this.onFrame(device.roomId, f, snapshot); },
      onHealth: h => { (this.rssi ||= new Map()).set(device.id, h.rssi ?? undefined); try { repo.setDeviceHealth(device.id, h); } catch { /* đĩa đầy: bỏ qua */ } },
      onStatus: s => { this.status.set(device.id, { ...s, atMs: Date.now() }); s.ok ? log.info(`Radar "${device.name}" đã kết nối (${s.address}, giao thức ${s.protocol}).`) : log.warn(`Radar "${device.name}": ${s.error}`); } });
    this.links.set(device.id, link); link.start();
  }

  /** ESP32 đổi địa chỉ IP: thử tên mDNS, rồi quét mạng nhà. Chỉ nhận địa chỉ nào trả lời đúng khóa. */
  async locate(device) {
    const candidates = device.mdns ? [device.mdns] : [];
    for (const host of candidates) if (await this.answers({ ...device, host })) return host;
    const { found } = await (this.scanning ||= this.scanner({ port: device.port }).finally(() => { this.scanning = null; }));
    for (const host of found) if (await this.answers({ ...device, host })) { log.info(`Radar "${device.name}" đã đổi địa chỉ sang ${host}.`); this.registry.update(device.id, { host }); return host; }
    return null;
  }
  answers(device) { return probe(device).then(() => true, () => false); }

  async add({ name, host, port, token, roomId, id = null }) {
    const info = await probe({ host, port, token }), previous = this.registry.list().find(d => d.roomId === roomId);
    if (previous && previous.id !== id) this.remove(previous.id);
    const device = { id: id || 'radar-' + randomUUID().slice(0, 8), name, host, port, token, roomId };
    this.registry.put(device); this.connect(device);
    return { id: device.id, info };
  }
  remove(id) { this.links.get(id)?.stop(); this.links.delete(id); this.registry.remove(id); this.app.repo.removeDevice(id); this.status.delete(id); this.app.pipeline.refresh(); }

  view() { return this.registry.list().map(d => ({ ...DeviceRegistry.shown(d), link: this.status.get(d.id) || { ok: null } })); }
}
module.exports = { DevicePool };
