/**
 * Abstract Notifier Interface so channels (Zalo, Slack, SMS, Email...) can be plugged in uniformly.
 */
class Notifier {
  constructor(name) {
    this.name = name;
  }

  getStatus() {
    return {
      name: this.name,
      configured: false,
      mode: 'SIMULATED'
    };
  }

  // eslint-disable-next-line no-unused-vars
  async send(notification) {
    throw new Error(`${this.name}: Notifier.send() must be implemented by subclass`);
  }
}

/**
 * Dispatches notifications across one or more registered Notifier channels.
 */
class NotificationDispatcher {
  constructor(notifiers = []) {
    this.notifiers = notifiers;
  }

  register(notifier) {
    this.notifiers.push(notifier);
  }

  getStatuses() {
    return this.notifiers.map((n) => n.getStatus());
  }

  async notifyAll(notification) {
    const results = [];
    for (const notifier of this.notifiers) {
      try {
        const res = await notifier.send(notification);
        results.push({ notifier: notifier.name, ...res });
      } catch (err) {
        results.push({
          notifier: notifier.name,
          ok: false,
          mode: notifier.getStatus().mode,
          error: err.message
        });
      }
    }
    return results;
  }
}

module.exports = {
  Notifier,
  NotificationDispatcher
};
