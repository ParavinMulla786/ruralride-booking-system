const KEY = "rr_offline_queue";

const readQueue = () => JSON.parse(localStorage.getItem(KEY) || "[]");
const writeQueue = (items) => localStorage.setItem(KEY, JSON.stringify(items));

export const enqueueAction = (action) => {
  const queue = readQueue();
  queue.push({ ...action, id: `${Date.now()}-${Math.random()}` });
  writeQueue(queue);
};

export const flushQueue = async ({ executor }) => {
  const queue = readQueue();
  const pending = [];
  for (const item of queue) {
    try {
      // eslint-disable-next-line no-await-in-loop
      await executor(item);
    } catch (_error) {
      pending.push(item);
    }
  }
  writeQueue(pending);
  return { processed: queue.length - pending.length, remaining: pending.length };
};

export const getQueueLength = () => readQueue().length;
