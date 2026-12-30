/**
 * Nơi duy nhất giữ trạng thái của trang.
 *  me: ai đang đăng nhập. state: trạng thái đầy đủ từ máy chủ. link: 'live' | 'lost' | 'wait'.
 *  Các màn hình chỉ đọc từ đây và nghe subscribe(); không màn hình nào tự giữ bản sao.
 */
const listeners = new Set();
export const store = {
  me: null, state: null, link: 'wait', lostAt: null, chats: [],
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  emit(what) { for (const fn of [...listeners]) fn(what); },

  setState(state) {
    this.state = state; this.receivedAt = performance.now(); this.skew = Date.now() - state.nowMs;
    for (const r of state.rooms) r.liveAt = this.receivedAt;
    if (state.chatMessages) this.chats = state.chatMessages;
    this.emit('state');
  },
  /** Cập nhật nhỏ, 5 lần mỗi giây, chỉ cho một phòng. */
  setLive(live) {
    const room = this.state?.rooms.find(r => r.id === live.roomId); if (!room) return;
    room.live = live; room.liveAt = performance.now();
    if (this.state.room?.id === live.roomId) Object.assign(this.state, { fsm: live.fsm, latestPoint: live.latestPoint, currentZone: live.currentZone, radarFps: live.radarFps });
    this.emit('live');
  },
  addChat(message) { if (!this.chats.some(m => m.id === message.id)) { this.chats = [...this.chats, message].slice(-80); this.emit('chat'); } },
  setLink(link) { if (link === this.link) return; this.link = link; this.lostAt = link === 'lost' ? this.lostAt || Date.now() : null; if (this.state) this.state.cutOff = link === 'lost'; this.emit('link'); },

  get isAdmin() { return this.me?.role === 'ADMIN'; },
  /** Giờ của máy chủ, vì đồng hồ điện thoại có thể lệch. */
  now() { return Date.now() - (this.skew || 0); }
};
