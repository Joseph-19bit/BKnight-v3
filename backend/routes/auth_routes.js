const { pinProblem, hashPin, checkPin, openSession, clearCookie } = require('../config/auth');
const { isLoopback, RateLimiter, sendJson } = require('./http');
const { AppError, v, optional } = require('./validate');

const pinField = [v.text(64), 'Mã PIN'];

module.exports = ({ repo, record }) => {
  const perAddress = new RateLimiter(5, 60000), overall = new RateLimiter(40, 60000);
  const needSetup = () => repo.countAdmins() === 0;
  const strong = pin => { const problem = pinProblem(pin); if (problem) throw new AppError(400, problem); return pin; };
  /** Đăng nhập chỉ bằng PIN nên hai người không được trùng PIN. */
  const unique = (pin, exceptId = null) => { if (repo.usersWithHash().some(u => u.id !== exceptId && checkPin(pin, u.pin_hash))) throw new AppError(400, 'Mã PIN này không dùng được. Hãy chọn mã khác.'); };
  const enter = (req, res, user) => { const s = openSession(repo, req, user.id); sendJson(res, 200, { ok: true, role: user.role, name: user.name, csrf: s.csrf }, { 'Set-Cookie': s.cookie }); };
  const lastAdmin = id => repo.listUsers().filter(u => u.role === 'ADMIN' && u.id !== id).length === 0;

  return [
    { method: 'GET', path: '/api/auth/session', role: 'PUBLIC', about: 'Đã đăng nhập chưa, có cần đặt PIN lần đầu không', handler: ({ me, req }) => ({ authenticated: Boolean(me), role: me?.role || 'GUEST', name: me?.name || null, csrf: me?.csrf || null, needSetup: needSetup(), canSetup: needSetup() && isLoopback(req) }) },
    { method: 'POST', path: '/api/auth/setup', role: 'PUBLIC', noCsrf: true, about: 'Đặt PIN lần đầu, chỉ từ chính máy tính này và chỉ khi chưa có ai', body: { name: [optional(v.text(60)), 'Tên'], pin: pinField },
      handler: ({ req, res, body }) => {
        if (!needSetup()) throw new AppError(409, 'Đã đặt mã PIN rồi. Hãy đăng nhập.');
        if (!isLoopback(req)) throw new AppError(403, 'Lần đầu phải đặt mã PIN ngay trên máy tính chạy BKnight.');
        const id = repo.createUser({ name: body.name || 'Người quản lý', role: 'ADMIN', pinHash: hashPin(strong(body.pin)) });
        record({ category: 'SYSTEM', commandType: 'SETUP_PIN', summary: 'Đã đặt mã PIN lần đầu' });
        enter(req, res, { id, role: 'ADMIN', name: body.name || 'Người quản lý' });
      } },
    { method: 'POST', path: '/api/auth/login', role: 'PUBLIC', noCsrf: true, about: 'Đăng nhập bằng PIN, sai 5 lần thì khóa 1 phút', body: { pin: pinField },
      handler: ({ req, res, body }) => {
        const who = req.socket?.remoteAddress || 'local';
        if (perAddress.over(who) || overall.over('all')) throw new AppError(429, 'Nhập sai quá nhiều lần. Hãy đợi 1 phút.');
        const user = repo.usersWithHash().find(u => checkPin(body.pin, u.pin_hash));
        if (!user) { perAddress.add(who); overall.add('all'); throw new AppError(401, needSetup() ? 'Chưa đặt mã PIN. Hãy mở BKnight trên máy tính để đặt.' : 'Mã PIN chưa đúng.'); }
        perAddress.clear(who);
        record({ category: 'SYSTEM', commandType: 'LOGIN', actor: user.name, summary: `${user.name} đăng nhập` });
        enter(req, res, user);
      } },
    { method: 'POST', path: '/api/auth/logout', role: 'FAMILY', about: 'Đăng xuất phiên này', handler: ({ req, res, me }) => { if (me.sessionHash) repo.deleteSession(me.sessionHash); sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearCookie(req) }); } },
    { method: 'POST', path: '/api/auth/pin', role: 'FAMILY', about: 'Đổi PIN của chính mình', body: { current: [v.text(64), 'Mã PIN hiện tại'], pin: [v.text(64), 'Mã PIN mới'] },
      handler: ({ req, res, body, me }) => {
        const user = repo.usersWithHash().find(u => u.id === me.userId);
        if (perAddress.over('pin:' + me.userId)) throw new AppError(429, 'Nhập sai quá nhiều lần. Hãy đợi 1 phút.');
        if (!user || !checkPin(body.current, user.pin_hash)) { perAddress.add('pin:' + me.userId); throw new AppError(400, 'Mã PIN hiện tại chưa đúng.'); }
        unique(strong(body.pin), user.id); repo.setUserPin(user.id, hashPin(body.pin));
        enter(req, res, user); // các phiên khác của người này đã bị thu hồi
      } },
    { method: 'GET', path: '/api/users', role: 'ADMIN', about: 'Danh sách người dùng', handler: () => ({ users: repo.listUsers() }) },
    { method: 'POST', path: '/api/users', role: 'ADMIN', about: 'Thêm người dùng', body: { name: [v.text(60), 'Tên'], role: [v.oneOf(['ADMIN', 'FAMILY']), 'Quyền'], pin: pinField, caregiver_id: [optional(v.id(), { nullable: true }), 'Người thân'] },
      handler: ({ body, me }) => {
        if (repo.listUsers().length >= 20) throw new AppError(400, 'Tối đa 20 người dùng.');
        unique(strong(body.pin));
        const id = repo.createUser({ name: body.name, role: body.role, pinHash: hashPin(body.pin), caregiverId: body.caregiver_id || null });
        record({ category: 'SYSTEM', commandType: 'ADD_USER', actor: me.name, summary: `Thêm người dùng ${body.name}` });
        return { id, users: repo.listUsers() };
      } },
    { method: 'POST', path: '/api/users/:id/pin', role: 'ADMIN', about: 'Đặt lại PIN cho người khác', body: { pin: pinField },
      handler: ({ params, body, me }) => { if (!repo.listUsers().some(u => u.id === params.id)) throw new AppError(404, 'Không tìm thấy người dùng.'); if (params.id === me.userId) throw new AppError(400, 'Hãy dùng mục Đổi mã PIN của tôi.'); unique(strong(body.pin), params.id); repo.setUserPin(params.id, hashPin(body.pin)); return {}; } },
    { method: 'DELETE', path: '/api/users/:id', role: 'ADMIN', about: 'Xóa người dùng và thu hồi mọi phiên', handler: ({ params, me }) => {
      if (params.id === me.userId) throw new AppError(400, 'Không thể tự xóa mình.');
      if (repo.listUsers().find(u => u.id === params.id)?.role === 'ADMIN' && lastAdmin(params.id)) throw new AppError(400, 'Phải còn ít nhất một người quản lý.');
      repo.deleteUser(params.id); return { users: repo.listUsers() };
    } },
    { method: 'GET', path: '/api/sessions', role: 'ADMIN', about: 'Các thiết bị đang đăng nhập', handler: ({ me }) => ({ sessions: repo.listSessions().map(({ id_hash, ...s }) => ({ ...s, id: id_hash.slice(0, 24), mine: id_hash === me.sessionHash })) }) },
    { method: 'DELETE', path: '/api/sessions/:id', role: 'ADMIN', about: 'Đăng xuất một thiết bị', handler: ({ params, me }) => {
      if (params.id === 'others') repo.deleteOtherSessions(me.sessionHash);
      else { const s = repo.listSessions().find(x => x.id_hash.startsWith(params.id) && params.id.length === 24); if (!s) throw new AppError(404, 'Thiết bị này đã đăng xuất.'); repo.deleteSession(s.id_hash); }
      return {};
    } }
  ];
};
