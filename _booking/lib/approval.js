import {randomUUID} from 'node:crypto';
import { EncryptJWT, jwtDecrypt } from 'jose';
import { DateTime } from 'luxon';

export const origin = 'https://credify-booking.vercel.app';
export const zone = 'America/New_York';

export function slotStart(slot) {
  const day = DateTime.fromFormat(slot.date, 'cccc, LLLL d, yyyy', { locale:'en-US', zone });
  if (!day.isValid) throw new Error('Invalid calendar date');
  return day.set({hour:Math.floor(slot.minutes / 60),minute:slot.minutes % 60}).toSeconds();
}

export function approvalTokens(secret, now = () => Math.floor(Date.now() / 1000), sender) {
  const key = Buffer.from(secret, 'base64url');
  if (key.length !== 32) throw new Error('Booking approval key is missing');

  async function seal(type, payload, expiry) {
    return new EncryptJWT(payload)
      .setProtectedHeader({alg:'dir', enc:'A256GCM'})
      .setAudience(type).setIssuedAt(now()).setExpirationTime(expiry).encrypt(key);
  }

  async function open(type, token) {
    const {payload} = await jwtDecrypt(token, key, {
      audience:type, keyManagementAlgorithms:['dir'], contentEncryptionAlgorithms:['A256GCM'],
      requiredClaims:['exp'], currentDate:new Date(now() * 1000),
    });
    return payload;
  }

  return {
    seal, open,
    async attendanceLink(approvalLink) {
      const {reference,start}=await open('booking',new URL(approvalLink).hash.slice(1));
      const token=await seal('attendance',{reference},start+365*86400);
      return origin+'/confirm.html#attendance.'+token;
    },
    async link(lead, slot) {
      const start = slotStart(slot);
      if (start <= now()) return null;
      const token = await seal('booking', {
        reference:randomUUID(), start, email:lead.Email, name:lead.Name, business:lead.Business,
        phone:lead.Phone || '',
        test:lead.Email.toLowerCase() === sender?.toLowerCase() && lead.Business.startsWith('[TEST ONLY]'),
      }, start);
      // Keep the approval capability out of the initial GET and referrer.
      return origin + '/confirm.html#' + token;
    },
  };
}
