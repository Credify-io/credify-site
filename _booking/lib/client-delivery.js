import { setTimeout as delay } from 'node:timers/promises';

export async function deliverClientEmail(send, message) {
  let info;
  try {
    info = await send(message);
  } catch (err) {
    // Retry only an explicit temporary SMTP rejection. A timeout is ambiguous.
    if (!(err?.responseCode >= 400 && err.responseCode < 500)) throw err;
    await delay(1000);
    info = await send(message);
  }
  return info?.accepted?.some(address => address.toLowerCase() === message.to.address.toLowerCase()) === true;
}
