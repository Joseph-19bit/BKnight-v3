/** Mọi câu SQL đi qua lớp này. Các phương thức nằm trong thư mục parts, chia theo việc. */
class CareRepository {
  constructor(db) { this.db = db; }

  transaction(work) {
    if (this.inTransaction) return work();
    this.inTransaction = true; this.db.exec('BEGIN');
    try { const result = work(); this.db.exec('COMMIT'); return result; } catch (err) { this.db.exec('ROLLBACK'); throw err; } finally { this.inTransaction = false; }
  }
}
for (const part of ['rooms', 'people', 'devices', 'events', 'logs', 'outbox', 'accounts', 'household_data']) Object.assign(CareRepository.prototype, require('./parts/' + part));

module.exports = { CareRepository };
